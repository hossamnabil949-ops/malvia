import React, { useState, useEffect } from 'react';
import {
  buildTrialBalanceRows, createDefaultChartOfAccounts, createJournalEntry,
  type LedgerAccount, type AccountingPeriod, type JournalEntry, type AccountType,
} from '../utils/accountingCore';
import { AccountingStatementsPanel } from './AccountingStatementsPanel';
import { currencyCode } from '../utils/currency';
import { downloadTrialBalanceExcel, printTrialBalance, downloadJournalExcel, printJournal, type FinanceExportMeta } from '../utils/financeExport';

interface Props {
  tenantId: string; branchId?: string; currency?: string; currentUserName: string; canManage: boolean; licenseKey: string;
  accounts: LedgerAccount[]; periods: AccountingPeriod[]; entries: JournalEntry[];
  onSave: (updates: { accounts?: LedgerAccount[]; periods?: AccountingPeriod[]; entries?: JournalEntry[] }) => boolean;
}
const money = (n: number) => n.toLocaleString('ar-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const today = () => new Date().toISOString().slice(0, 10);
const typeLabel: Record<AccountType, string> = { asset: 'أصول', liability: 'التزامات', equity: 'حقوق ملكية', revenue: 'إيرادات', expense: 'مصروفات' };

export const AccountingLedgerView: React.FC<Props> = ({ tenantId, branchId = 'MAIN', currency: currencyProp, currentUserName, canManage, licenseKey, accounts, periods, entries, onSave }) => {
  // كود ISO مشتق من اسم العملة في الإعدادات؛ أي قيمة غريبة ترجع EGP بدل ما تفسد مقارنة القيود.
  const currency = currencyCode(currencyProp);
  const [from, setFrom] = useState(today().slice(0, 4) + '-01-01');
  const [to, setTo] = useState(today().slice(0, 4) + '-12-31');
  const [memo, setMemo] = useState('');
  const [entryDate, setEntryDate] = useState(today());
  const [debitAccount, setDebitAccount] = useState('');
  const [creditAccount, setCreditAccount] = useState('');
  const [amount, setAmount] = useState('');
  const [showEntry, setShowEntry] = useState(false);
  const [notice, setNotice] = useState('');
  const [drafts, setDrafts] = useState<any[]>([]);
  const [workflowBusy, setWorkflowBusy] = useState(false);
  const workflowRequest = async (payload: any, method: 'GET' | 'POST' = 'POST') => {
    let token = '';
    try { const raw = localStorage.getItem('malvia_user_session_v1'); token = String((raw ? JSON.parse(raw) : null)?.serverSessionToken || ''); } catch { token = ''; }
    if (!licenseKey || !token) throw new Error('يلزم اتصال موثق بالمحل قبل تنفيذ دورة اعتماد القيود.');
    const response = await fetch('/api/sync?workflow=accounting-journals', { method, headers: { 'Content-Type':'application/json', 'x-license-key':licenseKey, Authorization:'Bearer ' + token }, ...(method === 'POST' ? { body:JSON.stringify(payload) } : {}) });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || result.code || 'تعذر تنفيذ العملية.');
    return result;
  };
  const refreshDrafts = async () => {
    if (workflowBusy) return;
    setWorkflowBusy(true);
    setNotice('');
    try {
      const result = await workflowRequest({}, 'GET');
      setDrafts(Array.isArray(result.drafts) ? result.drafts : []);
      setNotice('تم تحديث قائمة مسودات القيود من الخادم.');
    } catch (error:any) {
      setNotice(error.message || 'تعذر تحميل المسودات. تحقق من اتصال المحل وجلسة الموظف ثم أعد المحاولة.');
    } finally {
      setWorkflowBusy(false);
    }
  };
  useEffect(() => { void refreshDrafts(); }, [tenantId, licenseKey]);

  const currentPeriod = periods.find(p => p.status === 'open' && p.startDate <= today() && p.endDate >= today())
    || periods.find(p => p.status === 'open');
  const initializedAccounts = accounts.length ? accounts : createDefaultChartOfAccounts({ tenantId, branchId, currency });
  const activeAccounts = initializedAccounts.filter(a => a.active).sort((a,b) => a.code.localeCompare(b.code));
  const periodEntries = entries.filter(e => e.status === 'posted' && e.date >= from && e.date <= to);
  const trialRows = buildTrialBalanceRows(initializedAccounts, entries, from, to);
  const exportMeta: FinanceExportMeta = { branchId, currency, from, to, printedBy: currentUserName };
  const sumDebit = periodEntries.reduce((s,e) => s + e.lines.reduce((n,l) => n + l.debit,0),0);
  const sumCredit = periodEntries.reduce((s,e) => s + e.lines.reduce((n,l) => n + l.credit,0),0);
  const closingDebit = trialRows.reduce((sum, row) => sum + row.closingDebit, 0);
  const closingCredit = trialRows.reduce((sum, row) => sum + row.closingCredit, 0);
  const saveInitial = () => {
    if (!canManage) return;
    const chart = accounts.length ? accounts : createDefaultChartOfAccounts({ tenantId, branchId, currency });
    const period: AccountingPeriod = { tenantId, branchId, currency, id: 'FY-' + today().slice(0,4), name: 'السنة المالية ' + today().slice(0,4), startDate: today().slice(0,4)+'-01-01', endDate: today().slice(0,4)+'-12-31', status: 'open' };
    const ok = onSave({ ...(accounts.length ? {} : { accounts: chart }), ...(periods.length ? {} : { periods: [period] }) });
    setNotice(ok ? 'تم إنشاء دليل الحسابات والفترة المالية دون إنشاء أي أرصدة أو قيود.' : 'تعذر حفظ دليل الحسابات. لم يتم اعتماد أي تغيير.');
  };
  const saveEntry = async () => {
    setNotice('');
    if (!canManage) return;
    if (!currentPeriod) { setNotice('لا توجد فترة مالية مفتوحة تغطي تاريخ القيد.'); return; }
    const value = Number(amount);
    if (!memo.trim()) { setNotice('اكتب بياناً واضحاً للقيد والمستند المؤيد.'); return; }
    if (!Number.isFinite(value) || value <= 0 || !debitAccount || !creditAccount || debitAccount === creditAccount) {
      setNotice('أدخل مبلغاً صحيحاً وحسابين مختلفين.'); return;
    }
    setWorkflowBusy(true);
    try {
      const result = await workflowRequest({ action:'create', date:entryDate, memo:memo.trim(), amount:value, debitAccountId:debitAccount, creditAccountId:creditAccount, branchId, currency, requestId:crypto.randomUUID() });
      setDrafts(prev => [result.draft, ...prev]);
      setMemo(''); setAmount(''); setShowEntry(false);
      setNotice('تم حفظ القيد كمسودة على الخادم. أرسلها للمراجعة قبل الاعتماد والترحيل.');
    } catch (error:any) { setNotice(error.message || 'تعذر حفظ المسودة.'); }
    finally { setWorkflowBusy(false); }
  };
  const runDraftAction = async (action: 'submit' | 'approve' | 'post', draftId: string) => {
    setWorkflowBusy(true); setNotice('');
    try {
      const result = await workflowRequest({ action, draftId, idempotencyKey:crypto.randomUUID() });
      setDrafts(prev => prev.map(d => d.id === draftId ? result.draft : d));
      if (action === 'post' && result.draft?.journalEntryId) {
        if (result.journalEntry) {
          const savedLocally = onSave({ entries:[...entries, result.journalEntry] });
          setNotice(savedLocally
            ? 'تم ترحيل القيد من الخادم وتحديث دفتر القيود.'
            : 'تم ترحيل القيد على الخادم، لكن تعذر تحديث العرض المحلي. حدّث بيانات المحل قبل متابعة العمل.');
        } else {
          setNotice('أكد الخادم ترحيل القيد، لكن لم يُرجع تفاصيله. حدّث بيانات المحل للتحقق من ظهوره في الدفتر.');
        }
      } else setNotice(action === 'submit' ? 'تم إرسال المسودة للمراجعة.' : 'تم اعتماد المسودة من المدير.');
    } catch (error:any) { setNotice(error.message || 'تعذر تنفيذ الإجراء.'); }
    finally { setWorkflowBusy(false); }
  };


  return <section className="space-y-4 text-right" dir="rtl">
    <header className="rounded-2xl border border-slate-700 bg-slate-900/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="text-lg font-bold text-white">دفتر الأستاذ العام وميزان المراجعة</h2><p className="mt-1 text-xs text-slate-400">دفتر مستقل للقيود المحاسبية المرحلة — لا يعيد تفسير السجلات التاريخية تلقائياً.</p></div>
        <div className="flex flex-wrap gap-2">
          {(!accounts.length || !periods.length) && canManage && <button onClick={saveInitial} className="rounded-lg bg-blue-600 px-3 py-2 text-sm text-white">تهيئة دليل الحسابات والفترة</button>}
          {canManage && <button onClick={() => setShowEntry(v => !v)} className="rounded-lg border border-blue-500 px-3 py-2 text-sm text-blue-200">قيد يومية جديد</button>}
        </div>
      </div>
      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-lg bg-slate-800 p-3"><div className="text-xs text-slate-400">عدد الحسابات</div><strong className="text-white">{activeAccounts.length}</strong></div>
        <div className="rounded-lg bg-slate-800 p-3"><div className="text-xs text-slate-400">القيود المرحلة في الفترة</div><strong className="text-white">{periodEntries.length}</strong></div>
        <div className="rounded-lg bg-slate-800 p-3"><div className="text-xs text-slate-400">توازن حركة الفترة</div><strong className={Math.abs(sumDebit-sumCredit)<0.005?'text-emerald-400':'text-rose-400'}>{Math.abs(sumDebit-sumCredit)<0.005?'متوازن':'غير متوازن'}</strong></div>
        <div className="rounded-lg bg-slate-800 p-3"><div className="text-xs text-slate-400">توازن أرصدة ميزان المراجعة</div><strong className={Math.abs(closingDebit-closingCredit)<0.005?'text-emerald-400':'text-rose-400'}>{Math.abs(closingDebit-closingCredit)<0.005?'متوازن':'غير متوازن'}</strong></div>
      </div>
    </header>
    {notice && <div role="status" className="rounded-lg border border-slate-600 bg-slate-800 p-3 text-sm text-slate-200">{notice}</div>}
    <AccountingStatementsPanel context={{ tenantId, branchId, currency }} accounts={initializedAccounts} periods={periods} entries={entries} currentUserName={currentUserName} canManage={canManage} onSave={onSave} />
    {showEntry && <div className="rounded-xl border border-slate-700 bg-slate-900 p-4 space-y-3">
      <h3 className="font-bold text-white">إنشاء قيد يومية يدوي</h3>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="text-xs text-slate-300">التاريخ<input type="date" value={entryDate} onChange={e=>setEntryDate(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-800 p-2 text-white"/></label>
        <label className="text-xs text-slate-300">المبلغ بالجنيه<input type="number" min="0.01" step="0.01" value={amount} onChange={e=>setAmount(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-800 p-2 text-white"/></label>
        <label className="text-xs text-slate-300">الحساب المدين<select value={debitAccount} onChange={e=>setDebitAccount(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-800 p-2 text-white"><option value="">اختر الحساب</option>{activeAccounts.map(a=><option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}</select></label>
        <label className="text-xs text-slate-300">الحساب الدائن<select value={creditAccount} onChange={e=>setCreditAccount(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-800 p-2 text-white"><option value="">اختر الحساب</option>{activeAccounts.map(a=><option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}</select></label>
      </div>
      <label className="block text-xs text-slate-300">البيان<input value={memo} onChange={e=>setMemo(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-800 p-2 text-white" placeholder="سبب القيد والمستند المؤيد"/></label>
      <div className="flex gap-2"><button onClick={saveEntry} disabled={workflowBusy} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm text-white">حفظ كمسودة</button><button onClick={()=>setShowEntry(false)} className="rounded-lg bg-slate-700 px-4 py-2 text-sm text-white">إلغاء</button></div>
      <p className="text-xs text-amber-300">لن يُرحّل القيد عند الحفظ. يلزم إرساله للمراجعة واعتماد مدير مختلف عن منشئه، ثم الترحيل الخادمي.</p>
    </div>}
    <div className="rounded-xl border border-slate-700 bg-slate-900 p-4">
      <div className="mb-3 flex items-center justify-between"><h3 className="font-bold text-white">مسودات القيود واعتماد المدير</h3><button disabled={workflowBusy} onClick={refreshDrafts} className="rounded-md border border-slate-600 px-3 py-1 text-xs text-slate-200">{workflowBusy ? "جاري التحديث…" : "تحديث"}</button></div>
      <div className="space-y-2">{drafts.map(draft => <article key={draft.id} className="rounded-lg border border-slate-700 bg-slate-800 p-3">
        <div className="flex flex-wrap justify-between gap-2"><strong className="text-white">{draft.memo}</strong><span className="text-xs text-amber-300">{draft.status === 'draft' ? 'مسودة' : draft.status === 'pending_approval' ? 'بانتظار اعتماد المدير' : draft.status === 'approved' ? 'معتمد — بانتظار الترحيل' : 'مرحّل'}</span></div>
        <div className="mt-1 text-xs text-slate-400">{draft.date} • {money(draft.lines?.reduce((sum:number,line:any)=>sum+line.debit,0)||0)} ج.م • {draft.createdBy}</div>
        {draft.status === 'draft' && <button disabled={workflowBusy} onClick={()=>runDraftAction('submit',draft.id)} className="mt-2 rounded-md bg-blue-700 px-3 py-1 text-xs text-white">إرسال للمراجعة</button>}
        {draft.status === 'pending_approval' && <button disabled={workflowBusy} onClick={()=>runDraftAction('approve',draft.id)} className="mt-2 rounded-md bg-amber-700 px-3 py-1 text-xs text-white">اعتماد المدير</button>}
        {draft.status === 'approved' && <button disabled={workflowBusy} onClick={()=>runDraftAction('post',draft.id)} className="mt-2 rounded-md bg-emerald-700 px-3 py-1 text-xs text-white">ترحيل القيد المعتمد</button>}
      </article>)}{!drafts.length && <p className="text-sm text-slate-400">لا توجد مسودات قيود حالياً.</p>}</div>
    </div>
    <div className="rounded-xl border border-slate-700 bg-slate-900 p-4">
      <div className="mb-3 flex flex-wrap items-end gap-3"><div className="font-bold text-white">ميزان المراجعة</div><div className="flex gap-2"><button type="button" onClick={()=>downloadTrialBalanceExcel(trialRows, exportMeta)} className="rounded-md border border-slate-600 px-3 py-2 text-xs text-slate-200">تصدير إكسيل</button><button type="button" onClick={()=>printTrialBalance(trialRows, exportMeta)} className="rounded-md border border-slate-600 px-3 py-2 text-xs text-slate-200">طباعة / PDF</button></div><label className="text-xs text-slate-300">من<input type="date" value={from} onChange={e=>setFrom(e.target.value)} className="mt-1 block rounded-lg border border-slate-600 bg-slate-800 p-2 text-white"/></label><label className="text-xs text-slate-300">إلى<input type="date" value={to} onChange={e=>setTo(e.target.value)} className="mt-1 block rounded-lg border border-slate-600 bg-slate-800 p-2 text-white"/></label></div>
      <div className="overflow-x-auto"><table className="min-w-[1040px] w-full text-sm"><thead><tr className="border-b border-slate-700 text-slate-400"><th className="p-2 text-right" rowSpan={2}>كود</th><th className="p-2 text-right" rowSpan={2}>الحساب</th><th className="p-2" colSpan={2}>رصيد ما قبل الفترة</th><th className="p-2" colSpan={2}>حركة الفترة</th><th className="p-2" colSpan={2}>الرصيد الختامي</th></tr><tr className="border-b border-slate-700 text-slate-400"><th className="p-2">مدين</th><th className="p-2">دائن</th><th className="p-2">مدين</th><th className="p-2">دائن</th><th className="p-2">مدين</th><th className="p-2">دائن</th></tr></thead><tbody>{trialRows.map(r=><tr key={r.account.id} className="border-b border-slate-800 text-slate-200"><td className="p-2">{r.account.code}</td><td className="p-2">{r.account.name}</td><td className="p-2 text-center">{money(r.openingDebit)}</td><td className="p-2 text-center">{money(r.openingCredit)}</td><td className="p-2 text-center">{money(r.movementDebit)}</td><td className="p-2 text-center">{money(r.movementCredit)}</td><td className="p-2 text-center">{money(r.closingDebit)}</td><td className="p-2 text-center">{money(r.closingCredit)}</td></tr>)}{!trialRows.length&&<tr><td colSpan={8} className="p-6 text-center text-slate-400">لا توجد قيود مرحلة في الفترة المحددة. لا يعني ذلك أن الأرصدة التاريخية صفر.</td></tr>}</tbody><tfoot><tr className="border-t-2 border-slate-600 font-bold text-white"><td colSpan={2} className="p-2">الإجمالي</td><td className="p-2 text-center">{money(trialRows.reduce((s,r)=>s+r.openingDebit,0))}</td><td className="p-2 text-center">{money(trialRows.reduce((s,r)=>s+r.openingCredit,0))}</td><td className="p-2 text-center">{money(sumDebit)}</td><td className="p-2 text-center">{money(sumCredit)}</td><td className="p-2 text-center">{money(trialRows.reduce((s,r)=>s+r.closingDebit,0))}</td><td className="p-2 text-center">{money(trialRows.reduce((s,r)=>s+r.closingCredit,0))}</td></tr></tfoot></table></div>
      <p className="mt-2 text-xs text-amber-300">هذا ميزان حركات وقيود الدفتر الجديد فقط، وليس ميزان مراجعة شاملاً للأرصدة القديمة حتى اعتماد قيد افتتاحي مطابق.</p>
    </div>
    <div className="rounded-xl border border-slate-700 bg-slate-900 p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold text-white">دفتر القيود اليومية</h3><div className="flex gap-2"><button type="button" onClick={()=>downloadJournalExcel(periodEntries, activeAccounts, exportMeta)} className="rounded-md border border-slate-600 px-3 py-1 text-xs text-slate-200">تصدير إكسيل</button><button type="button" onClick={()=>printJournal(periodEntries, activeAccounts, exportMeta)} className="rounded-md border border-slate-600 px-3 py-1 text-xs text-slate-200">طباعة / PDF</button></div></div>
      <div className="space-y-2">{periodEntries.slice().sort((a,b)=>b.date.localeCompare(a.date)).map(entry=><article key={entry.id} className="rounded-lg border border-slate-700 bg-slate-800/60 p-3">
        <div className="flex flex-wrap justify-between gap-2"><div><strong className="text-white">{entry.memo || 'قيد بدون بيان'}</strong><div className="text-xs text-slate-400">{entry.date} • {entry.source.type} • {entry.id}</div></div><div className="text-xs text-emerald-300">مدين = دائن: {money(entry.lines.reduce((s,l)=>s+l.debit,0))} ج.م</div></div>
        <div className="mt-2 space-y-1 text-xs text-slate-300">{entry.lines.map((line,i)=>{const account=activeAccounts.find(a=>a.id===line.accountId);return <div key={i} className="flex justify-between gap-3"><span>{account?.code} — {account?.name}</span><span>مدين {money(line.debit)} / دائن {money(line.credit)}</span></div>})}</div>
        <p className="mt-2 text-xs text-slate-500">أي تصحيح أو عكس يحتاج مسار اعتماد خادمي مستقل؛ القيد المرحّل غير قابل للتعديل.</p>
      </article>)}{!periodEntries.length&&<p className="text-sm text-slate-400">لا توجد قيود حتى الآن.</p>}</div>
    </div>
    <div className="rounded-xl border border-slate-700 bg-slate-900 p-4">
      <h3 className="mb-2 font-bold text-white">دليل الحسابات</h3><div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">{activeAccounts.map(a=><div key={a.id} className="rounded-lg bg-slate-800 p-3"><div className="text-xs text-slate-400">{a.code} • {typeLabel[a.type]}</div><div className="font-semibold text-white">{a.name}</div><div className="text-xs text-slate-500">{a.normalBalance==='debit'?'طبيعته مدينة':'طبيعته دائنة'}</div></div>)}</div>
    </div>
  </section>;
};
