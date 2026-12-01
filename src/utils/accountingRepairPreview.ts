import type { Invoice, SalesReturn } from '../types/autoParts';
import type { AccountingContext, AccountingPeriod, JournalEntry, LedgerAccount } from './accountingCore';
import { createDefaultChartOfAccounts, ensureAccountingPeriodForDocument } from './accountingCore';
import { prepareAccountingDocumentPosting } from './accountingDocumentPosting';
import { summarizeOpeningBalances, type OpeningBalanceRecord } from './openingBalanceLogic';

export interface AccountingRepairPreviewInput {
  context: AccountingContext;
  invoices: Invoice[];
  salesReturns: SalesReturn[];
  accountingAccounts: LedgerAccount[];
  accountingPeriods: AccountingPeriod[];
  accountingJournalEntries: JournalEntry[];
  openingBalances: Array<Pick<OpeningBalanceRecord, 'status' | 'cutoverDate' | 'partners' | 'lines'>>;
  bankAccounts?: Array<{ id: string; name: string; active?: boolean }>;
}

export interface AccountingRepairPreviewItem {
  sourceType: 'sales.invoice' | 'sales.return';
  sourceId: string;
  documentNumber: string;
  amount: number;
  status: 'ready' | 'blocked' | 'already-posted';
  reason?: string;
  proposedEntry?: JournalEntry;
}

export interface AccountingRepairPreview {
  cutoverDate: string | null;
  items: AccountingRepairPreviewItem[];
  readyCount: number;
  blockedCount: number;
  alreadyPostedCount: number;
  proposedDebit: number;
  proposedCredit: number;
  /** Always true: this function only creates an in-memory preview. */
  readOnly: true;
}

/**
 * Builds a deterministic, in-memory repair preview for missing post-cutover sales journals.
 * It never persists entries, mutates source documents, changes balances, or creates opening journals.
 * A caller must obtain explicit manager approval through a separate protected workflow before posting.
 */
export function buildAccountingRepairPreview(input: AccountingRepairPreviewInput): AccountingRepairPreview {
  const approvedCutovers = input.openingBalances
    .filter(row => row.status === 'approved' && /^\d{4}-\d{2}-\d{2}$/.test(String(row.cutoverDate || '')))
    .map(row => String(row.cutoverDate)).sort();
  const cutoverDate = approvedCutovers[0] || null;
  const openingRecord = input.openingBalances.find(row => row.status === 'approved' && row.cutoverDate === cutoverDate);
  const openingDifference = openingRecord ? summarizeOpeningBalances(openingRecord).reconciliationDifference : null;
  const items: AccountingRepairPreviewItem[] = [];
  if (!cutoverDate) return summary(null, items);

  const defaults = createDefaultChartOfAccounts(input.context);
  const accounts = [...input.accountingAccounts];
  const knownKeys = new Set(accounts.map(account => account.systemKey).filter(Boolean));
  for (const account of defaults) {
    if (account.systemKey && !knownKeys.has(account.systemKey) && !accounts.some(row => row.id === account.id)) {
      accounts.push(account);
    }
  }
  (input.bankAccounts || []).filter(bank => bank.active !== false).forEach((bank, index) => {
    const systemKey = 'bank:' + bank.id;
    if (!accounts.some(account => account.systemKey === systemKey)) {
      accounts.push({
        ...input.context, currency: input.context.currency.toUpperCase(),
        id: input.context.tenantId + ':' + input.context.branchId + ':' + systemKey,
        code: '101-' + String(index + 1).padStart(3, '0'),
        name: 'البنك — ' + bank.name, type: 'asset', normalBalance: 'debit', systemKey, active: true,
      });
    }
  });

  const simulatedEntries = [...input.accountingJournalEntries];
  const findSourceJournal = (sourceType: string, sourceId: string) =>
    simulatedEntries.find(entry => entry.source?.type === sourceType && entry.source?.id === sourceId);
  const isSourceJournalReversed = (entry: JournalEntry) =>
    simulatedEntries.some(reversal => reversal.source?.type === 'journal.reversal'
      && (reversal.source?.id === entry.id || (reversal as JournalEntry & { reversalOf?: string }).reversalOf === entry.id));

  const candidates: Array<{ sourceType: 'sales.invoice' | 'sales.return'; document: Invoice | SalesReturn; originalInvoice?: Invoice; amount: number; number: string }> = [];
  for (const invoice of input.invoices) {
    if (!invoice?.id || !/^\d{4}-\d{2}-\d{2}$/.test(String(invoice.date || '')) || invoice.date <= cutoverDate) continue;
    if (['ملغاة', 'ملغي', 'ملغى', 'cancelled', 'canceled', 'void'].includes(String(invoice.status || '').trim().toLowerCase())) continue;
    candidates.push({ sourceType: 'sales.invoice', document: invoice, amount: Number(invoice.grandTotal) || 0, number: invoice.invoiceNumber || invoice.id });
  }
  for (const salesReturn of input.salesReturns) {
    if (!salesReturn?.id || !/^\d{4}-\d{2}-\d{2}$/.test(String(salesReturn.date || '')) || salesReturn.date <= cutoverDate) continue;
    const originalInvoice = input.invoices.find(invoice => invoice.id === salesReturn.invoiceId);
    candidates.push({ sourceType: 'sales.return', document: salesReturn, originalInvoice, amount: Number(salesReturn.totalRefundAmount) || 0, number: salesReturn.returnNumber || salesReturn.id });
  }

  candidates.sort((a, b) => String(a.document.date).localeCompare(String(b.document.date))
    || a.sourceType.localeCompare(b.sourceType) || a.document.id.localeCompare(b.document.id));

  for (const candidate of candidates) {
    // A return cannot be considered safe if its post-cutover source sale was reversed
    // or never journaled. Keep the return out of "already posted" until manager review.
    if (candidate.sourceType === 'sales.return' && candidate.originalInvoice
      && candidate.originalInvoice.date > cutoverDate) {
      const originalJournal = findSourceJournal('sales.invoice', candidate.originalInvoice.id);
      if (!originalJournal) {
        items.push({ sourceType: candidate.sourceType, sourceId: candidate.document.id,
          documentNumber: candidate.number, amount: candidate.amount, status: 'blocked',
          reason: 'ORIGINAL_SALES_INVOICE_JOURNAL_MISSING_REQUIRES_MANAGER_REVIEW' });
        continue;
      }
      if (isSourceJournalReversed(originalJournal)) {
        items.push({ sourceType: candidate.sourceType, sourceId: candidate.document.id,
          documentNumber: candidate.number, amount: candidate.amount, status: 'blocked',
          reason: 'ORIGINAL_SALES_INVOICE_JOURNAL_REVERSED_REQUIRES_MANAGER_REVIEW' });
        continue;
      }
    }
    const sourceJournal = findSourceJournal(candidate.sourceType, candidate.document.id);
    if (sourceJournal && isSourceJournalReversed(sourceJournal)) {
      items.push({ sourceType: candidate.sourceType, sourceId: candidate.document.id, documentNumber: candidate.number,
        amount: candidate.amount, status: 'blocked', reason: 'SOURCE_JOURNAL_REVERSED_REQUIRES_MANAGER_REPOST' });
      continue;
    }
    if (sourceJournal) {
      items.push({ sourceType: candidate.sourceType, sourceId: candidate.document.id, documentNumber: candidate.number,
        amount: candidate.amount, status: 'already-posted' });
      continue;
    }
    if (candidate.sourceType === 'sales.return' && !candidate.originalInvoice) {
      items.push({ sourceType: candidate.sourceType, sourceId: candidate.document.id, documentNumber: candidate.number,
        amount: candidate.amount, status: 'blocked', reason: 'ORIGINAL_SALES_INVOICE_NOT_FOUND' });
      continue;
    }
    if (openingDifference === null || Math.abs(openingDifference) > 0.009) {
      items.push({ sourceType: candidate.sourceType, sourceId: candidate.document.id, documentNumber: candidate.number,
        amount: candidate.amount, status: 'blocked', reason: 'OPENING_BALANCE_UNRECONCILED_REQUIRES_MANAGER_REVIEW' });
      continue;
    }
    const date = candidate.document.date;
    const periods = ensureAccountingPeriodForDocument(input.context, date, input.accountingPeriods);
    // The stored invoice reflects completed returns. For validating this historical return,
    // reconstruct the invoice state immediately before this return only; preserve prior returns.
    let sourceOriginalInvoice = candidate.originalInvoice;
    if (candidate.sourceType === 'sales.return' && sourceOriginalInvoice) {
      const salesReturn = candidate.document as SalesReturn;
      const returnItems = salesReturn.items || [];
      sourceOriginalInvoice = {
        ...sourceOriginalInvoice,
        returnedAmount: Math.max(0, (sourceOriginalInvoice.returnedAmount || 0) - (Number(salesReturn.totalRefundAmount) || 0)),
        items: sourceOriginalInvoice.items.map((line, index) => {
          const lineId = line.lineId || sourceOriginalInvoice!.id + ':' + index;
          const returnedHere = returnItems
            .filter(item => item.lineId === lineId)
            .reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
          return returnedHere > 0
            ? { ...line, returnedQuantity: Math.max(0, (line.returnedQuantity || 0) - returnedHere) }
            : line;
        }),
      };
    }
    const result = prepareAccountingDocumentPosting({
      kind: candidate.sourceType,
      document: candidate.document,
      context: input.context,
      accounts,
      periods,
      existingEntries: simulatedEntries,
      actor: 'معاينة ترحيل — دون اعتماد',
      createdAt: date + 'T00:00:00.000Z',
      ...(sourceOriginalInvoice ? { originalInvoice: sourceOriginalInvoice } : {}),
    });
    if (result.status === 'posted') {
      simulatedEntries.push(result.entry);
      items.push({ sourceType: candidate.sourceType, sourceId: candidate.document.id, documentNumber: candidate.number,
        amount: candidate.amount, status: 'ready', proposedEntry: result.entry });
    } else if (result.status === 'already-posted') {
      items.push({ sourceType: candidate.sourceType, sourceId: candidate.document.id, documentNumber: candidate.number,
        amount: candidate.amount, status: 'already-posted' });
    } else {
      items.push({ sourceType: candidate.sourceType, sourceId: candidate.document.id, documentNumber: candidate.number,
        amount: candidate.amount, status: 'blocked', reason: 'reason' in result ? result.reason : result.error || 'POSTING_NOT_READY' });
    }
  }
  return summary(cutoverDate, items);
}

function summary(cutoverDate: string | null, items: AccountingRepairPreviewItem[]): AccountingRepairPreview {
  const proposed = items.filter(item => item.status === 'ready').flatMap(item => item.proposedEntry?.lines || []);
  const proposedDebit = Math.round(proposed.reduce((sum, line) => sum + line.debit, 0) * 100) / 100;
  const proposedCredit = Math.round(proposed.reduce((sum, line) => sum + line.credit, 0) * 100) / 100;
  return {
    cutoverDate, items,
    readyCount: items.filter(item => item.status === 'ready').length,
    blockedCount: items.filter(item => item.status === 'blocked').length,
    alreadyPostedCount: items.filter(item => item.status === 'already-posted').length,
    proposedDebit, proposedCredit, readOnly: true,
  };
}
