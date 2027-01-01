import * as XLSX from 'xlsx';
import type { FinancialStatements, JournalEntry, LedgerAccount, TrialBalanceRow } from './accountingCore';

/**
 * تصدير وطباعة القوائم المالية ودفتر الأستاذ وميزان المراجعة.
 * الإكسيل عبر مكتبة xlsx المستخدمة أصلاً في النظام، والطباعة عبر مستند HTML
 * مستقل بالعربي من اليمين للشمال ثم أمر طباعة المتصفح (يقدر يحفظ PDF).
 */

export interface FinanceExportMeta {
    tenantName?: string;
    branchId: string;
    currency: string;
    from: string;
    to: string;
    printedBy?: string;
}

const CURRENCY_LABEL: Record<string, string> = { EGP: 'ج.م', SAR: 'ر.س', AED: 'د.إ', USD: '$' };

export const currencyLabel = (currency: string): string => CURRENCY_LABEL[(currency || '').toUpperCase()] || currency || '';

const amount = (value: number): number => Math.round((Number(value) || 0) * 100) / 100;
const money = (value: number): string => amount(value).toLocaleString('ar-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const headerRows = (title: string, meta: FinanceExportMeta): string[][] => [
    [title],
    [meta.tenantName || 'MALVIA'],
    [`الفرع: ${meta.branchId} — العملة: ${meta.currency}`],
    [`من ${meta.from} إلى ${meta.to}`],
    [],
];

const stamp = (): string => new Date().toISOString().slice(0, 10);

const fileName = (base: string, meta: FinanceExportMeta): string =>
    `MALVIA_${base}_${meta.branchId}_${meta.from}_${meta.to}.xlsx`;

const sheetFromRows = (rows: (string | number)[][]): XLSX.WorkSheet => {
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    sheet['!cols'] = [{ wch: 46 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 18 }];
    return sheet;
};

/* ---------------------------------- القوائم المالية ---------------------------------- */

export function buildStatementsWorkbook(statements: FinancialStatements, meta: FinanceExportMeta): XLSX.WorkBook {
    const wb = XLSX.utils.book_new();

    const incomeRows: (string | number)[][] = [
        ...headerRows('قائمة الدخل', meta),
        ['البند', `المبلغ (${meta.currency})`],
        ['الإيرادات', amount(statements.income.totalRevenue)],
        ...statements.income.revenueLines.map(line => [`${line.code} — ${line.name}`, amount(line.amount)] as (string | number)[]),
        [],
        ['المصروفات', amount(statements.income.totalExpenses)],
        ...statements.income.expenseLines.map(line => [`${line.code} — ${line.name}`, amount(line.amount)] as (string | number)[]),
        [],
        ['صافي الربح / الخسارة', amount(statements.income.netIncome)],
    ];
    XLSX.utils.book_append_sheet(wb, sheetFromRows(incomeRows), 'قائمة الدخل');

    const balanceRows: (string | number)[][] = [
        ...headerRows('الميزانية العمومية', meta),
        ['البند', `المبلغ (${meta.currency})`],
        ['الأصول', amount(statements.balance.totalAssets)],
        ...statements.balance.assetLines.map(line => [`${line.code} — ${line.name}`, amount(line.amount)] as (string | number)[]),
        [],
        ['الالتزامات', amount(statements.balance.totalLiabilities)],
        ...statements.balance.liabilityLines.map(line => [`${line.code} — ${line.name}`, amount(line.amount)] as (string | number)[]),
        [],
        ['حقوق الملكية', amount(statements.balance.totalEquity)],
        ...statements.balance.equityLines.map(line => [`${line.code} — ${line.name}`, amount(line.amount)] as (string | number)[]),
        ['أرباح الفترة غير المقفلة', amount(statements.balance.currentPeriodEarnings)],
        [],
        ['إجمالي الالتزامات وحقوق الملكية', amount(statements.balance.liabilitiesAndEquity)],
        ['فرق الميزانية', amount(statements.balance.difference)],
    ];
    XLSX.utils.book_append_sheet(wb, sheetFromRows(balanceRows), 'الميزانية العمومية');

    const cashFlowRows: (string | number)[][] = [
        ...headerRows('قائمة التدفقات النقدية', meta),
        ['البند', `المبلغ (${meta.currency})`],
        ['رصيد أول الفترة', amount(statements.cashFlow.openingCash)],
        ['تشغيلية', amount(statements.cashFlow.operating)],
        ['استثمارية مصنفة', amount(statements.cashFlow.investing)],
        ['تمويلية', amount(statements.cashFlow.financing)],
        ['غير مصنفة', amount(statements.cashFlow.unclassified)],
        ['صافي التغير', amount(statements.cashFlow.netChange)],
        ['رصيد آخر الفترة', amount(statements.cashFlow.closingCash)],
    ];
    XLSX.utils.book_append_sheet(wb, sheetFromRows(cashFlowRows), 'التدفقات النقدية');

    return wb;
}

export function downloadStatementsExcel(statements: FinancialStatements, meta: FinanceExportMeta): void {
    XLSX.writeFile(buildStatementsWorkbook(statements, meta), fileName('القوائم_المالية', meta));
}

/* ---------------------------------- ميزان المراجعة ---------------------------------- */

const trialHeader = (meta: FinanceExportMeta): (string | number)[][] => [
    ...headerRows('ميزان المراجعة', meta),
    ['الكود', 'الحساب', 'رصيد أول الفترة مدين', 'رصيد أول الفترة دائن', 'حركة الفترة مدين', 'حركة الفترة دائن', 'الرصيد الختامي مدين', 'الرصيد الختامي دائن'],
];

const trialRow = (row: TrialBalanceRow): (string | number)[] => [
    row.account.code,
    row.account.name,
    amount(row.openingDebit),
    amount(row.openingCredit),
    amount(row.movementDebit),
    amount(row.movementCredit),
    amount(row.closingDebit),
    amount(row.closingCredit),
];

const trialTotals = (rows: TrialBalanceRow[]): (string | number)[] => [
    '', 'الإجمالي',
    amount(rows.reduce((sum, row) => sum + row.openingDebit, 0)),
    amount(rows.reduce((sum, row) => sum + row.openingCredit, 0)),
    amount(rows.reduce((sum, row) => sum + row.movementDebit, 0)),
    amount(rows.reduce((sum, row) => sum + row.movementCredit, 0)),
    amount(rows.reduce((sum, row) => sum + row.closingDebit, 0)),
    amount(rows.reduce((sum, row) => sum + row.closingCredit, 0)),
];

export function buildTrialBalanceWorkbook(rows: TrialBalanceRow[], meta: FinanceExportMeta): XLSX.WorkBook {
    const wb = XLSX.utils.book_new();
    const sheetRows: (string | number)[][] = [...trialHeader(meta), ...rows.map(trialRow), trialTotals(rows)];
    const sheet = sheetFromRows(sheetRows);
    sheet['!cols'] = [{ wch: 12 }, { wch: 46 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 18 }];
    XLSX.utils.book_append_sheet(wb, sheet, 'ميزان المراجعة');
    return wb;
}

export function downloadTrialBalanceExcel(rows: TrialBalanceRow[], meta: FinanceExportMeta): void {
    XLSX.writeFile(buildTrialBalanceWorkbook(rows, meta), fileName('ميزان_المراجعة', meta));
}

/* ---------------------------------- دفتر اليومية ---------------------------------- */

export function buildJournalWorkbook(entries: JournalEntry[], accounts: LedgerAccount[], meta: FinanceExportMeta): XLSX.WorkBook {
    const wb = XLSX.utils.book_new();
    const rows: (string | number)[][] = [
        ...headerRows('دفتر اليومية', meta),
        ['التاريخ', 'رقم القيد', 'البيان', 'المصدر', 'الحساب', 'مدين', 'دائن'],
    ];
    entries.forEach(entry => {
        entry.lines.forEach((line, index) => {
            const account = accounts.find(item => item.id === line.accountId);
            rows.push([
                entry.date,
                entry.id,
                index === 0 ? (entry.memo || 'قيد بدون بيان') : '',
                index === 0 ? entry.source.type : '',
                `${account?.code || ''} — ${account?.name || line.accountId}`,
                amount(line.debit),
                amount(line.credit),
            ]);
        });
    });
    rows.push(['', '', 'الإجمالي', '', '',
        amount(entries.reduce((sum, entry) => sum + entry.lines.reduce((total, line) => total + line.debit, 0), 0)),
        amount(entries.reduce((sum, entry) => sum + entry.lines.reduce((total, line) => total + line.credit, 0), 0))]);
    const sheet = sheetFromRows(rows);
    sheet['!cols'] = [{ wch: 14 }, { wch: 26 }, { wch: 46 }, { wch: 16 }, { wch: 40 }, { wch: 14 }, { wch: 14 }];
    XLSX.utils.book_append_sheet(wb, sheet, 'دفتر اليومية');
    return wb;
}

export function downloadJournalExcel(entries: JournalEntry[], accounts: LedgerAccount[], meta: FinanceExportMeta): void {
    XLSX.writeFile(buildJournalWorkbook(entries, accounts, meta), fileName('دفتر_اليومية', meta));
}

/* ---------------------------------- الطباعة ---------------------------------- */

const escapeHtml = (value: unknown): string => String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const documentHtml = (title: string, meta: FinanceExportMeta, body: string): string => `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${escapeHtml(title)} — ${escapeHtml(meta.branchId)} ${escapeHtml(meta.from)}</title>
<style>
  @page { size: A4; margin: 14mm 12mm; }
  * { box-sizing: border-box; }
  body { font-family: "Cairo", "Noto Sans Arabic", "Segoe UI", Tahoma, sans-serif; color: #17161B; margin: 0; font-size: 12px; }
  h1 { font-size: 18px; margin: 0 0 4px; }
  .meta { color: #6B7076; font-size: 11px; margin-bottom: 14px; line-height: 1.6; }
  .brand { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 2px solid #E0273C; padding-bottom: 8px; margin-bottom: 12px; }
  .brand strong { color: #E0273C; font-size: 13px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 14px; }
  th, td { padding: 6px 8px; border-bottom: 1px solid #E9EAEE; text-align: right; }
  thead th { background: #F4F5F7; font-weight: 700; }
  td.num, th.num { text-align: left; font-variant-numeric: tabular-nums; white-space: nowrap; }
  tr.total td { font-weight: 700; border-top: 2px solid #17161B; background: #F8F9F9; }
  tr.section td { font-weight: 700; background: #FDEEF0; }
  .negative { color: #A3172A; }
  .footer { margin-top: 16px; color: #6B7076; font-size: 10px; border-top: 1px solid #E9EAEE; padding-top: 8px; }
</style></head><body>
<div class="brand"><h1>${escapeHtml(title)}</h1><strong>MALVIA</strong></div>
<div class="meta">
  <div>${escapeHtml(meta.tenantName || '')}</div>
  <div>الفرع: ${escapeHtml(meta.branchId)} • العملة: ${escapeHtml(meta.currency)} • الفترة: من ${escapeHtml(meta.from)} إلى ${escapeHtml(meta.to)}</div>
</div>
${body}
<div class="footer">طُبعت في ${escapeHtml(stamp())}${meta.printedBy ? ' — بواسطة ' + escapeHtml(meta.printedBy) : ''} • القوائم مبنية على القيود المرحلة فقط.</div>
</body></html>`;

export function printHtmlDocument(title: string, meta: FinanceExportMeta, body: string): void {
    const html = documentHtml(title, meta, body);
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.position = 'fixed';
    frame.style.right = '-10000px';
    frame.style.width = '0';
    frame.style.height = '0';
    frame.style.border = '0';
    document.body.appendChild(frame);
    const cleanup = () => window.setTimeout(() => frame.remove(), 1000);
    frame.onload = () => {
        try {
            frame.contentWindow?.focus();
            frame.contentWindow?.print();
        } finally {
            cleanup();
        }
    };
    frame.srcdoc = html;
}

const moneyCell = (value: number): string => {
    const formatted = money(value);
    return `<td class="num${amount(value) < 0 ? ' negative' : ''}">${escapeHtml(formatted)}</td>`;
};

const lineRows = (rows: { code: string; name: string; amount: number }[]): string =>
    rows.map(row => `<tr><td>${escapeHtml(row.code)} — ${escapeHtml(row.name)}</td>${moneyCell(row.amount)}</tr>`).join('');

export function statementsHtml(statements: FinancialStatements, meta: FinanceExportMeta): string {
    const cur = escapeHtml(currencyLabel(meta.currency));
    const income = `
<table>
  <thead><tr><th>قائمة الدخل</th><th class="num">المبلغ (${cur})</th></tr></thead>
  <tbody>
    <tr class="section"><td>الإيرادات</td>${moneyCell(statements.income.totalRevenue)}</tr>
    ${lineRows(statements.income.revenueLines)}
    <tr class="section"><td>المصروفات</td>${moneyCell(statements.income.totalExpenses)}</tr>
    ${lineRows(statements.income.expenseLines)}
    <tr class="total"><td>صافي الربح / الخسارة</td>${moneyCell(statements.income.netIncome)}</tr>
  </tbody>
</table>`;
    const balance = `
<table>
  <thead><tr><th>الميزانية العمومية</th><th class="num">المبلغ (${cur})</th></tr></thead>
  <tbody>
    <tr class="section"><td>الأصول</td>${moneyCell(statements.balance.totalAssets)}</tr>
    ${lineRows(statements.balance.assetLines)}
    <tr class="section"><td>الالتزامات</td>${moneyCell(statements.balance.totalLiabilities)}</tr>
    ${lineRows(statements.balance.liabilityLines)}
    <tr class="section"><td>حقوق الملكية</td>${moneyCell(statements.balance.totalEquity)}</tr>
    ${lineRows(statements.balance.equityLines)}
    <tr><td>أرباح الفترة غير المقفلة</td>${moneyCell(statements.balance.currentPeriodEarnings)}</tr>
    <tr class="total"><td>إجمالي الالتزامات وحقوق الملكية</td>${moneyCell(statements.balance.liabilitiesAndEquity)}</tr>
    <tr class="total"><td>فرق الميزانية</td>${moneyCell(statements.balance.difference)}</tr>
  </tbody>
</table>`;
    const cash = `
<table>
  <thead><tr><th>التدفقات النقدية</th><th class="num">المبلغ (${cur})</th></tr></thead>
  <tbody>
    <tr><td>رصيد أول الفترة</td>${moneyCell(statements.cashFlow.openingCash)}</tr>
    <tr><td>تشغيلية</td>${moneyCell(statements.cashFlow.operating)}</tr>
    <tr><td>استثمارية مصنفة</td>${moneyCell(statements.cashFlow.investing)}</tr>
    <tr><td>تمويلية</td>${moneyCell(statements.cashFlow.financing)}</tr>
    <tr><td>غير مصنفة</td>${moneyCell(statements.cashFlow.unclassified)}</tr>
    <tr class="total"><td>رصيد آخر الفترة</td>${moneyCell(statements.cashFlow.closingCash)}</tr>
  </tbody>
</table>`;
    return income + balance + cash;
}

export function printStatements(statements: FinancialStatements, meta: FinanceExportMeta): void {
    printHtmlDocument('القوائم المالية', meta, statementsHtml(statements, meta));
}

export function trialBalanceHtml(rows: TrialBalanceRow[], meta: FinanceExportMeta): string {
    const cur = escapeHtml(currencyLabel(meta.currency));
    const body = rows.map(row => `<tr>
      <td>${escapeHtml(row.account.code)}</td><td>${escapeHtml(row.account.name)}</td>
      ${moneyCell(row.openingDebit)}${moneyCell(row.openingCredit)}
      ${moneyCell(row.movementDebit)}${moneyCell(row.movementCredit)}
      ${moneyCell(row.closingDebit)}${moneyCell(row.closingCredit)}</tr>`).join('');
    const totals = trialTotals(rows);
    return `<table>
  <thead>
    <tr><th rowspan="2">كود</th><th rowspan="2">الحساب</th><th colspan="2">رصيد ما قبل الفترة</th><th colspan="2">حركة الفترة</th><th colspan="2">الرصيد الختامي</th></tr>
    <tr><th class="num">مدين (${cur})</th><th class="num">دائن (${cur})</th><th class="num">مدين</th><th class="num">دائن</th><th class="num">مدين</th><th class="num">دائن</th></tr>
  </thead>
  <tbody>${body}</tbody>
  <tfoot><tr class="total"><td colspan="2">الإجمالي</td>${totals.slice(2).map(value => `<td class="num">${escapeHtml(value)}</td>`).join('')}</tr></tfoot>
</table>`;
}

export function printTrialBalance(rows: TrialBalanceRow[], meta: FinanceExportMeta): void {
    printHtmlDocument('ميزان المراجعة', meta, trialBalanceHtml(rows, meta));
}

export function journalHtml(entries: JournalEntry[], accounts: LedgerAccount[], meta: FinanceExportMeta): string {
    const cur = escapeHtml(currencyLabel(meta.currency));
    const blocks = entries.map(entry => {
        const lines = entry.lines.map(line => {
            const account = accounts.find(item => item.id === line.accountId);
            return `<tr><td>${escapeHtml(account?.code || '')} — ${escapeHtml(account?.name || line.accountId)}</td>${moneyCell(line.debit)}${moneyCell(line.credit)}</tr>`;
        }).join('');
        const total = entry.lines.reduce((sum, line) => sum + line.debit, 0);
        return `<table>
  <thead><tr><th>${escapeHtml(entry.date)} • ${escapeHtml(entry.memo || 'قيد بدون بيان')} • ${escapeHtml(entry.source.type)}</th><th class="num">مدين (${cur})</th><th class="num">دائن (${cur})</th></tr></thead>
  <tbody>${lines}<tr class="total"><td>إجمالي القيد</td><td class="num">${escapeHtml(money(total))}</td><td class="num">${escapeHtml(money(total))}</td></tr></tbody>
</table>`;
    }).join('');
    return blocks || '<p>لا توجد قيود في الفترة المحددة.</p>';
}

export function printJournal(entries: JournalEntry[], accounts: LedgerAccount[], meta: FinanceExportMeta): void {
    printHtmlDocument('دفتر اليومية', meta, journalHtml(entries, accounts, meta));
}
