// النسخ الاحتياطي واسترجاع بيانات المحلات.
//  - النسخة اليومية التلقائية: ملف api/cron-backup.ts (Vercel Cron)
//  - العميل (ترخيصه):    GET  /api/backup?action=export     (x-license-key)  ملف نسخة لبياناته الحالية
//  - صاحب المنظومة:      جلسة مالك خادمية HttpOnly  GET ?tenant=ID قائمة النسخ | GET ?id=N تفاصيل النسخة (تنزيل)
//                        POST {action:'create', tenant} نسخة الآن | POST {action:'restore', tenant, id} استرجاع
import { createHash } from 'node:crypto';
import { backupAllChanged, createBackup, getAll, getBackup, getOne, getAuthenticatedEmployee, importBackupDocs, listBackups, putIfVersion, restoreBackup } from './_db.js';
import { ApiError, clientIp, findLicense, isBackupImportEnabled, isBackupLicenseActive, rateLimit, sendError, validateBackupJournalDocs } from './_security.js';
import { requireOwnerSession } from './_ownerAuth.js';

const IMPORT_RESOURCES = new Set([
  'parts','invoices','salesDrafts','customers','suppliers','supplierPayments','supplierPaymentSchedules','treasury','employees','settings',
  'salesReturns','purchaseInvoices','purchaseReturns','purchaseRequisitions','expenses','partners','partnerWithdrawals','partnerCurrentAccountTransactions',
  'partnerExitSettlements','partnerSettlementPayments','carModels','reservations','inventoryErrors','stocktakeSessions','auditLog','stockMovements',
  'shifts','warehouses','stockLevels','stockTransfers','loyaltyLedger','cheques','stockBatches','serialUnits','bankAccounts','cardSettlements',
  'bankLedgerEntries','openingBalances','accountingAccounts','accountingPeriods','accountingJournalEntries'
]);
const MAX_IMPORT_BYTES = 3_000_000;

async function setImportGrant(tenantId: string, enabled: boolean) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const row = await getOne('_registry', 'backup_import_permissions');
    const current = Array.isArray(row?.data) ? row!.data as any[] : [];
    const next = [...current.filter(item => String(item?.tenantId) !== tenantId), {
      tenantId, enabled, updatedAt: new Date().toISOString(),
    }];
    const version = await putIfVersion('_registry', 'backup_import_permissions', next, Number(row?.version || 0));
    if (version !== null) return;
  }
  throw new Error('BACKUP_IMPORT_GRANT_CONFLICT');
}

async function appendGrantAudit(tenantId: string, enabled: boolean) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const row = await getOne('_registry', 'backup_import_audit');
    const current = Array.isArray(row?.data) ? row!.data as any[] : [];
    const next = [...current, {
      at: new Date().toISOString(),
      action: 'BACKUP_IMPORT_PERMISSION_CHANGE_AUTHORIZED',
      tenantId, actor: 'MALVIA_OWNER', requestedEnabled: enabled,
    }].slice(-2000);
    const version = await putIfVersion('_registry', 'backup_import_audit', next, Number(row?.version || 0));
    if (version !== null) return;
  }
  throw new Error('BACKUP_IMPORT_GRANT_AUDIT_CONFLICT');
}

async function appendImportAudit(tenantId: string, employee: any, resources: number, preImportId: number | null) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const row = await getOne('_registry', 'backup_import_audit');
    const current = Array.isArray(row?.data) ? row!.data as any[] : [];
    const next = [...current, {
      at: new Date().toISOString(), action: 'BACKUP_FILE_IMPORT_AUTHORIZED', tenantId,
      employeeId: String(employee?.id || '').slice(0, 120),
      employeeName: String(employee?.name || '').slice(0, 120),
      role: String(employee?.role || '').slice(0, 80), resources, preImportId,
    }].slice(-2000);
    const version = await putIfVersion('_registry', 'backup_import_audit', next, Number(row?.version || 0));
    if (version !== null) return;
  }
  throw new Error('BACKUP_IMPORT_AUDIT_CONFLICT');
}

async function importForShop(req: any, res: any) {
  const origin = String(req.headers?.origin || ''), host = String(req.headers?.host || '');
  if (!origin || !host || new URL(origin).host.toLowerCase() !== host.toLowerCase()) {
    return res.status(403).json({ code: 'BACKUP_IMPORT_ORIGIN_DENIED', error: 'الطلب غير مسموح من هذا المصدر.' });
  }
  rateLimit('backup-import:' + clientIp(req), 3, 10 * 60_000);
  const key = String(req.headers['x-license-key'] || '').trim();
  if (!key) return res.status(401).json({ code: 'LICENSE_REQUIRED', error: 'مفتاح الترخيص مطلوب.' });
  const license = await findLicense(key);
  if (!license) return res.status(403).json({ code: 'LICENSE_INVALID', error: 'مفتاح الترخيص غير صالح.' });
  if (!isBackupLicenseActive(license)) {
    return res.status(403).json({ code: 'LICENSE_INACTIVE', error: 'ترخيص المحل غير نشط.' });
  }
  const tenant = String(license.tenantId || '');
  const bearer = String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/i)?.[1] || '';
  if (!bearer) return res.status(401).json({ code: 'EMPLOYEE_SESSION_REQUIRED', error: 'يلزم تسجيل دخول مدير المحل.' });
  const employee = await getAuthenticatedEmployee(tenant, createHash('sha256').update(bearer).digest('hex'));
  if (!employee) return res.status(401).json({ code: 'EMPLOYEE_SESSION_INVALID', error: 'جلسة الموظف غير صالحة.' });
  const role = String(employee.role || '').trim().toUpperCase();
  const isShopManager = ['مدير عام', 'ADMIN', 'OWNER', 'SUPER_ADMIN'].includes(role)
    || String(employee.username || '').trim().toLowerCase() === 'admin';
  if (!isShopManager) return res.status(403).json({ code: 'BACKUP_IMPORT_MANAGER_REQUIRED', error: 'استيراد النسخة متاح لمدير المحل فقط.' });

  const grantRow = await getOne('_registry', 'backup_import_permissions');
  const grants = Array.isArray(grantRow?.data) ? grantRow!.data as any[] : [];
  if (!isBackupImportEnabled(tenant, grants)) {
    return res.status(403).json({ code: 'BACKUP_IMPORT_NOT_GRANTED', error: 'لم يمنح مالك MALVIA هذا المحل صلاحية استيراد النسخ الاحتياطية.' });
  }

  const backup = req.body?.backup;
  if (!backup || backup.app !== 'MALVIA' || backup.format !== 1 || !backup.docs || typeof backup.docs !== 'object' || Array.isArray(backup.docs)) {
    return res.status(400).json({ code: 'BACKUP_IMPORT_INVALID', error: 'ملف النسخة الاحتياطية غير صالح.' });
  }
  const sourceTenant = String(backup.tenantId || backup.tenant || '');
  if (!sourceTenant || sourceTenant !== tenant) {
    return res.status(403).json({ code: 'BACKUP_IMPORT_TENANT_MISMATCH', error: 'النسخة لا تخص المحل المفتوح. تم منع الاستيراد.' });
  }
  if (Buffer.byteLength(JSON.stringify(backup.docs)) > MAX_IMPORT_BYTES) {
    return res.status(413).json({ code: 'BACKUP_IMPORT_TOO_LARGE', error: 'حجم النسخة يتجاوز الحد الآمن الحالي (3 ميجابايت).' });
  }
  const entries = Object.entries(backup.docs) as Array<[string, any]>;
  if (!entries.length || entries.some(([resource, entry]) =>
    !IMPORT_RESOURCES.has(resource) || !entry || typeof entry !== 'object'
    || !Object.prototype.hasOwnProperty.call(entry, 'data')
    || (resource === 'settings' ? (!entry.data || typeof entry.data !== 'object' || Array.isArray(entry.data)) : !Array.isArray(entry.data))
  )) {
    return res.status(400).json({ code: 'BACKUP_IMPORT_SCHEMA_INVALID', error: 'محتوى النسخة لا يطابق بنية بيانات MALVIA.' });
  }
  const journalValidationError = validateBackupJournalDocs(tenant, backup.docs);
  if (journalValidationError) return res.status(400).json({ code: journalValidationError, error: 'تم رفض النسخة لأن بيانات دفتر الأستاذ لا تجتاز فحص التوازن أو الربط أو العزل.' });
  // Audit authorization must be durable before any tenant data is replaced.
  // importBackupDocs creates the pre-import snapshot and commits the replacement atomically.
  await appendImportAudit(tenant, employee, Object.keys(backup.docs).length, null);
  const result = await importBackupDocs(tenant, backup.docs);
  return res.status(200).json({ ok: true, ...result, auditRecorded: true });
}

// رسائل الاسترجاع المقصودة للمالك (أي خطأ آخر لا يُسرَّب)
const SAFE_MESSAGES = new Set(['النسخة غير موجودة', 'هذه النسخة تخص محلاً آخر']);

export default async function handler(req: any, res: any) {
  try {
    const q = req.query || {};

    // ---- 2) تنزيل نسخة من بيانات المحل الحالية (للعميل) ----
    if (req.method === 'GET' && q.action === 'export') {
      const key = String(req.headers['x-license-key'] || '').trim();
      if (!key) throw new ApiError('LICENSE_REQUIRED');
      rateLimit(`export:${clientIp(req)}`, 20, 10 * 60_000);
      const lic = await findLicense(key);
      if (!lic) throw new ApiError('LICENSE_INVALID');
      if (!isBackupLicenseActive(lic)) throw new ApiError('LICENSE_INACTIVE');
      const tenant = String(lic.tenantId || '');
      const grantRow = await getOne('_registry', 'backup_import_permissions');
      const grants = Array.isArray(grantRow?.data) ? grantRow!.data as any[] : [];
      if (!tenant || !isBackupImportEnabled(tenant, grants)) {
        return res.status(403).json({ code: 'BACKUP_EXPORT_NOT_GRANTED', error: 'مالك MALVIA لم يمنح هذا المحل صلاحية تحميل النسخ الاحتياطية.' });
      }
      const docs = await getAll(tenant);
      return res.status(200).json({
        app: 'MALVIA', format: 1, exportedAt: new Date().toISOString(),
        company: lic.companyName, tenantId: lic.tenantId, docs,
      });
    }

    if (req.method === 'POST' && (String(q.action || '') === 'import' || req.body?.action === 'import')) return await importForShop(req, res);

    // ---- 3) صاحب المنظومة فقط ----
    await requireOwnerSession(req);
    rateLimit(`admin:${clientIp(req)}`, 30, 10 * 60_000);
    if (req.method === 'POST') {
      const origin = String(req.headers?.origin || ''), host = String(req.headers?.host || '');
      if (!origin || !host || new URL(origin).host.toLowerCase() !== host.toLowerCase()) throw new ApiError('ADMIN_UNAUTHORIZED');
    }

    if (req.method === 'GET') {
      if (q.id) {
        const b = await getBackup(Number(q.id));
        if (!b) return res.status(404).json({ error: 'النسخة غير موجودة' });
        return res.status(200).json({ app: 'MALVIA', format: 1, backupId: Number(q.id), ...b });
      }
      const tenant = String(q.tenant || '');
      if (!tenant) return res.status(400).json({ error: 'tenant مطلوب' });
      const grantRow = await getOne('_registry', 'backup_import_permissions');
      const grants = Array.isArray(grantRow?.data) ? grantRow!.data as any[] : [];
      const importPermissionEnabled = isBackupImportEnabled(tenant, grants);
      return res.status(200).json({ backups: await listBackups(tenant), importPermissionEnabled });
    }

    if (req.method === 'POST') {
      const { action, tenant, id } = req.body || {};
      if (action === 'set_import_permission') {
        if (!tenant || typeof tenant !== 'string' || typeof req.body?.enabled !== 'boolean') return res.status(400).json({ error: 'بيانات الصلاحية غير مكتملة.' });
        // Do not grant or revoke access unless the authorization event is durably audited.
        await appendGrantAudit(tenant, req.body.enabled);
        await setImportGrant(tenant, req.body.enabled);
        return res.status(200).json({ ok: true, enabled: req.body.enabled, auditRecorded: true });
      }
      if (action === 'create_all') {
        return res.status(200).json({ ok: true, backedUp: await backupAllChanged() });
      }
      if (!tenant || typeof tenant !== 'string') return res.status(400).json({ error: 'tenant مطلوب' });
      if (action === 'create') {
        const newId = await createBackup(tenant, 'manual');
        if (newId === null) return res.status(404).json({ error: 'لا توجد بيانات لهذا المحل' });
        return res.status(200).json({ ok: true, id: newId });
      }
      if (action === 'restore') {
        if (!id) return res.status(400).json({ error: 'id مطلوب' });
        const r = await restoreBackup(Number(id), tenant);
        return res.status(200).json({ ok: true, ...r });
      }
      return res.status(400).json({ error: 'إجراء غير معروف' });
    }
    return res.status(405).json({ error: 'method not allowed' });
  } catch (e: any) {
    if (e?.message === 'OWNER_UNAUTHORIZED') return res.status(401).json({ code: 'OWNER_UNAUTHORIZED', error: 'يلزم تسجيل الدخول إلى لوحة المالك.' });
    const msg = String(e?.message || '');
    if (SAFE_MESSAGES.has(msg)) return res.status(400).json({ error: msg });
    return sendError(res, e);
  }
}
