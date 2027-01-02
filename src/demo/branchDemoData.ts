import type { AutoPart, Expense, Invoice, PurchaseInvoice, StockLevel, TreasuryTransaction, Warehouse } from '../types/autoParts';
import type { Branch } from '../utils/branches';

/**
 * بيانات وهمية لنسخة العرض فقط (‎/branches?demo=1).
 * مش بتقرا ولا بتكتب أي بيانات حقيقية، ومش بتلمس أي قاعدة بيانات.
 * أرقامها مولّدة بنفس المولّد في كل مرة عشان العرض يبقى ثابت.
 */

const seed = (value: number) => {
    let state = value;
    return () => {
        state = (state * 1103515245 + 12345) % 2147483648;
        return state / 2147483648;
    };
};

const rand = seed(20270102);
const day = (offset: number) => {
    const date = new Date();
    date.setDate(date.getDate() - offset);
    return date.toISOString().slice(0, 10);
};

export const demoBranches: Branch[] = [
    { id: 'BR-1', name: 'فرع مدينة نصر', active: true, createdAt: '2026-03-01' },
    { id: 'BR-2', name: 'فرع المهندسين', active: true, createdAt: '2026-05-12' },
    { id: 'BR-3', name: 'فرع المعادي', active: true, createdAt: '2026-07-03' },
    { id: 'BR-4', name: 'فرع الإسكندرية', active: true, createdAt: '2026-08-19' },
    { id: 'BR-5', name: 'فرع طنطا', active: true, createdAt: '2026-10-05' },
    { id: 'BR-6', name: 'فرع أسيوط', active: true, createdAt: '2026-11-21' },
];

export const demoWarehouses: Warehouse[] = [
    { id: 'main', name: 'المخزن المركزي', active: true, createdAt: '2026-03-01' },
    ...demoBranches.map((branch, index) => ({
        id: 'W-' + (index + 1),
        name: 'مخزن ' + branch.name,
        branchId: branch.id,
        active: true,
        createdAt: branch.createdAt,
    })),
];

const partNames = ['فلتر زيت', 'طقم فرامل', 'بوجيهات', 'مساعدين أمامي', 'بطارية 70 أمبير', 'سير كاتينة', 'ردياتير', 'شمعة إشعال'];
const demoParts: AutoPart[] = partNames.map((name, index) => ({
    id: 'P-' + (index + 1),
    partNumber: 'SKU-' + String(1000 + index),
    name,
    category: 'قطع أساسية',
    unit: 'قطعة',
    purchasePrice: 120 + index * 40,
    salePrice: 180 + index * 65,
    stockQuantity: 40 - index * 4,
    minStock: 8,
    location: 'رف ' + (index + 1),
} as unknown as AutoPart));

const invoices: Invoice[] = [];
const purchaseInvoices: PurchaseInvoice[] = [];
const expenses: Expense[] = [];
const treasury: TreasuryTransaction[] = [];
const stockLevels: StockLevel[] = [];

demoBranches.forEach((branch, branchIndex) => {
    const scale = 1 - branchIndex * 0.12;
    for (let d = 0; d < 45; d += 1) {
        const count = Math.round((6 + rand() * 6) * scale);
        for (let i = 0; i < count; i += 1) {
            const total = Math.round((350 + rand() * 2600) * scale);
            invoices.push({
                id: `INV-${branch.id}-${d}-${i}`,
                invoiceNumber: `${branchIndex + 1}-${d}-${i}`,
                date: day(d),
                time: '12:00',
                customerName: 'عميل نقدي',
                items: [],
                subtotal: total,
                grandTotal: total,
                paidAmount: total,
                paymentMethod: 'كاش (نقدي)',
                warehouseId: 'W-' + (branchIndex + 1),
                branchId: branch.id,
            } as unknown as Invoice);
        }
        if (d % 7 === 0) {
            const cost = Math.round((900 + rand() * 2500) * scale);
            purchaseInvoices.push({
                id: `PUR-${branch.id}-${d}`,
                invoiceNumber: `P-${branchIndex}-${d}`,
                date: day(d),
                supplierName: 'مورد الجملة',
                items: [],
                subtotal: cost,
                grandTotal: cost,
                warehouseId: 'W-' + (branchIndex + 1),
                branchId: branch.id,
            } as unknown as PurchaseInvoice);
        }
        if (d % 3 === 0) {
            expenses.push({
                id: `EXP-${branch.id}-${d}`,
                title: d % 6 === 0 ? 'إيجار' : 'كهرباء ومياه',
                category: 'مصروفات تشغيلية',
                amount: Math.round((300 + rand() * 700) * scale),
                date: day(d),
                paymentMethod: 'كاش (نقدي)',
                recordedBy: 'مدير الفرع',
                branchId: branch.id,
            } as unknown as Expense);
        }
    }
    treasury.push({
        id: `TR-${branch.id}`,
        txNumber: 'T-' + branchIndex,
        date: day(0),
        time: '20:00',
        type: 'إيراد',
        category: 'مبيعات كاشير (فواتير بيع)',
        amount: Math.round((18000 + rand() * 40000) * scale),
        paymentMethod: 'كاش (نقدي)',
        balanceAfter: 0,
        description: 'رصيد خزينة الفرع',
        recordedBy: 'النظام',
        branchId: branch.id,
    } as unknown as TreasuryTransaction);

    demoParts.forEach((part, partIndex) => {
        const quantity = partIndex === 0 ? 0 : partIndex === 1 ? 2 : Math.round(6 + rand() * 30);
        stockLevels.push({ id: `${part.id}|W-${branchIndex + 1}`, partId: part.id, warehouseId: 'W-' + (branchIndex + 1), quantity });
    });
});

export const demoBranchData = {
    branches: demoBranches,
    warehouses: demoWarehouses,
    invoices,
    purchaseInvoices,
    expenses,
    treasury,
    stockLevels,
    parts: demoParts,
};
