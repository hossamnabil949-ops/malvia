import React, { useMemo, useState } from 'react';
import type { AutoPart, Expense, Invoice, PurchaseInvoice, StockLevel, TreasuryTransaction, Warehouse } from '../types/autoParts';
import {
    MAIN_BRANCH_ID, branchMetrics, chainTotals, compareBranches, previousPeriod,
    type Branch, type BranchMetrics,
} from '../utils/branches';
import { formatMoney, formatNumber } from '../utils/numberFormat';

/**
 * صفحة صاحب المحل: كل الفروع / فرع واحد / مقارنة.
 * بتظهر للمالك بس (الصلاحية بتتحكم من بره)، وبتقرا من نفس بيانات النظام.
 * أرقام الفروع كلها بتيجي من src/utils/branches.ts عشان تتحسب بنفس الطريقة في كل شاشة.
 */

interface Props {
    branches: Branch[];
    warehouses: Warehouse[];
    invoices: Invoice[];
    purchaseInvoices: PurchaseInvoice[];
    expenses: Expense[];
    treasury: TreasuryTransaction[];
    stockLevels: StockLevel[];
    parts: AutoPart[];
    pendingApprovals?: number;
    canSeeAllBranches: boolean;
    currency?: string;
}

type View = 'all' | 'branch' | 'compare';

const today = () => new Date().toISOString().slice(0, 10);
const startOfMonth = () => today().slice(0, 8) + '01';

const money = (value: number) => formatMoney(value) + ' ج.م';
const pct = (value: number) => formatNumber(value, 1) + '%';

const Tile: React.FC<{ label: string; value: string; tone?: 'good' | 'bad' | 'plain' }> = ({ label, value, tone = 'plain' }) => (
    <div className="rounded-xl border border-slate-700 bg-slate-900 p-3">
        <div className="text-xs text-slate-400">{label}</div>
        <strong className={`mt-1 block text-lg ${tone === 'good' ? 'text-emerald-400' : tone === 'bad' ? 'text-rose-400' : 'text-white'}`}>{value}</strong>
    </div>
);

export const BranchConsole: React.FC<Props> = ({
    branches, warehouses, invoices, purchaseInvoices, expenses, treasury, stockLevels, parts,
    pendingApprovals = 0, canSeeAllBranches,
}) => {
    const [view, setView] = useState<View>('all');
    const [from, setFrom] = useState(startOfMonth());
    const [to, setTo] = useState(today());
    const [selectedBranch, setSelectedBranch] = useState<string>(branches[0]?.id || MAIN_BRANCH_ID);

    const data = { branches, warehouses, invoices, purchaseInvoices, expenses, treasury, stockLevels, parts };

    const rows = useMemo(() => branchMetrics(data, from, to), [branches, warehouses, invoices, purchaseInvoices, expenses, treasury, stockLevels, parts, from, to]);
    const totals = useMemo(() => chainTotals(rows), [rows]);
    const ranked = useMemo(() => compareBranches(rows), [rows]);
    const previous = useMemo(() => {
        const range = previousPeriod({ from, to });
        return { range, rows: branchMetrics(data, range.from, range.to) };
    }, [branches, warehouses, invoices, purchaseInvoices, expenses, treasury, stockLevels, parts, from, to]);

    const multi = canSeeAllBranches && rows.length > 1;
    const activeView: View = multi ? view : 'branch';
    const current = rows.find(row => row.branchId === selectedBranch) || rows[0];

    const attention = [
        { label: 'أصناف خلصت', count: totals.outOfStock },
        { label: 'أصناف قاربت تخلص', count: totals.lowStock },
        { label: 'مستندات مستنية اعتماد', count: pendingApprovals },
    ].filter(item => item.count > 0);

    return <section className="space-y-4 text-right" dir="rtl">
        <header className="rounded-2xl border border-slate-700 bg-slate-900/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h2 className="text-lg font-bold text-white">صفحة صاحب المحل</h2>
                    <p className="mt-1 text-xs text-slate-400">أرقام كل فرع من نفس بيانات النظام. الأرقام بالجنيه ومحسوبة على الفترة اللي تحت.</p>
                </div>
                <div className="flex flex-wrap items-end gap-2">
                    <label className="text-xs text-slate-300">من<input type="date" value={from} onChange={event => setFrom(event.target.value)} className="mt-1 block rounded-lg border border-slate-600 bg-slate-800 p-2 text-white" /></label>
                    <label className="text-xs text-slate-300">إلى<input type="date" value={to} onChange={event => setTo(event.target.value)} className="mt-1 block rounded-lg border border-slate-600 bg-slate-800 p-2 text-white" /></label>
                </div>
            </div>
            {multi && <div className="mt-3 flex flex-wrap gap-2">
                {([['all', 'كل الفروع'], ['branch', 'فرع واحد'], ['compare', 'مقارنة']] as [View, string][]).map(([key, label]) =>
                    <button key={key} type="button" onClick={() => setView(key)} className={`rounded-lg px-3 py-2 text-sm ${view === key ? 'bg-sky-600 text-white' : 'border border-slate-600 text-slate-200'}`}>{label}</button>)}
            </div>}
        </header>

        {attention.length > 0 && <div className="rounded-xl border border-amber-700/40 bg-amber-950/20 p-3">
            <div className="text-xs font-bold text-amber-300">محتاج انتباه</div>
            <div className="mt-2 flex flex-wrap gap-3 text-sm text-amber-100">
                {attention.map(item => <span key={item.label}>{item.label}: <strong>{formatNumber(item.count)}</strong></span>)}
            </div>
        </div>}

        {activeView === 'all' && <>
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-6">
                <Tile label="مبيعات السلسلة" value={money(totals.sales)} />
                <Tile label="مشتريات" value={money(totals.purchases)} />
                <Tile label="مصاريف" value={money(totals.expenses)} />
                <Tile label="ربح" value={money(totals.profit)} tone={totals.profit >= 0 ? 'good' : 'bad'} />
                <Tile label="كاش" value={money(totals.cash)} />
                <Tile label="قيمة المخزون" value={money(totals.stockValue)} />
            </div>
            <div className="overflow-x-auto rounded-xl border border-slate-700 bg-slate-900 p-3">
                <table className="w-full min-w-[820px] text-sm">
                    <thead><tr className="border-b border-slate-700 text-slate-400">
                        <th className="p-2 text-right">الفرع</th>
                        <th className="p-2">الحالة</th>
                        <th className="p-2">مبيعات</th>
                        <th className="p-2">نسبة من المبيعات</th>
                        <th className="p-2">مصاريف</th>
                        <th className="p-2">ربح</th>
                        <th className="p-2">كاش</th>
                        <th className="p-2">مخزون</th>
                        <th className="p-2">انتباه</th>
                    </tr></thead>
                    <tbody>{ranked.map(row => <tr key={row.branchId} className="border-b border-slate-800 text-slate-200">
                        <td className="p-2 font-semibold text-white">{row.branchName}</td>
                        <td className="p-2 text-center text-emerald-400">شغال</td>
                        <td className="p-2 text-center">{money(row.sales)}</td>
                        <td className="p-2 text-center">{pct(row.shareOfSales)}</td>
                        <td className="p-2 text-center">{money(row.expenses)}</td>
                        <td className={`p-2 text-center ${row.profit >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{money(row.profit)}</td>
                        <td className="p-2 text-center">{money(row.cash)}</td>
                        <td className="p-2 text-center">{money(row.stockValue)}</td>
                        <td className="p-2 text-center text-amber-300">{row.outOfStock + row.lowStock > 0 ? `${formatNumber(row.outOfStock + row.lowStock)} صنف` : '—'}</td>
                    </tr>)}</tbody>
                </table>
            </div>
        </>}

        {activeView === 'branch' && current && <>
            <div className="flex flex-wrap items-center gap-2">
                <label className="text-xs text-slate-300">الفرع<select value={current.branchId} onChange={event => setSelectedBranch(event.target.value)} className="mt-1 block rounded-lg border border-slate-600 bg-slate-800 p-2 text-white">
                    {rows.map(row => <option key={row.branchId} value={row.branchId}>{row.branchName}</option>)}
                </select></label>
            </div>
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                <Tile label="مبيعات الفترة" value={money(current.sales)} />
                <Tile label="مصاريف" value={money(current.expenses)} />
                <Tile label="ربح" value={money(current.profit)} tone={current.profit >= 0 ? 'good' : 'bad'} />
                <Tile label="كاش الفرع" value={money(current.cash)} />
                <Tile label="مشتريات" value={money(current.purchases)} />
                <Tile label="قيمة المخزون" value={money(current.stockValue)} />
                <Tile label="أصناف في المخزن" value={formatNumber(current.stockItems)} />
                <Tile label="أصناف خلصت / قاربت" value={`${formatNumber(current.outOfStock)} / ${formatNumber(current.lowStock)}`} tone={current.outOfStock > 0 ? 'bad' : 'plain'} />
            </div>
            <div className="rounded-xl border border-slate-700 bg-slate-900 p-3 text-xs text-slate-400">
                «جاي» (بضاعة في الطريق) محتاجة ربط أوامر الشراء والتحويلات المفتوحة بالفرع، ولسه مش محسوبة هنا. المخزون الحالي محسوب من مخازن الفرع.
            </div>
        </>}

        {activeView === 'compare' && <>
            <div className="rounded-xl border border-slate-700 bg-slate-900 p-3">
                <div className="mb-2 text-sm font-bold text-white">مقارنة الفروع على الفترة ({from} → {to})</div>
                <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-sm">
                    <thead><tr className="border-b border-slate-700 text-slate-400">
                        <th className="p-2 text-right">الفرع</th>
                        <th className="p-2">مبيعات</th>
                        <th className="p-2">ربح</th>
                        <th className="p-2">هامش الربح</th>
                        <th className="p-2">الفترة السابقة ({previous.range.from} → {previous.range.to})</th>
                        <th className="p-2">التغير</th>
                    </tr></thead>
                    <tbody>{ranked.map(row => {
                        const before = previous.rows.find(item => item.branchId === row.branchId);
                        const delta = before && before.sales > 0 ? Math.round(((row.sales - before.sales) / before.sales) * 1000) / 10 : null;
                        const margin = row.sales > 0 ? Math.round((row.profit / row.sales) * 1000) / 10 : 0;
                        return <tr key={row.branchId} className="border-b border-slate-800 text-slate-200">
                            <td className="p-2 font-semibold text-white">{row.branchName}</td>
                            <td className="p-2 text-center">{money(row.sales)}</td>
                            <td className={`p-2 text-center ${row.profit >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{money(row.profit)}</td>
                            <td className="p-2 text-center">{pct(margin)}</td>
                            <td className="p-2 text-center">{before ? money(before.sales) : '—'}</td>
                            <td className={`p-2 text-center ${delta === null ? 'text-slate-400' : delta >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{delta === null ? '—' : pct(delta)}</td>
                        </tr>;
                    })}</tbody>
                </table></div>
            </div>
        </>}

        {!multi && <div className="rounded-xl border border-slate-700 bg-slate-900/60 p-3 text-xs text-slate-400">
            شاشة كل الفروع والمقارنة بتظهر لما يكون فيه أكتر من فرع مسجل ومصرح بيه في الترخيص.
        </div>}
    </section>;
};
