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
  openingBalances: [{ status: 'approved', cutoverDate: '2026-11-24' }],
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
  openingBalances: [{ status: 'approved', cutoverDate: '2026-11-24' }],
});
assert.equal(alreadyPosted.alreadyPostedCount, 1);
assert.equal(alreadyPosted.readyCount, 0);

const noCutover = buildAccountingRepairPreview({
  context, invoices: [invoice], salesReturns: [], accountingAccounts: accounts,
  accountingPeriods: periods, accountingJournalEntries: [], openingBalances: [],
});
assert.equal(noCutover.items.length, 0);
console.log('Accounting repair preview tests passed.');
