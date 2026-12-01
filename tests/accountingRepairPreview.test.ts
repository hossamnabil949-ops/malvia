import assert from 'node:assert/strict';
import { createDefaultChartOfAccounts } from '../src/utils/accountingCore.js';
import { buildAccountingRepairPreview } from '../src/utils/accountingRepairPreview.js';
import type { Invoice } from '../src/types/autoParts.js';

const context = { tenantId: 'tenant-qa', branchId: 'MAIN', currency: 'EGP' };
const accounts = createDefaultChartOfAccounts(context);
const periods = [{
  ...context, id: 'FY-2026', name: 'FY 2026', startDate: '2026-01-01',
  endDate: '2026-12-31', status: 'open' as const,
}];
const invoice = {
  id: 'invoice-preview-1', invoiceNumber: 'INV-QA-001', date: '2026-11-25',
  status: 'مسددة', subtotal: 100, discount: 0, tax: 0, grandTotal: 100,
  paymentMethod: 'كاش (نقدي)', payments: [{ method: 'كاش (نقدي)', amount: 100 }],
  creditAmount: 0,
  items: [{ lineId: 'invoice-preview-1:0', partId: 'part-1', partName: 'Test part',
    partNumber: 'P-1', quantity: 1, unitPrice: 100, costPrice: 60 }],
} as unknown as Invoice;

const before = JSON.stringify({ invoice, accounts, periods });
const preview = buildAccountingRepairPreview({
  context, invoices: [invoice], salesReturns: [], accountingAccounts: accounts,
  accountingPeriods: periods, accountingJournalEntries: [],
  openingBalances: [{ status: 'approved', cutoverDate: '2026-11-24', partners: [], lines: [] }],
});
assert.equal(preview.readOnly, true);
assert.equal(preview.readyCount, 1);
assert.equal(preview.blockedCount, 0);
assert.equal(preview.items[0].status, 'ready');
assert.ok(preview.items[0].proposedEntry);
assert.equal(preview.proposedDebit, preview.proposedCredit);
assert.equal(JSON.stringify({ invoice, accounts, periods }), before);

const alreadyPosted = buildAccountingRepairPreview({
  context, invoices: [invoice], salesReturns: [], accountingAccounts: accounts,
  accountingPeriods: periods,
  accountingJournalEntries: [preview.items[0].proposedEntry!],
  openingBalances: [{ status: 'approved', cutoverDate: '2026-11-24', partners: [], lines: [] }],
});
assert.equal(alreadyPosted.alreadyPostedCount, 1);
assert.equal(alreadyPosted.readyCount, 0);

const noCutover = buildAccountingRepairPreview({
  context, invoices: [invoice], salesReturns: [], accountingAccounts: accounts,
  accountingPeriods: periods, accountingJournalEntries: [], openingBalances: [],
});
assert.equal(noCutover.items.length, 0);


const reversedOriginal = {
  ...preview.items[0].proposedEntry!,
  id: 'journal-original-to-reverse',
};
const reversalEntry = {
  ...preview.items[0].proposedEntry!,
  id: 'journal-reversal',
  source: { type: 'journal.reversal', id: reversedOriginal.id },
  reversalOf: reversedOriginal.id,
};
const reversedPreview = buildAccountingRepairPreview({
  context, invoices: [invoice], salesReturns: [], accountingAccounts: accounts,
  accountingPeriods: periods, accountingJournalEntries: [reversedOriginal, reversalEntry],
  openingBalances: [{ status: 'approved', cutoverDate: '2026-11-24', partners: [], lines: [] }],
});
assert.equal(reversedPreview.blockedCount, 1);
assert.equal(reversedPreview.alreadyPostedCount, 0);
assert.equal(reversedPreview.items[0].reason, 'SOURCE_JOURNAL_REVERSED_REQUIRES_MANAGER_REPOST');

const returnedInvoice = {
  ...invoice,
  id: 'invoice-return-1', invoiceNumber: 'INV-RETURN-001', status: 'مرتجع جزئي',
  subtotal: 4400, grandTotal: 4400, returnedAmount: 800,
  payments: [{ method: 'كاش (نقدي)', amount: 3600 }, { method: 'فيزا / بطاقة بنكية', amount: 800 }],
  items: [
    { lineId: 'invoice-return-1:0', partId: 'part-a', partName: 'Part A', partNumber: 'A-1', quantity: 1, unitPrice: 3600, costPrice: 2600 },
    { lineId: 'invoice-return-1:1', partId: 'part-b', partName: 'Part B', partNumber: 'B-1', quantity: 1, unitPrice: 800, costPrice: 437.14, returnedQuantity: 1 },
  ],
} as unknown as Invoice;
const salesReturn = {
  id: 'return-preview-1', returnNumber: 'RET-RETURN-001', invoiceId: returnedInvoice.id,
  date: '2026-11-29', totalRefundAmount: 800, refundMethod: 'نقدي (خصم من الخزنة)',
  treasuryDeducted: true, items: [{ lineId: 'invoice-return-1:1', partId: 'part-b',
    partName: 'Part B', partNumber: 'B-1', quantity: 1, unitPrice: 800 }],
} as any;
const returnPreview = buildAccountingRepairPreview({
  context, invoices: [returnedInvoice], salesReturns: [salesReturn],
  accountingAccounts: accounts, accountingPeriods: periods,
  accountingJournalEntries: [], openingBalances: [{ status: 'approved', cutoverDate: '2026-11-24', partners: [], lines: [] }],
});
assert.equal(returnPreview.readyCount, 2);
assert.equal(returnPreview.blockedCount, 0);
assert.equal(returnPreview.items.find(item => item.sourceType === 'sales.return')?.status, 'ready');
assert.equal(returnPreview.proposedDebit, returnPreview.proposedCredit);


const cutoverDayInvoice = { ...invoice, id: 'invoice-cutover-day', date: '2026-11-24' } as unknown as Invoice;
const cutoverDayPreview = buildAccountingRepairPreview({
  context, invoices: [cutoverDayInvoice], salesReturns: [], accountingAccounts: accounts,
  accountingPeriods: periods, accountingJournalEntries: [],
  openingBalances: [{ status: 'approved', cutoverDate: '2026-11-24', partners: [], lines: [] }],
});
assert.equal(cutoverDayPreview.items.length, 0, 'documents on the opening-balance cutover date require separate reconciliation');


const reversedParentReturn = {
  id: 'return-with-reversed-parent', returnNumber: 'RET-REVERSED-PARENT',
  invoiceId: invoice.id, date: '2026-11-26', totalRefundAmount: 10,
  refundMethod: 'كاش (نقدي)', items: [{ lineId: 'invoice-preview-1:0', quantity: 0.1, unitPrice: 100 }],
} as any;
const reversedParentPreview = buildAccountingRepairPreview({
  context, invoices: [invoice], salesReturns: [reversedParentReturn],
  accountingAccounts: accounts, accountingPeriods: periods,
  accountingJournalEntries: [reversedOriginal, reversalEntry, {
    ...preview.items[0].proposedEntry!, id: 'existing-return-journal',
    source: { type: 'sales.return', id: reversedParentReturn.id },
  }],
  openingBalances: [{ status: 'approved', cutoverDate: '2026-11-24', partners: [], lines: [] }],
});
assert.equal(reversedParentPreview.items.find(item => item.sourceType === 'sales.return')?.status, 'blocked');
assert.equal(reversedParentPreview.items.find(item => item.sourceType === 'sales.return')?.reason,
  'ORIGINAL_SALES_INVOICE_JOURNAL_REVERSED_REQUIRES_MANAGER_REVIEW');


const unreconciledOpening = {
  status: 'approved' as const, cutoverDate: '2026-11-24',
  partners: [{ partnerId: 'p1', partnerName: 'Partner', ownershipPercentage: 100, originalContribution: 500 }],
  lines: [{ id: 'asset', category: 'inventory' as const, label: 'Stock', amount: 100 }],
};
const blockedByOpening = buildAccountingRepairPreview({
  context, invoices: [invoice], salesReturns: [], accountingAccounts: accounts,
  accountingPeriods: periods, accountingJournalEntries: [],
  openingBalances: [unreconciledOpening],
});
assert.equal(blockedByOpening.readyCount, 0);
assert.equal(blockedByOpening.blockedCount, 1);
assert.equal(blockedByOpening.items[0].reason, 'OPENING_BALANCE_UNRECONCILED_REQUIRES_MANAGER_REVIEW');

console.log('Accounting repair preview tests passed.');
