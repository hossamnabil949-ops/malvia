import assert from 'node:assert/strict';
import { summarizeOpeningBalances, validateOpeningBalanceRecord } from '../src/utils/openingBalanceLogic.js';

const sample = {
  id: 'OPENING-QA', status: 'draft' as const, cutoverDate: '2026-11-24',
  originalCapital: 500000,
  partners: [
    { partnerId: 'p1', partnerName: 'Partner 1', ownershipPercentage: 60, originalContribution: 300000, currentAccountBalance: 0 },
    { partnerId: 'p2', partnerName: 'Partner 2', ownershipPercentage: 40, originalContribution: 200000, currentAccountBalance: 0 },
  ],
  lines: [
    { id: 'a1', category: 'inventory' as const, label: 'Stock', amount: 300000 },
    { id: 'a2', category: 'fixed_asset' as const, label: 'Equipment', amount: 15000 },
    { id: 'a3', category: 'prepaid' as const, label: 'Rent deposit', amount: 16000 },
    { id: 'e1', category: 'historical_expense' as const, label: 'Historical expenses', amount: 70000 },
    { id: 'l1', category: 'other_liability' as const, label: 'Payroll payable', amount: 40000 },
  ],
  createdAt: '2026-11-24T14:15:34.529Z', createdBy: 'QA',
};
const summary = summarizeOpeningBalances(sample);
assert.equal(summary.assets, 331000);
assert.equal(summary.liabilities, 40000);
assert.equal(summary.historicalExpenses, 70000);
assert.equal(summary.partnerCapital, 500000);
// 331k assets - 40k liabilities = 291k net assets.
// Historical expenses are memorandum-only: their impact is already reflected in current assets/liabilities.
// 291k net assets - 500k historical contributed capital = 209k accumulated deficit.
assert.equal(summary.reconciliationDifference, -209000);
assert.equal(summary.openingEquityAdjustment, -209000);
assert.equal(validateOpeningBalanceRecord(sample), null);

const balanced = {
  ...sample,
  lines: [...sample.lines, { id: 'a4', category: 'cash' as const, label: 'Verified cash', amount: 209000 }],
};
assert.equal(summarizeOpeningBalances(balanced).reconciliationDifference, 0);
assert.equal(validateOpeningBalanceRecord(balanced), null);


const soleOwner = summarizeOpeningBalances({ partners: [], originalCapital: 100000, lines: [
  { id: 'cash', category: 'cash', label: 'Cash', amount: 60000 },
] });
assert.equal(soleOwner.partnerCapital, 100000);
assert.equal(soleOwner.openingEquityAdjustment, -40000);

console.log('Opening balance reconciliation tests passed.');
