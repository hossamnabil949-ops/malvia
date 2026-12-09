// تقوية طبقة الـ API: مصادقة آمنة، تحقق من المدخلات، حد للمعدل، وأخطاء بأكواد بدل رسائل نصية/تسريب.
// غير مُشغّل على Vercel/Neon هنا؛ الدوال النقية (validate / rateLimit / safeEqual) مُختبرة محلياً.
import { createHash, timingSafeEqual } from 'node:crypto';
import { getOne } from './_db.js';
import { makeJournalId, makeSourceKey, roundCurrency } from '../src/utils/accountingCore.js';

// ---------- أخطاء موحدة: الكود للآلة، والترجمة العربية في الواجهة ----------
export type ApiErrorCode =
  | 'LICENSE_REQUIRED' | 'LICENSE_INVALID' | 'LICENSE_SUSPENDED' | 'LICENSE_INACTIVE' | 'ADMIN_UNAUTHORIZED'
  | 'RESOURCE_NOT_ALLOWED' | 'INVALID_BODY' | 'PAYLOAD_TOO_LARGE' | 'RATE_LIMITED'
  | 'VERSION_CONFLICT' | 'METHOD_NOT_ALLOWED' | 'INTERNAL';

const STATUS: Record<ApiErrorCode, number> = {
  LICENSE_REQUIRED: 401, LICENSE_INVALID: 403, LICENSE_SUSPENDED: 403, LICENSE_INACTIVE: 403, ADMIN_UNAUTHORIZED: 401,
  RESOURCE_NOT_ALLOWED: 400, INVALID_BODY: 400, PAYLOAD_TOO_LARGE: 413, RATE_LIMITED: 429,
  VERSION_CONFLICT: 409, METHOD_NOT_ALLOWED: 405, INTERNAL: 500,
};

export class ApiError extends Error {
  code: ApiErrorCode;
  constructor(code: ApiErrorCode) { super(code); this.code = code; }
}

// رسائل للمستخدم (الواجهة الحالية تعرض حقل error كنص). الكود في حقل code للتعامل البرمجي.
const MESSAGES: Record<ApiErrorCode, string> = {
  LICENSE_REQUIRED: 'مفتاح الترخيص مطلوب', LICENSE_INVALID: 'مفتاح غير مسجل', LICENSE_SUSPENDED: 'الترخيص معلق', LICENSE_INACTIVE: 'ترخيص المحل غير نشط',
  ADMIN_UNAUTHORIZED: 'غير مصرح', RESOURCE_NOT_ALLOWED: 'مورد غير مسموح', INVALID_BODY: 'بيانات غير صالحة',
  PAYLOAD_TOO_LARGE: 'حجم البيانات كبير جداً', RATE_LIMITED: 'محاولات كثيرة، حاول بعد قليل',
  VERSION_CONFLICT: 'تعارض في الإصدار', METHOD_NOT_ALLOWED: 'method not allowed', INTERNAL: 'خطأ داخلي في الخادم',
};

export function sendError(res: any, e: unknown) {
  const code: ApiErrorCode = e instanceof ApiError ? e.code : 'INTERNAL';
  if (code === 'INTERNAL') console.error(e);            // التفاصيل في سجل السيرفر فقط، لا في الاستجابة
  return res.status(STATUS[code]).json({ error: MESSAGES[code], code });
}

// ---------- مقارنة أسرار بزمن ثابت ----------
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
}

/** Owner-granted backup import is scoped to one exact tenant ID. */
export function isBackupImportEnabled(tenantId: string, grants: unknown): boolean {
  return Array.isArray(grants) && grants.some((item: any) => String(item?.tenantId || '') === tenantId && item?.enabled === true);
}

/** Validate imported posted journals before they can replace a tenant ledger. */
export function validateBackupJournalDocs(tenantId: string, docs: any): string | null {
  const entries = docs?.accountingJournalEntries?.data;
  if (!Array.isArray(entries) || entries.length === 0) return null;
  const accounts = docs?.accountingAccounts?.data;
  const periods = docs?.accountingPeriods?.data;
  if (!Array.isArray(accounts) || !Array.isArray(periods)) return 'BACKUP_JOURNAL_CONTEXT_MISSING';
  const ids = new Set<string>();
  const sourceKeys = new Set<string>();
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object' || String(entry.tenantId || '') !== tenantId
      || !String(entry.branchId || '').trim() || !String(entry.currency || '').trim()
      || entry.status !== 'posted' || !entry.source || !String(entry.source.type || '').trim()
      || !String(entry.source.id || '').trim() || !String(entry.postingId || '').trim()
      || !String(entry.periodId || '').trim() || !Array.isArray(entry.lines) || entry.lines.length < 2) {
      return 'BACKUP_JOURNAL_INVALID';
    }
    const id = String(entry.id || ''), sourceKey = String(entry.sourceKey || '');
    if (!id || !sourceKey || ids.has(id) || sourceKeys.has(sourceKey)) return 'BACKUP_JOURNAL_DUPLICATE';
    ids.add(id); sourceKeys.add(sourceKey);
    const context = { tenantId, branchId: String(entry.branchId), currency: String(entry.currency).toUpperCase() };
    const expectedKey = makeSourceKey(context, entry.source, String(entry.postingId));
    if (sourceKey !== expectedKey || id !== makeJournalId(expectedKey)) return 'BACKUP_JOURNAL_IDENTITY_INVALID';
    const period = periods.find((p: any) => p?.id === entry.periodId && p?.tenantId === tenantId
      && p?.branchId === context.branchId && String(p?.currency || '').toUpperCase() === context.currency);
    if (!period || String(entry.date || '') < String(period.startDate || '') || String(entry.date || '') > String(period.endDate || '')) {
      return 'BACKUP_JOURNAL_PERIOD_INVALID';
    }
    let debit = 0, credit = 0;
    for (const line of entry.lines) {
      const account = accounts.find((a: any) => a?.id === line?.accountId && a?.tenantId === tenantId
        && a?.branchId === context.branchId && String(a?.currency || '').toUpperCase() === context.currency);
      if (!account || !Number.isFinite(line?.debit) || !Number.isFinite(line?.credit)
        || line.debit < 0 || line.credit < 0 || ((line.debit > 0) === (line.credit > 0))) {
        return 'BACKUP_JOURNAL_LINE_INVALID';
      }
      debit += roundCurrency(line.debit);
      credit += roundCurrency(line.credit);
    }
    if (roundCurrency(debit) <= 0 || roundCurrency(debit) !== roundCurrency(credit)) return 'BACKUP_JOURNAL_UNBALANCED';
  }
  return null;
}

/** Separate authority to synchronize immutable accounting journal postings. */
export function hasAccountingJournalPostPermission(employee: any): boolean {
  const role = String(employee?.role || '').trim();
  const normalizedRole = role.toUpperCase();
  const list = Array.isArray(employee?.permissions) ? employee.permissions.map((v: any) => String(v)) : [];
  const p = employee?.permissions && typeof employee.permissions === 'object' && !Array.isArray(employee.permissions) ? employee.permissions : {};
  const owner = ['مدير عام', 'المدير العام', 'ADMIN', 'OWNER', 'SUPER_ADMIN'].includes(normalizedRole)
    || String(employee?.username || '').trim().toLowerCase() === 'admin'
    || list.includes('*') || p['*'] === true;
  if (owner) return true;
  if (typeof p.canPostAccountingJournal === 'boolean') return p.canPostAccountingJournal;
  if (list.includes('canPostAccountingJournal')) return true;
  // Journal posting is a dedicated permission. Treasury access never implies ledger posting.
  return false;
}

// ---------- حد معدل بسيط (لكل مفتاح). على Vercel كل instance له ذاكرته؛ للإنتاج استخدم جدول/Redis ----------
const hits = new Map<string, { n: number; reset: number }>();
export function rateLimit(key: string, max: number, windowMs: number, now = Date.now()): void {
  const h = hits.get(key);
  if (!h || now > h.reset) { hits.set(key, { n: 1, reset: now + windowMs }); return; }
  if (++h.n > max) throw new ApiError('RATE_LIMITED');
}

// ---------- الترخيص ----------

/** Shared fail-closed license check for customer backup import/export. */
export function isBackupLicenseActive(license: any, today = new Date().toISOString().slice(0, 10)): boolean {
  if (!license || license.status === 'معلق مؤقتاً' || license.status === 'منتهي الصلاحية' || license.status === 'ملغي') return false;
  const expiry = String(license.expiryDate || '').trim();
  return !expiry || expiry >= today;
}

export async function findLicense(key: string): Promise<any | null> {
  const reg = await getOne('_registry', 'licenses');
  const list = (reg?.data as any[]) || [];
  return list.find(l => safeEqual(String(l.licenseKey).toUpperCase(), key.toUpperCase())) || null;
}

export function clientIp(req: any): string {
  return String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
}

// ---------- التحقق من جسم المزامنة ----------
const ARRAY_RESOURCES = new Set(['parts','invoices','salesDrafts','customers','suppliers','supplierPayments','supplierPaymentSchedules','treasury','employees',
  'salesReturns','purchaseInvoices','purchaseReturns','purchaseRequisitions','expenses','partners','partnerWithdrawals','partnerCurrentAccountTransactions','partnerExitSettlements','partnerSettlementPayments','openingBalances','carModels','reservations','inventoryErrors','stocktakeSessions','auditLog','stockMovements','shifts','warehouses','stockLevels','stockTransfers','loyaltyLedger','cheques','stockBatches','serialUnits','bankAccounts','cardSettlements','bankLedgerEntries','accountingAccounts','accountingPeriods','accountingJournalEntries']);
const OBJECT_RESOURCES = new Set(['settings']);
const MAX_BYTES = 3_000_000;   // أقل من حد جسم الطلب في Vercel (~4.5MB)

export interface SyncBody { resource: string; data: unknown; baseVersion: number }

export function validateSyncBody(body: any): SyncBody {
  if (!body || typeof body !== 'object') throw new ApiError('INVALID_BODY');
  const { resource, data, baseVersion } = body;
  const isArr = ARRAY_RESOURCES.has(resource), isObj = OBJECT_RESOURCES.has(resource);
  if (!isArr && !isObj) throw new ApiError('RESOURCE_NOT_ALLOWED');
  if (!Number.isInteger(baseVersion) || baseVersion < 0) throw new ApiError('INVALID_BODY');
  if (isArr) {
    if (!Array.isArray(data)) throw new ApiError('INVALID_BODY');            // كان يقبل أي شيء ويكسر باقي الأجهزة
    const ids = new Set<string>();
    const invoiceNumbers = new Set<string>();
    for (const it of data) {
      if (!it || typeof it !== 'object' || Array.isArray(it)) throw new ApiError('INVALID_BODY');
      if (it.id != null) {
        const id = String(it.id);
        if (ids.has(id)) throw new ApiError('INVALID_BODY');                  // id مكرر
        ids.add(id);
      }
      if (resource === 'invoices' && typeof it.invoiceNumber === 'string') {
        const number = it.invoiceNumber.trim().toLocaleLowerCase();
        if (number) {
          if (invoiceNumbers.has(number)) throw new ApiError('INVALID_BODY'); // رقم فاتورة مكرر داخل نفس دفعة المزامنة
          invoiceNumbers.add(number);
        }
      }
    }
  } else if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new ApiError('INVALID_BODY');
  }
  if (Buffer.byteLength(JSON.stringify(data)) > MAX_BYTES) throw new ApiError('PAYLOAD_TOO_LARGE');
  return { resource, data, baseVersion };
}

