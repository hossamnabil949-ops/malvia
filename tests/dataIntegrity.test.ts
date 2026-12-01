import assert from 'node:assert/strict';
import { scanDataIntegrity } from '../src/utils/dataIntegrity.js';

const healthy = scanDataIntegrity({
  bankAccounts: [{ id: 'bank-1', active: true }],
  bankLedgerEntries: [{ id: 'bank-entry-1', accountKind: 'bank', bankAccountId: 'bank-1', amount: 50, direction: 'in' }],
  accountingJournalEntries: [{ id: 'journal-1', source: { type: 'sales.invoice', id: 'invoice-1' }, lines: [{ debit: 50, credit: 0 }, { debit: 0, credit: 50 }] }],
  invoices: [{ id: 'invoice-1', grandTotal: 50, payments: [{ amount: 50 }] }],
  stockMovements: [{ id: 'stock-1', partId: 'part-1', qtyDelta: -1 }],
});
assert.equal(healthy[0].code, 'SCAN_NO_EXCEPTIONS');

const issues = scanDataIntegrity({
  bankAccounts: [],
  bankLedgerEntries: [{ id: 'bank-entry-1', accountKind: 'bank', bankAccountId: 'missing', amount: -50, direction: 'sideways' }],
  accountingJournalEntries: [{ id: 'journal-1', lines: [{ debit: 100, credit: 0 }, { debit: 0, credit: 80 }] }],
  invoices: [{ id: 'invoice-1', grandTotal: 50, payments: [{ amount: 70 }] }],
  purchaseInvoices: [{ id: 'purchase-1', grandTotal: 100 }],
});
assert.ok(issues.some(item => item.code === 'BANK_ENTRY_VALUE_INVALID'));
assert.ok(issues.some(item => item.code === 'BANK_ACCOUNT_REFERENCE_MISSING'));
assert.ok(issues.some(item => item.code === 'JOURNAL_UNBALANCED'));
assert.ok(issues.some(item => item.code === 'INVOICE_OVERCOLLECTED'));
assert.ok(issues.some(item => item.code === 'SOURCE_DOCUMENT_JOURNAL_MISSING' && item.resource === 'invoices'));
assert.ok(issues.some(item => item.code === 'SOURCE_DOCUMENT_JOURNAL_MISSING' && item.resource === 'purchaseInvoices'));
assert.ok(issues.every(item => item.action !== 'safe_normalization'));
console.log('Data integrity scan tests passed.');
