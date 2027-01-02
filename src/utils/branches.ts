import type { AutoPart, Expense, Invoice, PurchaseInvoice, StockLevel, TreasuryTransaction, Warehouse } from '../types/autoParts';

/**
 * الفروع: وحدة العمل (بيع، شراء، مصروف، كاش، مخزون).
 * المخزن بيتخزن جوه فرع أو يبقى مركزي، والفرع هو اللي بيتقرا ويتقارن.
 *
 * المستندات القديمة مفيهاش branchId، فبتتحسب على الفرع الافتراضي MAIN،
 * وده اللي بيخلي أرقام أي محل موجود قبل الترحيل تفضل زي ما هي.
 */

export const MAIN_BRANCH_ID = 'MAIN';
export const MAIN_WAREHOUSE_ID = 'main';

export interface Branch {
    id: string;
    name: string;
    address?: string;
    phone?: string;
    active: boolean;
    createdAt: string;
    isDefault?: boolean;
}

export interface BranchScope {
    id: string;
    name: string;
}

export interface BranchMetrics {
    branchId: string;
    branchName: string;
    sales: number;
    purchases: number;
    expenses: number;
    profit: number;
    cash: number;
    stockValue: number;
    stockItems: number;
    outOfStock: number;
    lowStock: number;
    invoicesCount: number;
    shareOfSales: number;
}

export interface BranchData {
    branches: Branch[];
    warehouses: Warehouse[];
    invoices: Invoice[];
    purchaseInvoices: PurchaseInvoice[];
    expenses: Expense[];
    treasury: TreasuryTransaction[];
    stockLevels: StockLevel[];
    parts: AutoPart[];
}

const inRange = (date: string | undefined, from: string, to: string): boolean => {
    if (!date) return false;
    const day = date.slice(0, 10);
    return day >= from && day <= to;
};

const num = (value: unknown): number => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
};

/** الفرع بتاع المخزن: مخزن من غير فرع = مركزي تابع للفرع الافتراضي. */
export function branchOfWarehouse(warehouseId: string | undefined, warehouses: Warehouse[]): string {
    if (!warehouseId) return MAIN_BRANCH_ID;
    if (warehouseId === MAIN_WAREHOUSE_ID) return MAIN_BRANCH_ID;
    const warehouse = warehouses.find(item => item.id === warehouseId);
    return warehouse?.branchId || MAIN_BRANCH_ID;
}

/** فرع المستند: من المستند نفسه، وإلا من مخزنه، وإلا الافتراضي. */
export function branchOfDocument(
    document: { branchId?: string; warehouseId?: string },
    warehouses: Warehouse[],
): string {
    return document.branchId || branchOfWarehouse(document.warehouseId, warehouses);
}

export function activeBranches(branches: Branch[]): Branch[] {
    return branches.filter(branch => branch.active);
}

/** أقل من الحد ده يعتبر «قارب يخلص». */
export const LOW_STOCK_THRESHOLD = 5;

export function branchMetrics(data: BranchData, from: string, to: string): BranchMetrics[] {
    const branches = data.branches.length ? activeBranches(data.branches) : [{ id: MAIN_BRANCH_ID, name: 'الفرع الرئيسي', active: true, createdAt: '' }];
    const rows = branches.map(branch => {
        const salesInvoices = data.invoices.filter(invoice =>
            branchOfDocument(invoice, data.warehouses) === branch.id && inRange(invoice.date, from, to));
        const sales = salesInvoices.reduce((sum, invoice) => sum + num(invoice.grandTotal), 0);
        const purchases = data.purchaseInvoices
            .filter(purchase => branchOfDocument(purchase, data.warehouses) === branch.id && inRange(purchase.date, from, to))
            .reduce((sum, purchase) => sum + num(purchase.grandTotal), 0);
        const expenses = data.expenses
            .filter(expense => branchOfDocument(expense, data.warehouses) === branch.id && inRange(expense.date, from, to))
            .reduce((sum, expense) => sum + num(expense.amount), 0);
        const cash = data.treasury
            .filter(transaction => branchOfDocument(transaction, data.warehouses) === branch.id && transaction.date?.slice(0, 10) <= to)
            .reduce((sum, transaction) => sum + num(transaction.amount), 0);

        const branchWarehouseIds = data.warehouses
            .filter(warehouse => (warehouse.branchId || MAIN_BRANCH_ID) === branch.id || (branch.id === MAIN_BRANCH_ID && warehouse.id === MAIN_WAREHOUSE_ID))
            .map(warehouse => warehouse.id);
        const levels = data.stockLevels.filter(level => branchWarehouseIds.includes(level.warehouseId));
        const stockValue = levels.reduce((sum, level) => {
            const part = data.parts.find(item => item.id === level.partId);
            return sum + num(level.quantity) * num(part?.costPrice ?? part?.salePrice ?? 0);
        }, 0);
        const outOfStock = levels.filter(level => num(level.quantity) <= 0).length;
        const lowStock = levels.filter(level => num(level.quantity) > 0 && num(level.quantity) < LOW_STOCK_THRESHOLD).length;

        return {
            branchId: branch.id,
            branchName: branch.name,
            sales,
            purchases,
            expenses,
            profit: sales - expenses,
            cash,
            stockValue,
            stockItems: levels.length,
            outOfStock,
            lowStock,
            invoicesCount: salesInvoices.length,
            shareOfSales: 0,
        } as BranchMetrics;
    });

    // لو فيه بيانات على الفرع الافتراضي ومش مسجل كفرع، بيتضاف صف باسمه
    // عشان مفيش فاتورة أو حركة تختفي من العرض.
    const hasDefaultData = data.invoices.some(i => branchOfDocument(i, data.warehouses) === MAIN_BRANCH_ID)
        || data.expenses.some(e => branchOfDocument(e, data.warehouses) === MAIN_BRANCH_ID)
        || data.treasury.some(t => branchOfDocument(t, data.warehouses) === MAIN_BRANCH_ID);
    if (hasDefaultData && !rows.some(row => row.branchId === MAIN_BRANCH_ID)) {
        const mainLevels = data.stockLevels.filter(level => level.warehouseId === MAIN_WAREHOUSE_ID
            || data.warehouses.find(w => w.id === level.warehouseId && !w.branchId));
        const mainSales = data.invoices.filter(i => branchOfDocument(i, data.warehouses) === MAIN_BRANCH_ID && inRange(i.date, from, to));
        const mainExpenses = data.expenses.filter(e => branchOfDocument(e, data.warehouses) === MAIN_BRANCH_ID && inRange(e.date, from, to));
        const sales = mainSales.reduce((sum, i) => sum + num(i.grandTotal), 0);
        const expenses = mainExpenses.reduce((sum, e) => sum + num(e.amount), 0);
        rows.push({
            branchId: MAIN_BRANCH_ID, branchName: 'الفرع الرئيسي',
            sales, purchases: data.purchaseInvoices.filter(p => branchOfDocument(p, data.warehouses) === MAIN_BRANCH_ID && inRange(p.date, from, to)).reduce((sum, p) => sum + num(p.grandTotal), 0),
            expenses, profit: sales - expenses,
            cash: data.treasury.filter(t => branchOfDocument(t, data.warehouses) === MAIN_BRANCH_ID && t.date?.slice(0,10) <= to).reduce((sum, t) => sum + num(t.amount), 0),
            stockValue: mainLevels.reduce((sum, level) => { const part = data.parts.find(item => item.id === level.partId); return sum + num(level.quantity) * num(part?.costPrice ?? part?.salePrice ?? 0); }, 0),
            stockItems: mainLevels.length,
            outOfStock: mainLevels.filter(l => num(l.quantity) <= 0).length,
            lowStock: mainLevels.filter(l => num(l.quantity) > 0 && num(l.quantity) < LOW_STOCK_THRESHOLD).length,
            invoicesCount: mainSales.length,
            shareOfSales: 0,
        });
    }

    const totalSales = rows.reduce((sum, row) => sum + row.sales, 0);
    return rows.map(row => ({
        ...row,
        shareOfSales: totalSales > 0 ? Math.round((row.sales / totalSales) * 1000) / 10 : 0,
    }));
}

export interface ChainTotals {
    sales: number;
    purchases: number;
    expenses: number;
    profit: number;
    cash: number;
    stockValue: number;
    outOfStock: number;
    lowStock: number;
    branches: number;
}

export function chainTotals(rows: BranchMetrics[]): ChainTotals {
    return {
        sales: rows.reduce((sum, row) => sum + row.sales, 0),
        purchases: rows.reduce((sum, row) => sum + row.purchases, 0),
        expenses: rows.reduce((sum, row) => sum + row.expenses, 0),
        profit: rows.reduce((sum, row) => sum + row.profit, 0),
        cash: rows.reduce((sum, row) => sum + row.cash, 0),
        stockValue: rows.reduce((sum, row) => sum + row.stockValue, 0),
        outOfStock: rows.reduce((sum, row) => sum + row.outOfStock, 0),
        lowStock: rows.reduce((sum, row) => sum + row.lowStock, 0),
        branches: rows.length,
    };
}

/** مقارنة: للسلاسل فرع × فرع، وللفرع الواحد الشهر الحالي مقابل اللي فات. */
export function compareBranches(rows: BranchMetrics[]): BranchMetrics[] {
    return rows.slice().sort((a, b) => b.profit - a.profit);
}

export interface PeriodRange { from: string; to: string }

export function previousPeriod(range: PeriodRange): PeriodRange {
    const from = new Date(range.from + 'T00:00:00Z');
    const to = new Date(range.to + 'T00:00:00Z');
    const days = Math.max(1, Math.round((to.getTime() - from.getTime()) / 86400000) + 1);
    const prevTo = new Date(from.getTime() - 86400000);
    const prevFrom = new Date(prevTo.getTime() - (days - 1) * 86400000);
    return { from: prevFrom.toISOString().slice(0, 10), to: prevTo.toISOString().slice(0, 10) };
}

/** محتاج انتباه: البنود اللي المفروض تظهر في كل شاشة حتى لفرع واحد. */
export interface AttentionItem {
    kind: 'stock' | 'approval' | 'cash' | 'cheque' | 'einvoice';
    label: string;
    count: number;
    branchId?: string;
}

export function attentionItems(rows: BranchMetrics[], pendingApprovals: number): AttentionItem[] {
    const items: AttentionItem[] = [];
    const outOfStock = rows.reduce((sum, row) => sum + row.outOfStock, 0);
    const lowStock = rows.reduce((sum, row) => sum + row.lowStock, 0);
    if (outOfStock > 0) items.push({ kind: 'stock', label: 'أصناف خلصت', count: outOfStock });
    if (lowStock > 0) items.push({ kind: 'stock', label: 'أصناف قاربت تخلص', count: lowStock });
    if (pendingApprovals > 0) items.push({ kind: 'approval', label: 'مستندات مستنية اعتماد', count: pendingApprovals });
    return items;
}
