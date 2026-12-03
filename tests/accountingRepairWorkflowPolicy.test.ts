import assert from 'node:assert/strict';
import {
  canApproveAccountingRepair, canCreateAccountingRepair, canPostAccountingRepair,
  isRepairFingerprintCurrent, isRepairManagerRole,
} from '../src/utils/accountingRepairPolicy';

assert.equal(isRepairManagerRole('مدير عام'), true);
assert.equal(isRepairManagerRole('ADMIN'), true);
assert.equal(isRepairManagerRole('محاسب مالي'), false);
assert.equal(canCreateAccountingRepair({ id: 'cashier', role: 'كاشير' }), false);
assert.equal(canCreateAccountingRepair({ id: 'accountant', role: 'محاسب مالي', permissions: { canPostAccountingJournal: true } }), true);

const pending = { status: 'pending_approval', createdById: 'creator' };
assert.equal(canApproveAccountingRepair(pending, { id: 'creator', role: 'مدير عام' }), false, 'creator cannot approve own repair');
assert.equal(canApproveAccountingRepair(pending, { id: 'other', role: 'محاسب مالي' }), false, 'non-manager cannot approve');
assert.equal(canApproveAccountingRepair(pending, { id: 'manager-2', role: 'مدير عام' }), true, 'different manager can approve');

assert.equal(canPostAccountingRepair({ status: 'pending_approval', createdById: 'creator', approvedById: 'manager-2' }, { id: 'manager-2', role: 'مدير عام' }), false, 'pending request cannot post');
assert.equal(canPostAccountingRepair({ status: 'approved', createdById: 'creator', approvedById: 'creator' }, { id: 'manager-2', role: 'مدير عام' }), false, 'self-approved request cannot post');
assert.equal(canPostAccountingRepair({ status: 'approved', createdById: 'creator', approvedById: 'manager-2' }, { id: 'manager-3', role: 'مدير عام' }), true);

assert.equal(isRepairFingerprintCurrent('abc', 'abc'), true);
assert.equal(isRepairFingerprintCurrent('abc', 'changed'), false);
assert.equal(isRepairFingerprintCurrent('', ''), false);
console.log('Accounting repair workflow policy tests passed.');
