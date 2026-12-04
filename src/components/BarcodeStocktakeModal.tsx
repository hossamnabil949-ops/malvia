import React, { useEffect, useMemo, useState } from 'react';
import { X, ScanBarcode, Trash2, CheckCircle2, AlertTriangle, Minus, Plus, Search, ClipboardList, Download, Save } from 'lucide-react';
import { AutoPart, InventoryDiscrepancyError, Warehouse, StockLevel, Employee, StocktakeSession } from '../types/autoParts';
import { MAIN_WAREHOUSE_ID, MAIN_WAREHOUSE_NAME, availableIn } from '../utils/warehouseLogic';
import { BarcodeScanButton, useBarcodeWedge } from './BarcodeScanner';
import { beep, cleanBarcode, findPartByBarcode } from '../utils/barcodeLookup';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  parts: AutoPart[];
  warehouses: Warehouse[];
  stockLevels: StockLevel[];
  auditorName: string;
  auditorId: string;
  employees: Employee[];
  onCreateSession: (session: StocktakeSession) => boolean;
  onAddError: (error: InventoryDiscrepancyError) => void;
}

type CountMode = 'barcode' | 'manual' | 'mixed';
type ScopeMode = 'selected' | 'category' | 'brand' | 'all';
interface SavedDraft {
  counts: Record<string, number>;
  snapshotStocks: Record<string, number>;
  warehouseId: string;
  order: string[];
  unknown: string[];
  mode: CountMode;
  scope: ScopeMode;
  category: string;
  brand: string;
  blind: boolean;
  updatedAt: string;
}

const getDraftKey = () => {
  try {
    const tenant = localStorage.getItem('malvia_active_tenant_id_v1') || 'local';
    return `malvia_${tenant}_stocktake_draft_v2`;
  } catch { return 'malvia_local_stocktake_draft_v2'; }
};

// جرد متعدد الطرق. لا يغيّر الأرصدة؛ يسجل الفروقات للمراجعة والتسوية المنفصلة.
export const BarcodeStocktakeModal: React.FC<Props> = ({ isOpen, onClose, parts, warehouses, stockLevels, auditorName, auditorId, employees, onCreateSession, onAddError }) => {
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [snapshotStocks, setSnapshotStocks] = useState<Record<string, number>>({});
  const [warehouseId, setWarehouseId] = useState<string>(MAIN_WAREHOUSE_ID);
  const [order, setOrder] = useState<string[]>([]);
  const [unknown, setUnknown] = useState<string[]>([]);
  const [manual, setManual] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [done, setDone] = useState(false);
  const [mode, setMode] = useState<CountMode>('mixed');
  const [scope, setScope] = useState<ScopeMode>('selected');
  const [category, setCategory] = useState('');
  const [brand, setBrand] = useState('');
  const [blind, setBlind] = useState(false);
  const [assignedEmployeeIds, setAssignedEmployeeIds] = useState<string[]>([]);
  const [draftRestored, setDraftRestored] = useState(false);

  const categories = useMemo(() => Array.from(new Set(parts.map(p => p.category).filter(Boolean))).sort(), [parts]);
  const brands = useMemo(() => Array.from(new Set(parts.map(p => p.brand).filter(Boolean))).sort(), [parts]);
  const filteredParts = useMemo(() => {
    const q = search.trim().toLocaleLowerCase();
    return parts.filter(p => {
      if (scope === 'category' && category && p.category !== category) return false;
      if (scope === 'brand' && brand && p.brand !== brand) return false;
      if (!q) return true;
      return [p.name, p.partNumber, p.id, p.brand, p.category, p.compatibleModels]
        .some(v => String(v || '').toLocaleLowerCase().includes(q));
    });
  }, [parts, search, scope, category, brand]);

  useEffect(() => {
    if (!isOpen || draftRestored) return;
    try {
      const raw = localStorage.getItem(getDraftKey());
      if (raw) {
        const saved = JSON.parse(raw) as SavedDraft;
        if (saved && saved.counts && Array.isArray(saved.order)) {
          setCounts(saved.counts); setSnapshotStocks(saved.snapshotStocks || {}); setWarehouseId(saved.warehouseId || MAIN_WAREHOUSE_ID); setOrder(saved.order); setUnknown(saved.unknown || []);
          setMode(saved.mode || 'mixed'); setScope(saved.scope || 'selected');
          setCategory(saved.category || ''); setBrand(saved.brand || '');
          setBlind(Boolean(saved.blind));
          setStatus('تم استعادة مسودة الجرد المحفوظة على هذا الجهاز.');
        }
      }
    } catch { setStatus('تعذر قراءة مسودة الجرد السابقة؛ يمكنك بدء جرد جديد.'); }
    setDraftRestored(true);
  }, [isOpen, draftRestored]);

  const rows = useMemo(() => order
    .map(id => parts.find(p => p.id === id))
    .filter((p): p is AutoPart => Boolean(p))
    .map(p => { const snapshot = snapshotStocks[p.id] ?? availableIn(p.stockQuantity, stockLevels, p.id, warehouseId); return { part: p, snapshot, counted: counts[p.id] ?? 0, diff: (counts[p.id] ?? 0) - snapshot }; }),
  [order, counts, parts, snapshotStocks, stockLevels, warehouseId]);
  const diffRows = rows.filter(r => r.diff !== 0);

  const addPart = (part: AutoPart) => {
    setSnapshotStocks(prev => prev[part.id] === undefined ? { ...prev, [part.id]: availableIn(part.stockQuantity, stockLevels, part.id, warehouseId) } : prev);
    setOrder(prev => prev.includes(part.id) ? prev : [part.id, ...prev]);
    setCounts(prev => prev[part.id] === undefined ? { ...prev, [part.id]: 0 } : prev);
  };
  const handleScan = (raw: string) => {
    if (mode === 'manual') { setStatus('طريقة الجرد الحالية يدوية؛ اختر مختلط أو باركود للمسح.'); return; }
    const code = cleanBarcode(raw);
    const part = findPartByBarcode(parts, raw);
    if (!part) {
      beep(false); setStatus(`❌ الكود ${code} غير مسجّل`);
      setUnknown(u => u.includes(code) ? u : [code, ...u]); return;
    }
    beep(true); addPart(part);
    setCounts(c => ({ ...c, [part.id]: (c[part.id] || 0) + 1 }));
    setStatus(`✅ ${part.name}`);
  };
  useBarcodeWedge(handleScan, isOpen && !done && mode !== 'manual');

  if (!isOpen) return null;
  const setQty = (id: string, q: number) => setCounts(c => ({ ...c, [id]: Math.max(0, Number.isFinite(q) ? q : 0) }));
  const remove = (id: string) => {
    setOrder(o => o.filter(x => x !== id));
    setCounts(c => { const next = { ...c }; delete next[id]; return next; });
  };
  const addFiltered = () => {
    const candidates = filteredParts.filter(p => !order.includes(p.id));
    setOrder(o => [...candidates.map(p => p.id), ...o]);
    setSnapshotStocks(s => { const next = { ...s }; candidates.forEach(p => { if (next[p.id] === undefined) next[p.id] = availableIn(p.stockQuantity, stockLevels, p.id, warehouseId); }); return next; });
    setCounts(c => {
      const next = { ...c };
      candidates.forEach(p => { if (next[p.id] === undefined) next[p.id] = 0; });
      return next;
    });
    setStatus(`تمت إضافة ${candidates.length} صنف إلى قائمة الجرد.`);
  };
  const saveDraft = () => {
    const draft: SavedDraft = { counts, snapshotStocks, warehouseId, order, unknown, mode, scope, category, brand, blind, updatedAt: new Date().toISOString() };
    try {
      localStorage.setItem(getDraftKey(), JSON.stringify(draft));
      setStatus('تم حفظ مسودة الجرد على هذا الجهاز ويمكن استكمالها لاحقاً.');
    } catch { setStatus('تعذر حفظ المسودة محلياً؛ صدّر القائمة قبل إغلاق الشاشة.'); }
  };
  const exportCsv = () => {
    const escape = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [blind ? 'كود الصنف,اسم الصنف,التصنيف,الماركة,الكمية الفعلية' : 'كود الصنف,اسم الصنف,التصنيف,الماركة,رصيد المخزن,الكمية الفعلية,الفرق',
      ...rows.map(({ part, snapshot, counted, diff }) => (blind ? [part.partNumber, part.name, part.category, part.brand, counted] : [part.partNumber, part.name, part.category, part.brand, snapshot, counted, diff]).map(escape).join(','))]
      .join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = 'MALVIA-stocktake.csv'; a.click();
    URL.revokeObjectURL(url);
  };
  const submit = () => {
    const today = new Date().toISOString().slice(0, 10);
    const sessionId = `STK-${Date.now()}`;
    const assigned = employees.filter(e => assignedEmployeeIds.includes(e.id));
    if (assigned.length === 0) { setStatus('اختر موظفاً واحداً على الأقل لإسناد جلسة الجرد إليه.'); return; }
    const session: StocktakeSession = { id: sessionId, warehouseId, warehouseName: warehouseId === MAIN_WAREHOUSE_ID ? MAIN_WAREHOUSE_NAME : (warehouses.find(w => w.id === warehouseId)?.name || 'مخزن'), status: 'submitted', countMode: mode, blindCount: blind, createdAt: new Date().toISOString(), createdById: auditorId || 'owner', createdByName: auditorName, assignedEmployeeIds: assigned.map(e => e.id), assignedEmployeeNames: assigned.map(e => e.name), itemCount: rows.length, discrepancyCount: diffRows.length, items: rows.map(({ part, snapshot, counted }) => ({ partId: part.id, partNumber: part.partNumber, partName: part.name, systemQuantity: snapshot, countedQuantity: counted })), submittedAt: new Date().toISOString() };
    if (!onCreateSession(session)) { setStatus('تعذر حفظ جلسة الجرد؛ لم يتم إنهاؤها.'); return; }
    diffRows.forEach(({ part, snapshot, counted, diff }, i) => onAddError({
      id: `err-stocktake-${Date.now()}-${i}`,
      errorNumber: `STK-${Date.now().toString().slice(-6)}-${i + 1}`,
      partId: part.id, partNumber: part.partNumber, partName: part.name,
      warehouseId, warehouseName: warehouseId === MAIN_WAREHOUSE_ID ? MAIN_WAREHOUSE_NAME : warehouses.find(w => w.id === warehouseId)?.name,
      snapshotWarehouseStock: snapshot,
      stocktakeSessionId: sessionId,
      shelfLocation: part.shelfLocation, systemStock: part.stockQuantity,
      actualPhysicalStock: counted, differenceQty: diff,
      errorType: diff < 0 ? 'عجز / نقص مخزني' : 'فائض غير مسجل',
      estimatedFinancialImpact: Math.abs(diff) * (part.costPrice || 0),
      recordedDate: today, isCorrected: false, correctionAction: 'قيد انتظار',
      notes: `جلسة جرد متعددة الطرق (${mode}) — ${blind ? 'جرد أعمى' : 'عرض رصيد النظام'} — ${diff > 0 ? `فائض +${diff}` : `عجز ${diff}`}`,
      auditorName,
    }));
    try { localStorage.removeItem(getDraftKey()); } catch { /* no-op */ }
    setDone(true);
  };
  const reset = () => {
    setCounts({}); setSnapshotStocks({}); setOrder([]); setUnknown([]); setStatus(''); setDone(false);
    try { localStorage.removeItem(getDraftKey()); } catch { /* no-op */ }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-end sm:items-center justify-center p-0 sm:p-4" dir="rtl">
      <div className="w-full sm:max-w-5xl max-h-[94dvh] sm:max-h-[94vh] overflow-y-auto sm:overflow-hidden sm:flex sm:flex-col rounded-t-3xl sm:rounded-3xl bg-surface-2 border border-neutral-700 shadow-2xl overscroll-contain">
        <div className="p-4 border-b border-neutral-800 flex items-center justify-between shrink-0 sticky top-0 z-20 bg-surface-2">
          <div className="flex items-center gap-2 text-amber-300 font-bold text-sm"><ClipboardList className="w-5 h-5" /> الجرد الشامل والمتعدد الطرق</div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-neutral-800 text-neutral-300"><X className="w-5 h-5" /></button>
        </div>
        {done ? (
          <div className="p-8 text-center space-y-3">
            <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto" />
            <p className="text-white font-bold text-sm">{diffRows.length ? `تم تسجيل ${diffRows.length} فرق في «أخطاء وفروقات المخزون»` : 'الجرد مطابق — لا توجد فروقات'}</p>
            <p className="text-xs text-neutral-400">لم يتم تعديل أرصدة المخزون. راجع الفروقات واعتمد التسوية من شاشة الفروقات بعد التحقق.</p>
            <div className="flex gap-2 justify-center"><button onClick={reset} className="px-4 h-10 rounded-xl bg-amber-500 text-neutral-950 text-xs font-bold">جرد جديد</button><button onClick={onClose} className="px-4 h-10 rounded-xl bg-neutral-800 text-white text-xs font-bold">إغلاق</button></div>
          </div>
        ) : (
          <>
            <div className="p-3 border-b border-neutral-800 space-y-3 shrink-0">
              <div className="flex flex-wrap gap-2 items-center">
                <label className="text-[11px] text-neutral-400">المخزن</label>
                <select value={warehouseId} onChange={e => { if (order.length && !window.confirm('تغيير المخزن سيبدأ لقطة رصيد جديدة للأصناف المضافة. هل تريد المتابعة؟')) return; setWarehouseId(e.target.value); setSnapshotStocks({}); setCounts({}); setOrder([]); }} className="h-9 min-w-[150px] rounded-lg bg-surface-1 border border-neutral-700 text-white px-2 text-xs">
                  <option value={MAIN_WAREHOUSE_ID}>{MAIN_WAREHOUSE_NAME}</option>
                  {warehouses.filter(w => w.active).map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
                <label className="text-[11px] text-neutral-400">طريقة العد</label>
                {(['barcode','manual','mixed'] as CountMode[]).map(v => <button key={v} onClick={() => setMode(v)} className={`px-3 py-2 rounded-lg text-xs ${mode === v ? 'bg-amber-500 text-neutral-950 font-bold' : 'bg-neutral-800 text-neutral-200'}`}>{v === 'barcode' ? 'باركود' : v === 'manual' ? 'يدوي' : 'مختلط'}</button>)}
                <span className="mx-1 text-neutral-700">|</span>
                <label className="text-[11px] text-neutral-400">نطاق الجرد</label>
                {(['selected','category','brand','all'] as ScopeMode[]).map(v => <button key={v} onClick={() => setScope(v)} className={`px-3 py-2 rounded-lg text-xs ${scope === v ? 'bg-sky-600 text-white font-bold' : 'bg-neutral-800 text-neutral-200'}`}>{v === 'selected' ? 'أصناف مختارة' : v === 'category' ? 'تصنيف' : v === 'brand' ? 'ماركة' : 'كل الأصناف'}</button>)}
              </div>
              {(scope === 'category' || scope === 'brand') && <div className="flex gap-2">
                {scope === 'category' ? <select value={category} onChange={e => setCategory(e.target.value)} className="h-10 flex-1 rounded-lg bg-surface-1 border border-neutral-700 text-white px-2 text-xs"><option value="">اختر التصنيف</option>{categories.map(v => <option key={v} value={v}>{v}</option>)}</select> : <select value={brand} onChange={e => setBrand(e.target.value)} className="h-10 flex-1 rounded-lg bg-surface-1 border border-neutral-700 text-white px-2 text-xs"><option value="">اختر الماركة</option>{brands.map(v => <option key={v} value={v}>{v}</option>)}</select>}
                <button onClick={addFiltered} disabled={scope === 'category' ? !category : !brand} className="px-3 rounded-lg bg-sky-700 text-white text-xs disabled:opacity-40">إضافة المجموعة للجرد</button>
              </div>}
              {scope === 'all' && <button onClick={addFiltered} className="px-3 py-2 rounded-lg bg-sky-700 text-white text-xs">إضافة كل الأصناف ({filteredParts.length} معروض من نتائج البحث)</button>}
              <div className="flex flex-wrap gap-2">
                {mode !== 'manual' && <BarcodeScanButton onScan={handleScan} label="كاميرا" status={status} />}
                {mode !== 'manual' && <input value={manual} onChange={e => setManual(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (manual.trim()) { handleScan(manual); setManual(''); } } }} placeholder="امسح أو اكتب الباركود ثم Enter" className="flex-1 min-w-[190px] h-10 px-3 rounded-lg bg-surface-1 border border-neutral-700 text-white text-xs font-mono" />}
                <label className="flex items-center gap-2 text-xs text-neutral-300 px-2"><input type="checkbox" checked={blind} onChange={e => setBlind(e.target.checked)} /> جرد أعمى (إخفاء رصيد النظام)</label>
              </div>
              <div className="flex gap-2">
                <div className="relative flex-1"><Search className="absolute right-3 top-3 w-4 h-4 text-neutral-500" /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="بحث باسم الصنف أو رقم الصنف أو OEM / SKU" className="w-full h-10 pr-9 pl-3 rounded-lg bg-surface-1 border border-neutral-700 text-white text-xs" /></div>
                <button onClick={saveDraft} className="px-3 rounded-lg bg-neutral-800 text-white text-xs flex items-center gap-1"><Save className="w-4 h-4" /> حفظ</button>
                <button onClick={exportCsv} disabled={!rows.length} className="px-3 rounded-lg bg-neutral-800 text-white text-xs flex items-center gap-1 disabled:opacity-40"><Download className="w-4 h-4" /> Excel/CSV</button>
              </div>
              {search.trim() && <div className="max-h-36 overflow-y-auto rounded-lg border border-neutral-800 bg-surface-1">
                {filteredParts.map(p => <button key={p.id} onClick={() => { addPart(p); setSearch(''); }} className="w-full text-right px-3 py-2 border-b border-neutral-800 last:border-0 hover:bg-neutral-800 text-xs text-white"><span className="font-bold">{p.name}</span><span className="text-neutral-400 mr-2">{p.partNumber} • {p.brand}</span></button>)}
                {!filteredParts.length && <p className="p-3 text-xs text-neutral-500">لا توجد أصناف مطابقة.</p>}
              </div>}
              <p className="text-[11px] text-neutral-400 min-h-4">{status}</p>
            </div>
            <div className="flex-none max-h-[32dvh] overflow-y-auto overscroll-contain touch-pan-y p-3 space-y-2 sm:flex-1 sm:min-h-0 sm:max-h-none sm:shrink sm:overflow-y-auto">
              {!rows.length && <p className="text-center text-xs text-neutral-500 py-10">ابحث عن صنف وأضفه، أو امسح الباركود، أو اختر مجموعة جرد.</p>}
              {rows.map(({ part, snapshot, counted, diff }) => <div key={part.id} className="p-3 rounded-xl bg-surface-1 border border-neutral-800 flex items-center gap-3">
                <div className="flex-grow min-w-0"><p className="text-xs font-bold text-white truncate">{part.name}</p><p className="text-[11px] text-neutral-400 font-mono">{part.partNumber} • {part.category} • {part.brand}</p>{!blind && <p className="text-[11px] text-neutral-500">رصيد المخزن وقت العد: {snapshot}</p>}</div>
                <div className="flex items-center gap-1"><button onClick={() => setQty(part.id, counted - 1)} className="w-7 h-7 rounded-lg bg-neutral-800 text-white flex items-center justify-center"><Minus className="w-3.5 h-3.5" /></button><input type="number" min={0} value={counted} onChange={e => setQty(part.id, Number(e.target.value))} className="w-16 h-8 text-center rounded-lg bg-surface-2 border border-neutral-700 text-white text-xs" /><button onClick={() => setQty(part.id, counted + 1)} className="w-7 h-7 rounded-lg bg-neutral-800 text-white flex items-center justify-center"><Plus className="w-3.5 h-3.5" /></button></div>
                <span className={`w-12 text-center text-xs font-bold ${diff === 0 ? 'text-emerald-400' : diff < 0 ? 'text-rose-400' : 'text-amber-300'}`}>{blind ? '•••' : diff > 0 ? `+${diff}` : diff}</span>
                <button onClick={() => remove(part.id)} className="p-1.5 text-neutral-500 hover:text-rose-400"><Trash2 className="w-4 h-4" /></button>
              </div>)}
              {unknown.length > 0 && <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-[11px] text-rose-200 space-y-1"><p className="font-bold flex items-center gap-1"><AlertTriangle className="w-3.5 h-3.5" /> أكواد غير مسجّلة:</p><p className="font-mono break-all">{unknown.join(' • ')}</p></div>}
            </div>
            <div className="p-3 border-t border-neutral-800 flex flex-col gap-3 shrink-0">
              <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 p-3 space-y-3 w-full min-w-0">
                <div className="flex items-center justify-between gap-2"><div className="text-sm font-bold text-white">إسناد جلسة الجرد إلى الموظفين</div><span className="text-[11px] text-sky-300">{assignedEmployeeIds.length} محدد</span></div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-36 overflow-y-auto">
                  {employees.filter(e => e.id !== auditorId && e.status === 'نشط').map(e => <label key={e.id} className="flex items-center gap-2 rounded-lg border border-neutral-700 bg-surface-1 px-3 py-2 text-xs text-neutral-200 cursor-pointer">
                    <input type="checkbox" checked={assignedEmployeeIds.includes(e.id)} onChange={ev => setAssignedEmployeeIds(old => ev.target.checked ? [...old,e.id] : old.filter(id => id !== e.id))}/>
                    <span className="min-w-0 truncate">{e.name}</span><span className="mr-auto text-[10px] text-neutral-500">{e.role}</span>
                  </label>)}
                </div>
                {employees.filter(e => e.id !== auditorId && e.status === 'نشط').length === 0 && <p className="text-xs text-amber-300">لا يوجد موظفون آخرون بحالة نشط لإسناد الجرد إليهم. راجع حالة الموظفين من إدارة الموظفين.</p>}
                <p className="text-[10px] text-neutral-400">اختر موظفاً واحداً على الأقل. لا يمكن إسناد الجلسة لمن نفّذ العد الأول.</p>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-[11px] text-neutral-400">{rows.length} صنف • {blind ? 'تم إخفاء الفروقات' : `${diffRows.length} فروقات`} <span className="block text-neutral-500">تسجيل الفروقات لا يغيّر رصيد المخزن.</span></p>
                <button onClick={submit} disabled={rows.length === 0 || assignedEmployeeIds.length === 0} className="px-5 h-11 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-neutral-950 text-xs font-bold">إنهاء العد وتسجيل الفروقات</button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
