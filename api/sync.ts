// نقطة المزامنة: GET يرجّع كل بيانات المحل، POST يكتب مورد واحد بشرط الإصدار.
// الاعتماد: مفتاح الترخيص (x-license-key). سجل التراخيص محفوظ كمورد داخل tenant "_registry".
// التحقق من المدخلات وحد المعدل وأكواد الأخطاء في _security.ts.
import { getAll, getOne, getVersions, putIfVersion, getAuthenticatedEmployee } from './_db.js';
import { createHash } from 'node:crypto';
import { ApiError, clientIp, findLicense, hasAccountingJournalPostPermission, isBackupLicenseActive, rateLimit, sendError, validateSyncBody } from './_security.js';

export default async function handler(req: any, res: any) {
  let phase = 'start';
  let resource = '';
  try {
    const workflow = String(req.query?.workflow || '');
    if (workflow === 'accounting-journals') {
      phase = 'accounting_journals_module_loading';
      const module = await import('../src/server/accountingJournals.js');
      return module.default(req, res);
    }
    if (workflow === 'accounting-repairs') {
      phase = 'accounting_repairs_module_loading';
      const module = await import('../src/server/accountingRepairWorkflow.js');
      return module.default(req, res);
    }
    const key = String(req.headers['x-license-key'] || '').trim();
    if (!key) throw new ApiError('LICENSE_REQUIRED');
    const ip = clientIp(req);
    rateLimit(`sync:${ip}`, 300, 60_000);
    phase = 'license_lookup';
    const lic = await findLicense(key);
    if (!lic) { rateLimit(`bad-key:${ip}`, 10, 10 * 60_000); throw new ApiError('LICENSE_INVALID'); }
    if (lic.status === 'معلق مؤقتاً') throw new ApiError('LICENSE_SUSPENDED');
    if (!isBackupLicenseActive(lic)) throw new ApiError('LICENSE_INACTIVE');
    const tenant = String(lic.tenantId);

    if (req.method === 'GET') {
      phase = 'download';
      phase = 'authenticate_employee';
      const bearer = String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/i)?.[1] || '';
      if (!bearer) return res.status(401).json({ code: 'EMPLOYEE_SESSION_REQUIRED', error: 'سجّل دخول الموظف قبل تنزيل بيانات المحل.' });
      const tokenHash = createHash('sha256').update(bearer).digest('hex');
      const employee = await getAuthenticatedEmployee(tenant, tokenHash);
      if (!employee) return res.status(401).json({ code: 'EMPLOYEE_SESSION_INVALID', error: 'جلسة الموظف غير صالحة أو انتهت.' });
      if (String(req.query?.versions || '') === '1') {
        phase = 'version_manifest';
        const versions = await getVersions(tenant);
        delete versions.accountingJournalDrafts;
        delete versions.accountingRepairRequests;
        delete versions.accountingRepairAudit;
        return res.status(200).json({ tenant: lic, versions });
      }
      const requested = String(req.query?.resources || '').split(',').map((x: string) => x.trim()).filter(Boolean);
      let docs: Record<string, any>;
      if (requested.length) {
        const allowedResources = new Set([
          'parts','invoices','salesDrafts','customers','suppliers','supplierPayments','supplierPaymentSchedules','treasury','employees','settings',
          'salesReturns','purchaseInvoices','purchaseReturns','purchaseRequisitions','expenses','partners','partnerWithdrawals','partnerCurrentAccountTransactions',
          'partnerExitSettlements','partnerSettlementPayments','carModels','reservations','inventoryErrors','stocktakeSessions','auditLog','stockMovements',
          'shifts','warehouses','stockLevels','stockTransfers','loyaltyLedger','cheques','stockBatches','serialUnits','bankAccounts','cardSettlements',
          'bankLedgerEntries','openingBalances','accountingAccounts','accountingPeriods','accountingJournalEntries'
        ]);
        if (requested.length > 40 || requested.some((name: string) => !allowedResources.has(name))) {
          return res.status(400).json({ code: 'SYNC_RESOURCE_LIST_INVALID', error: 'قائمة موارد المزامنة غير صالحة.' });
        }
        phase = 'download_changed_resources';
        const rows = await Promise.all(requested.map(async (name: string) => [name, await getOne(tenant, name)] as const));
        docs = Object.fromEntries(rows.filter((entry) => entry[1] !== null).map(([name, row]) => [name, row]));
      } else {
        phase = 'download_initial_snapshot';
        docs = await getAll(tenant);
      }
      // Drafts are private workflow records; they are fetched only through the approval endpoint.
      delete docs.accountingJournalDrafts;
      delete docs.accountingRepairRequests;
      delete docs.accountingRepairAudit;
      return res.status(200).json({ tenant: lic, docs });
    }
    if (req.method === 'POST') {
      phase = 'validate_body';
      const body = validateSyncBody(req.body);
      resource = body.resource;
      const { data, baseVersion } = body;
      if (['accountingRepairRequests', 'accountingRepairAudit'].includes(resource)) {
        return res.status(403).json({ code: 'ACCOUNTING_REPAIR_SERVER_ONLY', error: 'سجلات طلبات التصحيح ومراجعتها تُدار من مسار الخادم المحمي فقط.' });
      }
      phase = 'authenticate_employee';
      const bearer = String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/i)?.[1] || '';
      if (!bearer) return res.status(401).json({ code: 'EMPLOYEE_SESSION_REQUIRED', error: 'يلزم تسجيل دخول موظف موثق قبل مزامنة التعديلات.' });
      const tokenHash = createHash('sha256').update(bearer).digest('hex');
      const employee = await getAuthenticatedEmployee(tenant, tokenHash);
      if (!employee) return res.status(401).json({ code: 'EMPLOYEE_SESSION_INVALID', error: 'جلسة الموظف غير صالحة أو انتهت.' });
      const role = String(employee.role || '').trim();
      const permissionList = Array.isArray(employee.permissions) ? employee.permissions.map((value: any) => String(value)) : [];
      const p = employee.permissions && typeof employee.permissions === 'object' && !Array.isArray(employee.permissions) ? employee.permissions : {};
      const normalizedRole = role.toUpperCase();
      const owner = ['مدير عام', 'المدير العام', 'ADMIN', 'OWNER', 'SUPER_ADMIN'].includes(normalizedRole)
        || String(employee.username || '').trim().toLowerCase() === 'admin'
        || permissionList.includes('*') || p['*'] === true;
      const hasPermission = (key: string) => owner || permissionList.includes('*') || permissionList.includes(key) || p[key] === true || p['*'] === true;
      const allowed = (keys: string[]) => owner || (role === 'محاسب مالي' && keys.includes('canManagePartners')) || keys.some(hasPermission);
      const policy: Record<string, string[]> = {
        employees: ['canManageSettings'], settings: ['canManageSettings'], accountingAccounts: ['canManageSettings','canManageTreasury'], accountingPeriods: ['canManageSettings','canManageTreasury'], accountingJournalEntries: ['canManageSettings','canManageTreasury'], openingBalances: ['canManageSettings','canManageTreasury'], partners: ['canManagePartners'], partnerWithdrawals: ['canManagePartners'], partnerCurrentAccountTransactions: ['canManagePartners','canManageTreasury'], partnerExitSettlements: ['canManagePartners'], partnerSettlementPayments: ['canManagePartners'],
        parts: ['canManageInventory','canManagePurchases','canReceivePurchases','canSellPos'], stockLevels: ['canManageInventory','canManagePurchases','canReceivePurchases','canSellPos'],
        stockBatches: ['canManageInventory','canManagePurchases','canReceivePurchases','canSellPos'], serialUnits: ['canManageInventory','canManagePurchases','canReceivePurchases','canSellPos'],
        inventoryErrors: ['canManageInventory'], stocktakeSessions: ['canManageInventory'], stockTransfers: ['canManageInventory'], warehouses: ['canManageInventory'],
        invoices: ['canSellPos'], salesDrafts: ['canSellPos'], salesReturns: ['canSellPos'], loyaltyLedger: ['canSellPos'], customers: ['canSellPos','canManageTreasury'],
        suppliers: ['canManagePurchases','canReceivePurchases','canManageTreasury'], supplierPayments: ['canManagePurchases','canManageTreasury'], supplierPaymentSchedules: ['canManagePurchases','canManageTreasury'],
        purchaseInvoices: ['canManagePurchases','canReceivePurchases'], purchaseReturns: ['canManagePurchases'], purchaseRequisitions: ['canManagePurchases'],
        expenses: ['canManageExpenses','canManageTreasury'], treasury: ['canManageTreasury','canSellPos','canManagePurchases','canManagePartners'],
        bankAccounts: ['canManageTreasury'], cardSettlements: ['canManageTreasury'], bankLedgerEntries: ['canManageTreasury','canManagePartners'],
        shifts: ['canSellPos','canManageTreasury'], stockMovements: ['canManageInventory','canManagePurchases','canReceivePurchases','canSellPos'],
        auditLog: ['canSellPos','canManageInventory','canManagePurchases','canManageTreasury','canManageSettings','canManagePartners'],
        carModels: ['canManageInventory'], reservations: ['canSellPos'], cheques: ['canManageTreasury'],
      };
      const keys = policy[resource] || ['canManageSettings'];
      const resourceAllowed = resource === 'accountingJournalEntries'
        ? hasAccountingJournalPostPermission(employee)
        : allowed(keys);
      if (!resourceAllowed) return res.status(403).json({ code: 'EMPLOYEE_PERMISSION_DENIED', error: 'لا تملك صلاحية مزامنة هذا النوع من البيانات.' });
      if (resource === 'accountingJournalDrafts') {
        return res.status(403).json({ code: 'ACCOUNTING_DRAFT_SERVER_ONLY', error: 'إدارة مسودات القيود تتم عبر مسار الاعتماد الخادمي فقط.' });
      }
      if (resource === 'accountingJournalEntries') {
        return res.status(403).json({ code: 'ACCOUNTING_JOURNAL_SERVER_ONLY', error: 'تعديل دفتر القيود يتم عبر مسار الترحيل الخادمي المحمي فقط.' });
      }
      if (resource === 'partnerCurrentAccountTransactions') {
        return res.status(409).json({ code: 'PARTNER_CURRENT_ACCOUNT_SYNC_BATCH_REQUIRED', error: 'يجب مزامنة حركة جاري الشركاء مع الخزينة ودفتر البنك في معاملة واحدة.' });
      }
      phase = 'database_write';
      const v = await putIfVersion(tenant, resource, data, baseVersion);
      if (v === -1) {
        return res.status(409).json({
          conflict: true,
          code: 'DUPLICATE_INVOICE_NUMBER',
          error: 'رقم الفاتورة مستخدم بالفعل على جهاز آخر. احتفظ بالفاتورة محلياً وغيّر رقمها إلى رقم فريد قبل إعادة المزامنة.',
        });
      }
      if (v === null) {
        return res.status(409).json({ conflict: true, code: 'VERSION_CONFLICT', current: await getOne(tenant, resource) });
      }
      return res.status(200).json({ version: v });
    }
    throw new ApiError('METHOD_NOT_ALLOWED');
  } catch (e) {
    console.error('[MALVIA_SYNC_FAILURE]', { phase, resource: resource || undefined, method: req.method, error: e });
    return sendError(res, e);
  }
}
