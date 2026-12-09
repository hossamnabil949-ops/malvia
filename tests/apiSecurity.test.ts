// اختبار مباشر لدوال الأمان النقية في طبقة API. لا يتم استدعاء قاعدة البيانات أثناء هذه الاختبارات.
import assert from 'node:assert/strict';
import { makeJournalId, makeSourceKey } from '../src/utils/accountingCore.ts';
import { validateSyncBody, rateLimit, safeEqual, isBackupImportEnabled, isBackupLicenseActive, validateBackupJournalDocs, hasAccountingJournalPostPermission, ApiError, sendError } from '../api/_security.ts';
const code = (fn: () => unknown) => { try { fn(); } catch (e) { return (e as ApiError).code; } return 'OK'; };
assert.equal(code(() => validateSyncBody({ resource: 'parts', data: [{ id: 'a' }], baseVersion: 0 })), 'OK');
assert.equal(code(() => validateSyncBody({ resource: 'auditLog', data: [{ id: 'a' }], baseVersion: 0 })), 'OK');
assert.equal(code(() => validateSyncBody({ resource: 'shifts', data: [{ id: 'SHIFT-1' }], baseVersion: 0 })), 'OK');
assert.equal(code(() => validateSyncBody({ resource: 'parts', data: [{ name: 'بدون id' }], baseVersion: 0 })), 'OK');
assert.equal(code(() => validateSyncBody({ resource: '_registry', data: [], baseVersion: 0 })), 'RESOURCE_NOT_ALLOWED');
assert.equal(code(() => validateSyncBody({ resource: 'parts', data: 'x', baseVersion: 0 })), 'INVALID_BODY');
assert.equal(code(() => validateSyncBody({ resource: 'parts', data: [{ id: 'a' }, { id: 'a' }], baseVersion: 0 })), 'INVALID_BODY');
assert.equal(code(() => validateSyncBody({ resource: 'parts', data: [1], baseVersion: 0 })), 'INVALID_BODY');
assert.equal(code(() => validateSyncBody({ resource: 'settings', data: [], baseVersion: 1 })), 'INVALID_BODY');
assert.equal(code(() => validateSyncBody({ resource: 'invoices', data: [{ id: 1, blob: 'x'.repeat(3_100_000) }], baseVersion: 1 })), 'PAYLOAD_TOO_LARGE');
for (let i = 0; i < 3; i++) rateLimit('k', 3, 1000, 0);
assert.equal(code(() => rateLimit('k', 3, 1000, 10)), 'RATE_LIMITED');
assert.ok(safeEqual('abc', 'abc') && !safeEqual('abc', 'abd'));
assert.equal(isBackupImportEnabled('tenant-a', [{ tenantId: 'tenant-a', enabled: true }]), true);
assert.equal(isBackupImportEnabled('tenant-a', [{ tenantId: 'tenant-b', enabled: true }]), false, 'backup grants cannot cross tenants');
assert.equal(isBackupImportEnabled('tenant-a', [{ tenantId: 'tenant-a', enabled: false }]), false);
assert.equal(isBackupLicenseActive({ status: 'نشط', expiryDate: '2026-12-03' }, '2026-12-03'), true);
assert.equal(isBackupLicenseActive({ status: 'نشط', expiryDate: '2026-12-02' }, '2026-12-03'), false);
assert.equal(isBackupLicenseActive({ status: 'معلق مؤقتاً' }, '2026-12-03'), false);
assert.equal(isBackupLicenseActive({ status: 'ملغي' }, '2026-12-03'), false);
const journalContext = { tenantId: 'tenant-a', branchId: 'MAIN', currency: 'EGP' };
const journalSource = { type: 'test', id: 'source-1' };
const journalPostingId = 'post-1';
const journalSourceKey = makeSourceKey(journalContext, journalSource, journalPostingId);
const validJournal = {
  ...journalContext, id: makeJournalId(journalSourceKey), postingId: journalPostingId,
  sourceKey: journalSourceKey, source: journalSource, date: '2026-12-01', periodId: 'period-1',
  memo: 'test', status: 'posted', createdAt: '2026-12-01T10:00:00.000Z', createdBy: 'QA',
  lines: [{ accountId: 'account-a', debit: 100, credit: 0 }, { accountId: 'account-b', debit: 0, credit: 100 }],
};
const validJournalDocs = {
  accountingJournalEntries: { data: [validJournal] },
  accountingAccounts: { data: [
    { ...journalContext, id: 'account-a', active: true },
    { ...journalContext, id: 'account-b', active: true },
  ] },
  accountingPeriods: { data: [{ ...journalContext, id: 'period-1', startDate: '2026-01-01', endDate: '2026-12-31', status: 'closed' }] },
};
assert.equal(validateBackupJournalDocs('tenant-a', validJournalDocs), null);
assert.equal(validateBackupJournalDocs('tenant-b', validJournalDocs), 'BACKUP_JOURNAL_INVALID');
assert.equal(validateBackupJournalDocs('tenant-a', { ...validJournalDocs, accountingJournalEntries: { data: [{ ...validJournal, lines: [{ accountId: 'account-a', debit: 100, credit: 0 }, { accountId: 'account-b', debit: 0, credit: 90 }] }] } }), 'BACKUP_JOURNAL_UNBALANCED');
assert.equal(validateBackupJournalDocs('tenant-a', { ...validJournalDocs, accountingJournalEntries: { data: [validJournal, validJournal] } }), 'BACKUP_JOURNAL_DUPLICATE');
assert.equal(hasAccountingJournalPostPermission({ role: 'مدير عام', permissions: {} }), true);
assert.equal(hasAccountingJournalPostPermission({ role: 'المدير العام', permissions: {} }), true, 'Arabic general-manager label must be recognized as owner');
assert.equal(hasAccountingJournalPostPermission({ role: 'كاشير مبيعات', username: 'admin', permissions: {} }), false, 'username alone must never grant journal posting');
assert.equal(hasAccountingJournalPostPermission({ role: 'ADMIN', username: 'cashier', permissions: {} }), true, 'explicit administrator role remains authorized');
assert.equal(hasAccountingJournalPostPermission({ role: 'محاسب مالي', permissions: { canPostAccountingJournal: true } }), true);
assert.equal(hasAccountingJournalPostPermission({ role: 'محاسب مالي', permissions: ['canPostAccountingJournal'] }), true);
assert.equal(hasAccountingJournalPostPermission({ role: 'محاسب مالي', permissions: { canPostAccountingJournal: false, canManageTreasury: true } }), false);
assert.equal(hasAccountingJournalPostPermission({ role: 'كاشير مبيعات', permissions: { canManageTreasury: true } }), false);
assert.equal(hasAccountingJournalPostPermission({ role: 'محاسب مالي', permissions: { canManageTreasury: true } }), false, 'treasury access must not imply journal posting');
// الاستجابة: نص عربي + كود، وبدون تسريب رسالة الخطأ الداخلية
let out: any; const res: any = { status: (c: number) => ({ json: (b: any) => { out = { c, b }; } }) };
const originalConsoleError = console.error;
let serverLogCaptured = false;
console.error = () => { serverLogCaptured = true; };
try { sendError(res, new Error('secret db password leaked')); }
finally { console.error = originalConsoleError; }
assert.equal(serverLogCaptured, true);
assert.equal(out.c, 500); assert.equal(out.b.code, 'INTERNAL'); assert.ok(!JSON.stringify(out.b).includes('secret'));
sendError(res, new ApiError('RATE_LIMITED')); assert.equal(out.c, 429);
sendError(res, new ApiError('LICENSE_INACTIVE')); assert.equal(out.c, 403); assert.equal(out.b.code, 'LICENSE_INACTIVE');
console.log('api: كل الاختبارات نجحت');
