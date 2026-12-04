import React, { useEffect, useMemo, useState } from 'react';
import type { SupermarketProduct } from './types/supermarket';
import { validateSupermarketProduct } from './utils/supermarketUnits';
import { addSupermarketCartItem, summarizeSupermarketCart, updateSupermarketCartQuantity, type SupermarketCartItem } from './utils/supermarketCart';

const STORAGE_KEY = 'malvia.supermarket.preview.catalog.v1';
const money = (n: number) => new Intl.NumberFormat('ar-EG', { style: 'currency', currency: 'EGP', maximumFractionDigits: 2 }).format(n);
const unitLabel = (unit: string) => ({ piece: 'قطعة', gram: 'جرام', milliliter: 'ملليلتر', kilogram: 'كيلو', liter: 'لتر', pack: 'عبوة', case: 'كرتونة' }[unit] || unit);
const emptyForm = {
  name: '', sku: '', categoryId: 'عام', baseUnit: 'piece' as 'piece' | 'gram' | 'milliliter',
  stock: '0', minStock: '0', cost: '0', basePrice: '0', barcode: '',
  packageName: '', packageCode: 'case', packageFactor: '', packageBarcode: '',
  packagePrice: '', purchaseEnabled: true, saleEnabled: true,
  outerName: '', outerCode: 'case', outerCount: '', outerBarcode: '', outerPrice: '', outerPurchaseEnabled: true, outerSaleEnabled: true, weighed: false,
};

function loadProducts(): SupermarketProduct[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

export default function SupermarketApp() {
  const [products, setProducts] = useState<SupermarketProduct[]>(loadProducts);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [cart, setCart] = useState<SupermarketCartItem[]>([]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(products));
  }, [products]);

  const filtered = useMemo(() => products.filter(p =>
    [p.name, p.sku, p.categoryId, ...p.barcodes].join(' ').toLowerCase().includes(query.trim().toLowerCase())
  ), [products, query]);

  const cartSummary = useMemo(() => summarizeSupermarketCart(cart, products), [cart, products]);
  const addToCart = (productId: string, unitCode: string) => {
    try { setCart(prev => addSupermarketCartItem(prev, products, productId, unitCode)); setNotice('تمت إضافة الصنف إلى سلة الكاشير التجريبية.'); }
    catch (error) { setNotice(error instanceof Error ? error.message : 'تعذرت إضافة الصنف للسلة.'); }
  };
  const changeCartQuantity = (productId: string, unitCode: string, quantity: number) => {
    try { setCart(prev => updateSupermarketCartQuantity(prev, productId, unitCode, quantity)); }
    catch (error) { setNotice(error instanceof Error ? error.message : 'كمية غير صحيحة.'); }
  };
  const resetForm = () => { setForm(emptyForm); setEditingId(null); setShowForm(false); };
  const startEdit = (p: SupermarketProduct) => {
    const pack = p.packages[0];
    const outer = p.packages[1];
    setForm({
      name: p.name, sku: p.sku, categoryId: p.categoryId, baseUnit: p.baseUnit,
      stock: String(p.stockBaseQuantity), minStock: String(p.minStockBaseQuantity),
      cost: String(p.costPerBaseUnit), basePrice: String(p.salePriceByUnit[p.baseUnit] ?? 0),
      barcode: p.barcodes[0] || '', packageName: pack?.name || '', packageCode: pack?.code || 'case',
      packageFactor: pack ? String(pack.baseQuantity) : '', packageBarcode: pack?.barcode || '',
      packagePrice: pack ? String(p.salePriceByUnit[pack.code] ?? '') : '',
      purchaseEnabled: pack?.purchaseEnabled ?? true, saleEnabled: pack?.saleEnabled ?? true,
      outerName: outer?.name || '', outerCode: outer?.code || 'case',
      outerCount: pack && outer && pack.baseQuantity > 0 ? String(outer.baseQuantity / pack.baseQuantity) : '',
      outerBarcode: outer?.barcode || '', outerPrice: outer ? String(p.salePriceByUnit[outer.code] ?? '') : '',
      outerPurchaseEnabled: outer?.purchaseEnabled ?? true, outerSaleEnabled: outer?.saleEnabled ?? true, weighed: p.weighed,
    });
    setEditingId(p.id); setShowForm(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const saveProduct = (event: React.FormEvent) => {
    event.preventDefault();
    try {
      const stock = Number(form.stock), minStock = Number(form.minStock), cost = Number(form.cost);
      const basePrice = Number(form.basePrice), factor = form.packageFactor.trim() ? Number(form.packageFactor) : 0;
      const packagePrice = form.packagePrice.trim() ? Number(form.packagePrice) : undefined;
      const outerCount = form.outerCount.trim() ? Number(form.outerCount) : 0;
      const outerPrice = form.outerPrice.trim() ? Number(form.outerPrice) : undefined;
      if (![stock, minStock, cost, basePrice].every(Number.isFinite) || stock < 0 || minStock < 0 || cost < 0 || basePrice < 0) throw new Error('راجع الكمية والتكلفة والأسعار؛ يجب أن تكون أرقامًا صحيحة غير سالبة.');
      if (form.packageName.trim() && (!form.packageCode.trim() || !Number.isFinite(factor) || factor <= 0)) throw new Error('أدخل اسم العبوة وكودها ومعامل تحويل موجب.');
      if (form.baseUnit === 'piece' && form.packageName.trim() && !Number.isInteger(factor)) throw new Error('عدد القطع داخل العبوة يجب أن يكون عددًا صحيحًا.');
      if (form.outerName.trim() && (!form.packageName.trim() || !form.outerCode.trim() || !Number.isInteger(outerCount) || outerCount <= 0)) throw new Error('لإضافة الكرتونة، أدخل العبوة الداخلية وعدد العبوات داخل الكرتونة كعدد صحيح.');
      const packages = form.packageName.trim() ? [{
        code: form.packageCode.trim(), name: form.packageName.trim(), baseQuantity: factor,
        barcode: form.packageBarcode.trim() || undefined, purchaseEnabled: form.purchaseEnabled, saleEnabled: form.saleEnabled,
      }] : [];
      if (form.outerName.trim() && outerCount > 0) packages.push({
        code: form.outerCode.trim(), name: form.outerName.trim(), baseQuantity: factor * outerCount,
        barcode: form.outerBarcode.trim() || undefined, purchaseEnabled: form.outerPurchaseEnabled, saleEnabled: form.outerSaleEnabled,
      });
      const next: SupermarketProduct = {
        id: editingId || 'SM-' + crypto.randomUUID(), sku: form.sku.trim(), name: form.name.trim(),
        categoryId: form.categoryId.trim() || 'عام', baseUnit: form.baseUnit,
        stockBaseQuantity: stock, minStockBaseQuantity: minStock, costPerBaseUnit: cost,
        salePriceByUnit: { [form.baseUnit]: basePrice, ...(packages.length && packagePrice !== undefined ? { [packages[0].code]: packagePrice } : {}), ...(packages.length > 1 && outerPrice !== undefined ? { [packages[1].code]: outerPrice } : {}) },
        packages, barcodes: form.barcode.trim() ? [form.barcode.trim()] : [],
        weighed: form.weighed, active: products.find(p => p.id === editingId)?.active ?? true,
      };
      validateSupermarketProduct(next);
      const duplicateSku = products.some(p => p.id !== editingId && p.sku.toLowerCase() === next.sku.toLowerCase());
      const allCodes = [...next.barcodes, ...next.packages.map(p => p.barcode).filter(Boolean) as string[]];
      const duplicateBarcode = products.some(p => p.id !== editingId && [...p.barcodes, ...p.packages.map(x => x.barcode).filter(Boolean) as string[]].some(code => allCodes.includes(code)));
      if (!next.sku) throw new Error('كود الصنف مطلوب.');
      if (duplicateSku) throw new Error('كود الصنف مستخدم بالفعل.');
      if (duplicateBarcode) throw new Error('الباركود مستخدم في صنف آخر.');
      setProducts(prev => editingId ? prev.map(p => p.id === editingId ? next : p) : [next, ...prev]);
      setNotice(editingId ? 'تم تحديث الصنف.' : 'تمت إضافة الصنف بنجاح.');
      resetForm();
    } catch (error) { setNotice(error instanceof Error ? error.message : 'تعذر حفظ الصنف.'); }
  };

  const toggleActive = (id: string) => setProducts(prev => prev.map(p => p.id === id ? { ...p, active: !p.active } : p));
  const patch = (key: keyof typeof emptyForm, value: string | boolean) => setForm(prev => ({ ...prev, [key]: value }));

  return (
    <main dir="rtl" lang="ar" className="min-h-screen bg-slate-950 text-white">
      <header className="border-b border-slate-800 bg-slate-900/90 px-4 py-4 sm:px-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-400 text-xl font-black text-slate-950">M</div>
            <div><p className="text-xs font-bold tracking-widest text-emerald-300">MALVIA</p><h1 className="text-xl font-extrabold">إدارة أصناف السوبر ماركت</h1></div>
          </div>
          <span className="rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 text-xs font-bold text-amber-200">معاينة مستقلة · بيانات تجريبية محلية</span>
        </div>
      </header>
      <section className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-8">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4"><p className="text-xs text-slate-400">إجمالي الأصناف</p><p className="mt-2 text-2xl font-black">{products.length}</p></div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4"><p className="text-xs text-slate-400">أصناف نشطة</p><p className="mt-2 text-2xl font-black text-emerald-300">{products.filter(p => p.active).length}</p></div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4"><p className="text-xs text-slate-400">أصناف موزونة</p><p className="mt-2 text-2xl font-black">{products.filter(p => p.weighed).length}</p></div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4"><p className="text-xs text-slate-400">أقل من حد الطلب</p><p className="mt-2 text-2xl font-black text-amber-300">{products.filter(p => p.stockBaseQuantity <= p.minStockBaseQuantity).length}</p></div>
        </div>

        {notice && <div role="status" className="rounded-xl border border-emerald-400/20 bg-emerald-400/10 px-4 py-3 text-sm text-emerald-100">{notice}<button onClick={() => setNotice('')} className="float-left font-bold">إغلاق</button></div>}

        <div className="flex flex-col gap-3 sm:flex-row">
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="ابحث بالاسم أو الكود أو الباركود..." className="min-h-12 flex-1 rounded-xl border border-slate-700 bg-slate-900 px-4 outline-none focus:border-emerald-400" />
          <button onClick={() => { setForm(emptyForm); setEditingId(null); setShowForm(v => !v); }} className="min-h-12 rounded-xl bg-emerald-400 px-5 font-extrabold text-slate-950">{showForm ? 'إغلاق النموذج' : '+ إضافة صنف جديد'}</button>
        </div>

        {showForm && <form onSubmit={saveProduct} className="space-y-4 rounded-2xl border border-emerald-400/30 bg-slate-900 p-4 sm:p-6">
          <div className="flex items-center justify-between"><h2 className="text-lg font-extrabold">{editingId ? 'تعديل بيانات الصنف' : 'إضافة صنف للسوبر ماركت'}</h2><span className="text-xs text-slate-400">كل المخزون يُحفظ بالوحدة الأساسية</span></div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="space-y-1 text-sm"><span>اسم الصنف *</span><input required value={form.name} onChange={e => patch('name', e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3" /></label>
            <label className="space-y-1 text-sm"><span>كود الصنف / SKU *</span><input required value={form.sku} onChange={e => patch('sku', e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3" /></label>
            <label className="space-y-1 text-sm"><span>القسم</span><input value={form.categoryId} onChange={e => patch('categoryId', e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3" /></label>
            <label className="space-y-1 text-sm"><span>وحدة المخزون الأساسية</span><select value={form.baseUnit} onChange={e => patch('baseUnit', e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3"><option value="piece">قطعة</option><option value="gram">جرام</option><option value="milliliter">ملليلتر</option></select></label>
            <label className="space-y-1 text-sm"><span>الرصيد الافتتاحي ({unitLabel(form.baseUnit)})</span><input type="number" min="0" step={form.baseUnit === 'piece' ? '1' : '0.001'} value={form.stock} onChange={e => patch('stock', e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3" /></label>
            <label className="space-y-1 text-sm"><span>حد إعادة الطلب ({unitLabel(form.baseUnit)})</span><input type="number" min="0" step="0.001" value={form.minStock} onChange={e => patch('minStock', e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3" /></label>
            <label className="space-y-1 text-sm"><span>تكلفة الوحدة الأساسية (ج.م)</span><input type="number" min="0" step="0.0001" value={form.cost} onChange={e => patch('cost', e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3" /></label>
            <label className="space-y-1 text-sm"><span>سعر بيع الوحدة الأساسية (ج.م)</span><input type="number" min="0" step="0.01" value={form.basePrice} onChange={e => patch('basePrice', e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3" /></label>
            <label className="space-y-1 text-sm"><span>باركود الوحدة الأساسية</span><input value={form.barcode} onChange={e => patch('barcode', e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3" /></label>
          </div>
          <div className="rounded-xl border border-slate-700 bg-slate-950/70 p-4">
            <h3 className="mb-3 font-bold text-emerald-300">مستوى تعبئة إضافي (اختياري)</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="space-y-1 text-sm"><span>اسم العبوة</span><input value={form.packageName} onChange={e => patch('packageName', e.target.value)} placeholder="كرتونة / باكت" className="w-full rounded-lg border border-slate-700 bg-slate-900 p-3" /></label>
              <label className="space-y-1 text-sm"><span>كود الوحدة</span><input value={form.packageCode} onChange={e => patch('packageCode', e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-900 p-3" /></label>
              <label className="space-y-1 text-sm"><span>عدد الوحدات الأساسية داخلها</span><input type="number" min="0.001" step={form.baseUnit === 'piece' ? '1' : '0.001'} value={form.packageFactor} onChange={e => patch('packageFactor', e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-900 p-3" /></label>
              <label className="space-y-1 text-sm"><span>سعر بيع العبوة (ج.م)</span><input type="number" min="0" step="0.01" value={form.packagePrice} onChange={e => patch('packagePrice', e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-900 p-3" /></label>
              <label className="space-y-1 text-sm sm:col-span-2"><span>باركود العبوة الداخلية</span><input value={form.packageBarcode} onChange={e => patch('packageBarcode', e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-900 p-3" /></label>
            </div>
            <div className="mt-4 border-t border-slate-700 pt-4">
              <h4 className="mb-3 font-bold">مستوى الكرتونة (اختياري)</h4>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label className="space-y-1 text-sm"><span>اسم المستوى الخارجي</span><input value={form.outerName} onChange={e => patch('outerName', e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-900 p-3" /></label>
                <label className="space-y-1 text-sm"><span>كود الكرتونة</span><input value={form.outerCode} onChange={e => patch('outerCode', e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-900 p-3" /></label>
                <label className="space-y-1 text-sm"><span>عدد العبوات الداخلية بالكرتونة</span><input type="number" min="1" step="1" value={form.outerCount} onChange={e => patch('outerCount', e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-900 p-3" /></label>
                <label className="space-y-1 text-sm"><span>سعر بيع الكرتونة (ج.م)</span><input type="number" min="0" step="0.01" value={form.outerPrice} onChange={e => patch('outerPrice', e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-900 p-3" /></label>
                <label className="space-y-1 text-sm sm:col-span-2"><span>باركود الكرتونة</span><input value={form.outerBarcode} onChange={e => patch('outerBarcode', e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-900 p-3" /></label>
              </div>
              <div className="mt-3 flex flex-wrap gap-5 text-sm"><label className="flex items-center gap-2"><input type="checkbox" checked={form.outerPurchaseEnabled} onChange={e => patch('outerPurchaseEnabled', e.target.checked)} /> الشراء بالكرتونة</label><label className="flex items-center gap-2"><input type="checkbox" checked={form.outerSaleEnabled} onChange={e => patch('outerSaleEnabled', e.target.checked)} /> البيع بالكرتونة</label></div>
              {form.packageFactor && form.outerCount && <p className="mt-2 text-xs text-emerald-300">الكرتونة تحتوي {Number(form.packageFactor) * Number(form.outerCount)} {unitLabel(form.baseUnit)} إجمالًا.</p>}
            </div>
            <div className="mt-3 flex flex-wrap gap-5 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" checked={form.purchaseEnabled} onChange={e => patch('purchaseEnabled', e.target.checked)} /> السماح بالشراء بهذه العبوة</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={form.saleEnabled} onChange={e => patch('saleEnabled', e.target.checked)} /> السماح بالبيع بهذه العبوة</label>
            </div>
          </div>
          <div className="flex flex-wrap gap-5 text-sm"><label className="flex items-center gap-2"><input type="checkbox" checked={form.weighed} onChange={e => patch('weighed', e.target.checked)} /> صنف موزون / يباع بالوزن</label></div>
          <div className="flex flex-wrap gap-2"><button type="submit" className="rounded-xl bg-emerald-400 px-6 py-3 font-extrabold text-slate-950">حفظ الصنف</button><button type="button" onClick={resetForm} className="rounded-xl border border-slate-600 px-6 py-3">إلغاء</button></div>
        </form>}

        <section className="space-y-3 rounded-2xl border border-sky-400/30 bg-slate-900 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><h2 className="text-lg font-extrabold text-sky-300">الكاشير التجريبي</h2><p className="text-xs text-slate-400">سلة محلية للحساب فقط؛ لا تخصم المخزون ولا تنشئ فاتورة أو قيدًا ماليًا.</p></div>
            <span className="rounded-full bg-slate-950 px-3 py-1 text-sm">{cartSummary.lines.length} بند</span>
          </div>
          {cartSummary.lines.length === 0 ? <p className="rounded-xl bg-slate-950 p-4 text-center text-sm text-slate-400">أضف الأصناف من القائمة بالأسفل لتجربة البيع.</p> :
            <div className="space-y-2">{cartSummary.lines.map(line => <div key={line.productId + ':' + line.unitCode} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-950 p-3">
              <div><p className="font-bold">{line.productName}</p><p className="text-xs text-slate-400">{unitLabel(line.unitCode)} · {money(line.unitPrice)} للوحدة</p></div>
              <div className="flex items-center gap-2"><button onClick={() => changeCartQuantity(line.productId, line.unitCode, line.quantity - 1)} className="h-8 w-8 rounded-lg border border-slate-700">−</button><span className="min-w-8 text-center font-bold">{line.quantity}</span><button onClick={() => changeCartQuantity(line.productId, line.unitCode, line.quantity + 1)} className="h-8 w-8 rounded-lg border border-slate-700">+</button><strong className="min-w-24 text-left">{money(line.lineTotal)}</strong><button onClick={() => changeCartQuantity(line.productId, line.unitCode, 0)} className="rounded-lg border border-rose-500/40 px-2 py-1 text-xs text-rose-300">حذف</button></div>
            </div>)}</div>}
          <div className="flex flex-wrap items-center justify-between border-t border-slate-700 pt-3"><span className="font-bold">الإجمالي التجريبي</span><strong className="text-xl text-emerald-300">{money(cartSummary.total)}</strong><button onClick={() => setCart([])} disabled={!cart.length} className="rounded-lg border border-slate-600 px-3 py-2 text-sm disabled:opacity-40">تفريغ السلة</button></div>
        </section>

        <div className="space-y-3">
          <div className="flex items-center justify-between"><h2 className="text-lg font-extrabold">قائمة الأصناف</h2><span className="text-sm text-slate-400">{filtered.length} صنف</span></div>
          {filtered.length === 0 ? <div className="rounded-2xl border border-dashed border-slate-700 p-10 text-center text-slate-400">{products.length ? 'لا توجد نتائج مطابقة للبحث.' : 'لم تتم إضافة أصناف بعد. ابدأ بإضافة أول صنف.'}</div> :
            filtered.map(p => <article key={p.id} className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h3 className="text-lg font-extrabold">{p.name}</h3><span className={p.active ? 'rounded-full bg-emerald-400/10 px-2 py-1 text-xs text-emerald-300' : 'rounded-full bg-slate-700 px-2 py-1 text-xs text-slate-300'}>{p.active ? 'نشط' : 'موقوف'}</span>{p.weighed && <span className="rounded-full bg-sky-400/10 px-2 py-1 text-xs text-sky-300">موزون</span>}</div><p className="mt-1 text-xs text-slate-400">{p.sku} · {p.categoryId} · {p.barcodes.join(' / ') || 'بدون باركود'}</p></div>
                <div className="flex flex-wrap gap-2"><button onClick={() => addToCart(p.id, p.baseUnit)} disabled={!p.active || p.salePriceByUnit[p.baseUnit] === undefined} className="rounded-lg bg-sky-400 px-3 py-2 text-sm font-bold text-slate-950 disabled:opacity-40">بيع ${unitLabel(p.baseUnit)}</button>{p.packages.filter(pack => pack.saleEnabled).map(pack => <button key={pack.code} onClick={() => addToCart(p.id, pack.code)} disabled={!p.active || p.salePriceByUnit[pack.code] === undefined} className="rounded-lg border border-sky-400/40 px-3 py-2 text-sm text-sky-200 disabled:opacity-40">بيع {pack.name}</button>)}<button onClick={() => startEdit(p)} className="rounded-lg border border-slate-600 px-3 py-2 text-sm">تعديل</button><button onClick={() => toggleActive(p.id)} className="rounded-lg border border-slate-600 px-3 py-2 text-sm">{p.active ? 'إيقاف' : 'تفعيل'}</button></div>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4"><div className="rounded-xl bg-slate-950 p-3"><p className="text-xs text-slate-400">الرصيد</p><p className="mt-1 font-bold">{p.stockBaseQuantity.toLocaleString('ar-EG')} {unitLabel(p.baseUnit)}</p></div><div className="rounded-xl bg-slate-950 p-3"><p className="text-xs text-slate-400">التكلفة الأساسية</p><p className="mt-1 font-bold">{money(p.costPerBaseUnit)}</p></div><div className="rounded-xl bg-slate-950 p-3"><p className="text-xs text-slate-400">سعر الوحدة</p><p className="mt-1 font-bold">{money(p.salePriceByUnit[p.baseUnit] || 0)}</p></div><div className="rounded-xl bg-slate-950 p-3"><p className="text-xs text-slate-400">حد الطلب</p><p className="mt-1 font-bold">{p.minStockBaseQuantity.toLocaleString('ar-EG')} {unitLabel(p.baseUnit)}</p></div></div>
              {p.packages.map(pack => <p key={pack.code} className="mt-3 text-sm text-slate-300">{pack.name}: تحتوي {pack.baseQuantity.toLocaleString('ar-EG')} {unitLabel(p.baseUnit)} · {pack.purchaseEnabled ? 'شراء مسموح' : 'شراء ممنوع'} · {pack.saleEnabled ? 'بيع مسموح' : 'بيع ممنوع'} · {p.salePriceByUnit[pack.code] !== undefined ? money(p.salePriceByUnit[pack.code]) : 'لم يحدد سعر العبوة'}</p>)}
            </article>)
          }
        </div>
        <p className="border-t border-slate-800 pt-4 text-xs leading-6 text-slate-500">هذه المرحلة تحفظ بيانات الأصناف على هذا المتصفح فقط لأغراض المعاينة. لم يتم ربطها بقاعدة بيانات أو بمحل قطع الغيار. لا تستخدم بيانات تشغيل فعلية قبل اكتمال الدخول والمزامنة المستقلين.</p>
      </section>
    </main>
  );
}
