export type IntegritySeverity = 'critical' | 'warning' | 'info';
export interface IntegrityIssue {
  id: string;
  severity: IntegritySeverity;
  code: string;
  title: string;
  detail: string;
  resource: string;
  recordIds: string[];
  action: 'manager_review' | 'safe_normalization' | 'observe';
}
export interface IntegrityInput {
  invoices?: any[]; purchaseInvoices?: any[]; salesReturns?: any[]; purchaseReturns?: any[];
  accountingAccounts?: any[]; accountingPeriods?: any[];
  accountingContext?: { tenantId: string; branchId: string; currency: string };
  treasury?: any[]; bankAccounts?: any[]; bankLedgerEntries?: any[];
  accountingJournalEntries?: any[]; stockMovements?: any[]; parts?: any[];
  supplierPayments?: any[]; expenses?: any[]; cheques?: any[]; openingBalances?: any[];
}
const arr = (v: unknown): any[] => Array.isArray(v) ? v : [];
const round = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
const issue = (severity: IntegritySeverity, code: string, title: string, detail: string, resource: string, ids: string[] = [], action: IntegrityIssue['action'] = 'manager_review'): IntegrityIssue => ({
  id: code + ':' + resource + ':' + ids.slice().sort().join(','), severity, code, title, detail, resource, recordIds: ids, action,
});

/**
 * Read-only integrity scan. It never mutates, repairs, posts, reverses, or deletes source records.
 * Amount disagreements and historical conflicts are always routed to a manager.
 */
export function scanDataIntegrity(input: IntegrityInput): IntegrityIssue[] {
  const issues: IntegrityIssue[] = [];
  const resources: Array<[string, any[]]> = Object.entries(input).map(([name, rows]) => [name, arr(rows)]);
  for (const [resource, rows] of resources) {
    const seen = new Set<string>();
    const duplicates = new Set<string>();
    for (const row of rows) {
      if (!row || row.id == null || String(row.id).trim() === '') continue;
      const id = String(row.id);
      if (seen.has(id)) duplicates.add(id);
      seen.add(id);
    }
    if (duplicates.size) issues.push(issue('critical', 'DUPLICATE_RECORD_ID', 'معرّفات سجلات مكررة', 'يوجد أكثر من سجل بالمعرّف نفسه. أوقف التصحيح التلقائي واعرض السجلات للمدير.', resource, [...duplicates]));
  }

  const accounts = new Set(arr(input.bankAccounts).filter(a => a?.active !== false).map(a => String(a?.id || '')));
  const bankEntries = arr(input.bankLedgerEntries);
  for (const entry of bankEntries) {
    if (!entry || !entry.id) {
      issues.push(issue('critical', 'BANK_ENTRY_ID_MISSING', 'حركة بنكية بلا معرّف', 'لا يمكن مطابقة الحركة أو ضمان عدم تكرارها.', 'bankLedgerEntries', []));
      continue;
    }
    if (!Number.isFinite(Number(entry.amount)) || Number(entry.amount) <= 0 || !['in','out'].includes(entry.direction)) {
      issues.push(issue('critical', 'BANK_ENTRY_VALUE_INVALID', 'قيمة أو اتجاه حركة بنكية غير صالح', 'راجع المبلغ والاتجاه والحركة الأصلية قبل أي تعديل.', 'bankLedgerEntries', [String(entry.id)]));
    }
    if (entry.accountKind === 'bank' && (!entry.bankAccountId || !accounts.has(String(entry.bankAccountId)))) {
      issues.push(issue('warning', 'BANK_ACCOUNT_REFERENCE_MISSING', 'حركة مرتبطة بحساب بنكي غير موجود أو غير نشط', 'لا تغيّر الحساب تلقائيًا؛ يحتاج المدير إلى مطابقة الحركة مع كشف البنك.', 'bankLedgerEntries', [String(entry.id)]));
    }
  }

  for (const journal of arr(input.accountingJournalEntries)) {
    if (!journal?.id || !Array.isArray(journal.lines) || journal.lines.length === 0) {
      issues.push(issue('critical', 'JOURNAL_STRUCTURE_INVALID', 'قيد يومية ناقص البيانات', 'القيد لا يحتوي على معرّف أو بنود صالحة؛ يلزم فحص المدير قبل اعتماده.', 'accountingJournalEntries', [String(journal?.id || 'unknown')]));
      continue;
    }
    let debit = 0, credit = 0, invalid = false;
    for (const line of journal.lines) {
      const d = Number(line?.debit), c = Number(line?.credit);
      if (!Number.isFinite(d) || !Number.isFinite(c) || d < 0 || c < 0 || (d > 0 && c > 0)) invalid = true;
      debit += Number.isFinite(d) ? d : 0;
      credit += Number.isFinite(c) ? c : 0;
    }
    if (invalid || round(debit) !== round(credit) || round(debit) <= 0) {
      issues.push(issue('critical', 'JOURNAL_UNBALANCED', 'قيد يومية غير متوازن', `إجمالي المدين ${round(debit)} ج.م مقابل الدائن ${round(credit)} ج.م. لا يتم إنشاء قيد تعويضي تلقائي.`, 'accountingJournalEntries', [String(journal.id)]));
    }
  }

  // A source document must have exactly one posted journal after accounting is enabled.
  // Missing historical postings are surfaced for manager review; this scan never creates them.
  const journalSources = new Map<string, string[]>();
  for (const journal of arr(input.accountingJournalEntries)) {
    const sourceType = String(journal?.source?.type || '');
    const sourceId = String(journal?.source?.id || '');
    if (!sourceType || !sourceId) continue;
    const key = sourceType + ':' + sourceId;
    journalSources.set(key, [...(journalSources.get(key) || []), String(journal.id || 'unknown')]);
  }
  for (const [key, journalIds] of journalSources) {
    if (journalIds.length > 1) {
      issues.push(issue('critical', 'DUPLICATE_JOURNAL_SOURCE', 'أكثر من قيد لنفس المستند', 'يوجد أكثر من قيد مرتبط بالمستند نفسه. لا تحذف أو تعكس أي قيد تلقائيًا؛ يلزم فحص المدير.', 'accountingJournalEntries', journalIds));
    }
  }
  const cutoverDate = arr(input.openingBalances)
    .filter(record => record?.status === 'approved' && /^\d{4}-\d{2}-\d{2}$/.test(String(record?.cutoverDate || '')))
    .map(record => String(record.cutoverDate)).sort()[0];
  const coverageChecks: Array<{ rows: any[]; resource: string; sourceType: string; title: string }> = [
    { rows: arr(input.invoices), resource: 'invoices', sourceType: 'sales.invoice', title: 'فاتورة بيع بلا قيد يومية' },
    { rows: arr(input.purchaseInvoices), resource: 'purchaseInvoices', sourceType: 'purchase.invoice', title: 'فاتورة شراء بلا قيد يومية' },
    { rows: arr(input.salesReturns), resource: 'salesReturns', sourceType: 'sales.return', title: 'مرتجع بيع بلا قيد يومية' },
    { rows: arr(input.purchaseReturns), resource: 'purchaseReturns', sourceType: 'purchase.return', title: 'مرتجع شراء بلا قيد يومية' },
  ];
  for (const check of coverageChecks) {
    for (const record of check.rows) {
      if (!record?.id || !cutoverDate || !/^\d{4}-\d{2}-\d{2}$/.test(String(record.date || '')) || String(record.date) < cutoverDate) continue;
      const status = String(record.status || record.paymentStatus || '').trim().toLowerCase();
      if (['cancelled', 'canceled', 'void', 'ملغي', 'ملغى', 'ملغاة'].includes(status)) continue;
      if (!journalSources.has(check.sourceType + ':' + String(record.id))) {
        issues.push(issue('warning', 'SOURCE_DOCUMENT_JOURNAL_MISSING', check.title, 'المستند موجود دون قيد يومية مطابق في البيانات المتاحة. قد يكون سجلًا تاريخيًا قبل الترحيل؛ راجع تاريخ بدء المحاسبة وحالة المستند قبل أي ترحيل.', check.resource, [String(record.id)]));
      }
    }
  }

  const invoices = arr(input.invoices);
  for (const invoice of invoices) {
    if (!invoice?.id || !Array.isArray(invoice.payments) || invoice.payments.length === 0) continue;
    const total = Number(invoice.grandTotal);
    const paid = invoice.payments.reduce((sum: number, p: any) => sum + (Number.isFinite(Number(p?.amount)) ? Number(p.amount) : 0), 0);
    if (Number.isFinite(total) && round(paid) > round(total) + 0.01) {
      issues.push(issue('warning', 'INVOICE_OVERCOLLECTED', 'تحصيلات الفاتورة أكبر من إجماليها', `إجمالي الفاتورة ${round(total)} ج.م والتحصيلات ${round(paid)} ج.م. راجع المرتجعات والتسويات قبل التصحيح.`, 'invoices', [String(invoice.id)]));
    }
  }

  const movements = arr(input.stockMovements);
  for (const movement of movements) {
    if (!movement?.id || !movement.partId || !Number.isFinite(Number(movement.qtyDelta))) {
      issues.push(issue('warning', 'STOCK_MOVEMENT_INCOMPLETE', 'حركة مخزون ناقصة أو غير مرتبطة بصنف', 'تحتاج مطابقة مع الصنف والمستند قبل إعادة بناء الرصيد.', 'stockMovements', [String(movement?.id || 'unknown')]));
    }
  }

  if (!issues.length) issues.push(issue('info', 'SCAN_NO_EXCEPTIONS', 'لم يرصد الفحص قواعد تعارض ضمن البيانات المتاحة', 'هذه نتيجة فحص القواعد الحالية فقط، وليست اعتمادًا نهائيًا أو تدقيقًا خارجيًا.', 'all', [], 'observe'));
  return issues;
}
