// اختبار مباشر لدوال الأمان النقية في طبقة API. لا يتم استدعاء قاعدة البيانات أثناء هذه الاختبارات.
import assert from 'node:assert/strict';
import { validateSyncBody, rateLimit, safeEqual, isBackupImportEnabled, hasAccountingJournalPostPermission, ApiError, sendError } from '../api/_security.ts';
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
assert.equal(hasAccountingJournalPostPermission({ role: 'مدير عام', permissions: {} }), true);
assert.equal(hasAccountingJournalPostPermission({ role: 'محاسب مالي', permissions: { canPostAccountingJournal: true } }), true);
assert.equal(hasAccountingJournalPostPermission({ role: 'محاسب مالي', permissions: ['canPostAccountingJournal'] }), true);
assert.equal(hasAccountingJournalPostPermission({ role: 'محاسب مالي', permissions: { canPostAccountingJournal: false, canManageTreasury: true } }), false);
assert.equal(hasAccountingJournalPostPermission({ role: 'كاشير مبيعات', permissions: { canManageTreasury: true } }), false);
assert.equal(hasAccountingJournalPostPermission({ role: 'محاسب مالي', permissions: { canManageTreasury: true } }), true, 'legacy accountant access remains until explicit setting is saved');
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
console.log('api: كل الاختبارات نجحت');
