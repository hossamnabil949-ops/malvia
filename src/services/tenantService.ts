import { 
  TenantLicense, 
  AutoPart, 
  Invoice, 
  SalesDraft,
  Customer, 
  Supplier, 
  SupplierPayment,
  SupplierPaymentSchedule,
  TreasuryTransaction, 
  Employee, 
  ShopSettings, 
  SalesReturn, 
  PurchaseInvoice, 
  PurchaseReturn,
  PurchaseRequisition, 
  Expense, 
  Partner, 
  PartnerCurrentAccountTransaction,
  PartnerWithdrawal,
  PartnerExitSettlement,
  PartnerSettlementPayment,
  UserSession,
  CarModel,
  PartReservation,
  InventoryDiscrepancyError,
  StocktakeSession,
  AuditEntry,
  StockMovement,
  Warehouse,
  StockLevel,
  StockTransfer,
  Shift
} from '../types/autoParts';

import { 
  INITIAL_TENANT_LICENSES, 
  INITIAL_PARTS, 
  INITIAL_INVOICES, 
  INITIAL_CUSTOMERS, 
  INITIAL_SUPPLIERS, 
  INITIAL_SUPPLIER_PAYMENTS,
  INITIAL_TREASURY_TRANSACTIONS, 
  INITIAL_EMPLOYEES, 
  INITIAL_SHOP_SETTINGS,
  INITIAL_SALES_RETURNS,
  INITIAL_PURCHASE_INVOICES,
  INITIAL_PURCHASE_RETURNS,
  INITIAL_EXPENSES,
  INITIAL_PARTNERS,
  INITIAL_CAR_MODELS,
  INITIAL_RESERVATIONS,
  INITIAL_INVENTORY_ERRORS
} from '../data/autoPartsData';

import { markDirty, SYNC_STATUS_EVENT } from './syncService';
import type { LoyaltyEntry } from '../utils/loyaltyLogic';
import type { Cheque } from '../utils/chequeLogic';
import type { BankAccount, CardSettlementBatch, BankLedgerEntry } from '../utils/bankLedger';
import type { StockBatch, SerialUnit } from '../utils/trackingLogic';
import { hashPassword, isHashed, verifyPassword } from './passwordService';
import { isOfflineAuthLeaseValid, isTemporaryAuthServiceFailure } from './offlineAuthLease';
import type { LedgerAccount, AccountingPeriod, JournalEntry } from '../utils/accountingCore';

const LICENSES_KEY = 'malvia_tenant_licenses_v1';
const ACTIVE_TENANT_KEY = 'malvia_active_tenant_id_v1';
const SESSION_KEY = 'malvia_user_session_v1';
const SAVED_LICENSE_KEY = 'malvia_device_saved_license_key_v1';
const THEME_KEY = 'malvia_app_theme_v1';
export const MASTER_OWNER_PIN_KEY = 'malvia_master_owner_pin_v1';

export type AppTheme = 'blue' | 'graphite' | 'light';

export const APP_THEMES: AppTheme[] = ['blue', 'graphite', 'light'];
const DEFAULT_THEME: AppTheme = 'blue';
const THEME_META_COLORS: Record<AppTheme, string> = {
  blue: '#0A0E17',
  graphite: '#0E0E10',
  light: '#0F172A',
};

export function loadTenantLicenses(): TenantLicense[] {
  try {
    const raw = localStorage.getItem(LICENSES_KEY);
    if (raw) {
      const parsed: TenantLicense[] = JSON.parse(raw);
      const now = new Date().toISOString().split('T')[0];
      return parsed.map(lic => {
        if (lic.expiryDate < now && lic.status === 'نشط') {
          return { ...lic, status: 'منتهي الصلاحية' };
        }
        return lic;
      });
    }
  } catch (err) {
    console.warn('Error loading licenses from storage:', err);
  }
  return INITIAL_TENANT_LICENSES;
}

export function saveTenantLicenses(licenses: TenantLicense[]): void {
  try {
    localStorage.setItem(LICENSES_KEY, JSON.stringify(licenses));
  } catch (err) {
    console.warn('Error saving licenses to storage:', err);
  }
}

export function getActiveTenantId(): string {
  try {
    const active = localStorage.getItem(ACTIVE_TENANT_KEY);
    if (active) return active;
  } catch {
    // ignore
  }
  return INITIAL_TENANT_LICENSES[0].tenantId;
}

export function setActiveTenantId(tenantId: string): void {
  try {
    localStorage.setItem(ACTIVE_TENANT_KEY, tenantId);
  } catch {
    // ignore
  }
}

function getTenantKey(tenantId: string, resource: string) {
  return `malvia_${tenantId}_${resource}`;
}

export function getAppTheme(): AppTheme {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved && (APP_THEMES as string[]).includes(saved)) {
      return saved as AppTheme;
    }
  } catch {
    // ignore
  }
  return DEFAULT_THEME;
}

/** Applies a theme to the page (class on <body> + browser bar colour) without saving it. */
export function applyAppTheme(theme: AppTheme): void {
  if (typeof document === 'undefined') return;
  const body = document.body;
  APP_THEMES.forEach(t => body.classList.remove(`theme-${t}`));
  body.classList.add(`theme-${theme}`);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEME_META_COLORS[theme]);
}

export function setAppTheme(theme: AppTheme): void {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch (err) {
    console.warn('Error saving theme:', err);
  }
  applyAppTheme(theme);
}

type TenantTransactionPayload = Record<string, unknown>;

function recoverTenantTransaction(tenantId: string): void {
  const journalKey = getTenantKey(tenantId, '__transaction_journal');
  const raw = localStorage.getItem(journalKey);
  if (!raw) return;
  const journal = JSON.parse(raw) as { version: 1; updates: TenantTransactionPayload };
  if (journal.version !== 1 || !journal.updates || typeof journal.updates !== 'object') {
    throw new Error('تعذّر استعادة معاملة محلية غير صالحة؛ أوقفنا التحميل لحماية البيانات.');
  }
  const normalizedUpdates = Object.fromEntries(Object.entries(journal.updates).map(([resource, value]) => [
    resource === 'treasuryTransactions' ? 'treasury' : resource,
    value,
  ]));
  for (const [resource, value] of Object.entries(normalizedUpdates)) {
    localStorage.setItem(getTenantKey(tenantId, resource), JSON.stringify(value));
  }
  localStorage.removeItem(journalKey);
  markDirty(tenantId, Object.keys(normalizedUpdates));
}

/** Commit all changed tenant resources behind one recoverable local transaction journal. */
export function commitTenantTransaction(tenantId: string, updates: TenantTransactionPayload): void {
  if (!tenantId || !updates || Object.keys(updates).length === 0) return;
  recoverTenantTransaction(tenantId);
  // UI state calls this collection "treasuryTransactions", while the sync API,
  // cloud resource and loader use the canonical key "treasury". Normalize before
  // both local persistence and dirty-queue registration so paired ledger writes
  // are always included in the same atomic sync batch.
  const normalizedUpdates = Object.fromEntries(Object.entries(updates).map(([resource, value]) => [
    resource === 'treasuryTransactions' ? 'treasury' : resource,
    value,
  ]));
  const journalKey = getTenantKey(tenantId, '__transaction_journal');
  localStorage.setItem(journalKey, JSON.stringify({ version: 1, updates: normalizedUpdates }));
  for (const [resource, value] of Object.entries(normalizedUpdates)) {
    localStorage.setItem(getTenantKey(tenantId, resource), JSON.stringify(value));
  }
  localStorage.removeItem(journalKey);
  markDirty(tenantId, Object.keys(normalizedUpdates));
}

export function loadTenantStoreData(tenant: TenantLicense) {
  const tenantId = tenant.tenantId;
  recoverTenantTransaction(tenantId);
  const isDemoCleared = localStorage.getItem(getTenantKey(tenantId, 'demo_cleared')) === 'true';

  const loadResource = <T>(resource: string, fallback: T): T => {
    try {
      const raw = localStorage.getItem(getTenantKey(tenantId, resource));
      if (raw !== null) {
        return JSON.parse(raw);
      }
    } catch {
      // ignore
    }
    if (isDemoCleared && Array.isArray(fallback)) {
      return [] as unknown as T;
    }
    return fallback;
  };

  const tenantSettings: ShopSettings = {
    ...INITIAL_SHOP_SETTINGS,
    shopName: tenant.companyName,
    shopSubtitle: `نظام MALVIA السحابي المتكامل لإدارة قطع الغيار والورش - فرع ${tenant.city}`,
    phone: tenant.phone,
    email: `contact@${tenant.tenantId}.com`,
    address: `${tenant.city} - مجمع قطع الغيار التجاري`,
  };

  // Recover treasury entries saved by older builds under the UI alias
  // "treasuryTransactions". The canonical sync/storage resource is "treasury".
  // Keep cloud/canonical copies authoritative for duplicate IDs, and restore
  // only missing legacy entries so a failed paired sync is not lost on refresh.
  const canonicalTreasury = loadResource<TreasuryTransaction[]>('treasury', INITIAL_TREASURY_TRANSACTIONS);
  const legacyTreasury = loadResource<TreasuryTransaction[]>('treasuryTransactions', []);
  const canonicalTreasuryIds = new Set(canonicalTreasury.map(item => String(item.id)));
  const legacyOnlyTreasury = legacyTreasury.filter(item => item?.id && !canonicalTreasuryIds.has(String(item.id)));
  const treasuryTransactions = legacyOnlyTreasury.length
    ? [...legacyOnlyTreasury, ...canonicalTreasury]
    : canonicalTreasury;
  if (legacyOnlyTreasury.length) {
    try {
      localStorage.setItem(getTenantKey(tenantId, 'treasury'), JSON.stringify(treasuryTransactions));
      markDirty(tenantId, ['treasury']);
    } catch (error) {
      console.error('تعذّر استعادة حركات الخزينة المحلية القديمة:', error);
    }
  }

  return {
    parts: loadResource<AutoPart[]>('parts', INITIAL_PARTS),
    invoices: loadResource<Invoice[]>('invoices', INITIAL_INVOICES),
    salesDrafts: loadResource<SalesDraft[]>('salesDrafts', []),
    customers: loadResource<Customer[]>('customers', INITIAL_CUSTOMERS),
    suppliers: loadResource<Supplier[]>('suppliers', INITIAL_SUPPLIERS),
    supplierPayments: loadResource<SupplierPayment[]>('supplierPayments', INITIAL_SUPPLIER_PAYMENTS),
    supplierPaymentSchedules: loadResource<SupplierPaymentSchedule[]>('supplierPaymentSchedules', []),
    treasuryTransactions,
    employees: loadResource<Employee[]>('employees', INITIAL_EMPLOYEES),
    settings: loadResource<ShopSettings>('settings', tenantSettings),
    salesReturns: loadResource<SalesReturn[]>('salesReturns', INITIAL_SALES_RETURNS),
    purchaseInvoices: loadResource<PurchaseInvoice[]>('purchaseInvoices', INITIAL_PURCHASE_INVOICES),
    purchaseReturns: loadResource<PurchaseReturn[]>('purchaseReturns', INITIAL_PURCHASE_RETURNS),
    purchaseRequisitions: loadResource<PurchaseRequisition[]>('purchaseRequisitions', []),
    expenses: loadResource<Expense[]>('expenses', INITIAL_EXPENSES),
    partners: loadResource<Partner[]>('partners', INITIAL_PARTNERS),
    partnerWithdrawals: loadResource<PartnerWithdrawal[]>('partnerWithdrawals', []),
    partnerCurrentAccountTransactions: loadResource<PartnerCurrentAccountTransaction[]>('partnerCurrentAccountTransactions', []),
    partnerExitSettlements: loadResource<PartnerExitSettlement[]>('partnerExitSettlements', []),
    partnerSettlementPayments: loadResource<PartnerSettlementPayment[]>('partnerSettlementPayments', []),
    carModels: loadResource<CarModel[]>('carModels', INITIAL_CAR_MODELS),
    reservations: loadResource<PartReservation[]>('reservations', INITIAL_RESERVATIONS),
    inventoryErrors: loadResource<InventoryDiscrepancyError[]>('inventoryErrors', INITIAL_INVENTORY_ERRORS),
    stocktakeSessions: loadResource<StocktakeSession[]>('stocktakeSessions', []),
    auditLog: loadResource<AuditEntry[]>('auditLog', []),
    stockMovements: loadResource<StockMovement[]>('stockMovements', []),
    shifts: loadResource<Shift[]>('shifts', []),
    warehouses: loadResource<Warehouse[]>('warehouses', []),
    stockLevels: loadResource<StockLevel[]>('stockLevels', []),
    stockTransfers: loadResource<StockTransfer[]>('stockTransfers', []),
    loyaltyLedger: loadResource<LoyaltyEntry[]>('loyaltyLedger', []),
    cheques: loadResource<Cheque[]>('cheques', []),
    bankAccounts: loadResource<BankAccount[]>('bankAccounts', []),
    cardSettlements: loadResource<CardSettlementBatch[]>('cardSettlements', []),
    bankLedgerEntries: loadResource<BankLedgerEntry[]>('bankLedgerEntries', []),
    openingBalances: loadResource<import('../utils/openingBalanceLogic').OpeningBalanceRecord[]>('openingBalances', []),
    stockBatches: loadResource<StockBatch[]>('stockBatches', []),
    serialUnits: loadResource<SerialUnit[]>('serialUnits', []),
    accountingAccounts: loadResource<LedgerAccount[]>('accountingAccounts', []),
    accountingPeriods: loadResource<AccountingPeriod[]>('accountingPeriods', []),
    accountingJournalEntries: loadResource<JournalEntry[]>('accountingJournalEntries', []),
  };
}

export function saveTenantStoreData(
  tenantId: string,
  data: {
    parts?: AutoPart[];
    invoices?: Invoice[];
    salesDrafts?: SalesDraft[];
    customers?: Customer[];
    suppliers?: Supplier[];
    supplierPayments?: SupplierPayment[];
    supplierPaymentSchedules?: SupplierPaymentSchedule[];
    treasuryTransactions?: TreasuryTransaction[];
    employees?: Employee[];
    settings?: ShopSettings;
    salesReturns?: SalesReturn[];
    purchaseInvoices?: PurchaseInvoice[];
    purchaseReturns?: PurchaseReturn[];
    purchaseRequisitions?: PurchaseRequisition[];
    expenses?: Expense[];
    partners?: Partner[];
    partnerWithdrawals?: PartnerWithdrawal[];
    partnerCurrentAccountTransactions?: PartnerCurrentAccountTransaction[];
    partnerExitSettlements?: PartnerExitSettlement[];
    partnerSettlementPayments?: PartnerSettlementPayment[];
    carModels?: CarModel[];
    reservations?: PartReservation[];
    inventoryErrors?: InventoryDiscrepancyError[];
    stocktakeSessions?: StocktakeSession[];
    auditLog?: AuditEntry[];
    stockMovements?: StockMovement[];
    shifts?: Shift[];
    warehouses?: Warehouse[];
    stockLevels?: StockLevel[];
    stockTransfers?: StockTransfer[];
    loyaltyLedger?: LoyaltyEntry[];
    cheques?: Cheque[];
    bankAccounts?: BankAccount[];
    cardSettlements?: CardSettlementBatch[];
    bankLedgerEntries?: BankLedgerEntry[];
    openingBalances?: import('../utils/openingBalanceLogic').OpeningBalanceRecord[];
    stockBatches?: StockBatch[];
    serialUnits?: SerialUnit[];
    accountingAccounts?: LedgerAccount[];
    accountingPeriods?: AccountingPeriod[];
    accountingJournalEntries?: JournalEntry[];
  }
): boolean {
  try {
    const updates = Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined));
    commitTenantTransaction(tenantId, updates);
    return true;
  } catch (err) {
    console.error('Error saving tenant store data:', err);
    // امتلاء مساحة المتصفح كان يمر بصمت => نبلّغ الواجهة بدل إخفاء ضياع التغييرات
    try {
      window.dispatchEvent(new CustomEvent(SYNC_STATUS_EVENT, { detail: { status: 'error', detail: 'تعذّر حفظ التغييرات محلياً (المساحة ممتلئة). خذ نسخة احتياطية الآن.' } }));
    } catch { /* ignore */ }
    return false;
  }
}

export function clearTenantDemoData(tenantId: string): Employee[] {
  try {
    const emptyArrayJson = JSON.stringify([]);
    localStorage.setItem(getTenantKey(tenantId, 'parts'), emptyArrayJson);
    localStorage.setItem(getTenantKey(tenantId, 'invoices'), emptyArrayJson);
    localStorage.setItem(getTenantKey(tenantId, 'customers'), emptyArrayJson);
    localStorage.setItem(getTenantKey(tenantId, 'suppliers'), emptyArrayJson);
    localStorage.setItem(getTenantKey(tenantId, 'supplierPayments'), emptyArrayJson);
    localStorage.setItem(getTenantKey(tenantId, 'supplierPaymentSchedules'), emptyArrayJson);
    localStorage.setItem(getTenantKey(tenantId, 'treasury'), emptyArrayJson);
    localStorage.setItem(getTenantKey(tenantId, 'salesReturns'), emptyArrayJson);
    localStorage.setItem(getTenantKey(tenantId, 'purchaseInvoices'), emptyArrayJson);
    localStorage.setItem(getTenantKey(tenantId, 'purchaseReturns'), emptyArrayJson);
    localStorage.setItem(getTenantKey(tenantId, 'purchaseRequisitions'), emptyArrayJson);
    localStorage.setItem(getTenantKey(tenantId, 'expenses'), emptyArrayJson);
    localStorage.setItem(getTenantKey(tenantId, 'partners'), emptyArrayJson);
    localStorage.setItem(getTenantKey(tenantId, 'partnerWithdrawals'), emptyArrayJson);
    localStorage.setItem(getTenantKey(tenantId, 'partnerCurrentAccountTransactions'), emptyArrayJson);
    localStorage.setItem(getTenantKey(tenantId, 'partnerExitSettlements'), emptyArrayJson);
    localStorage.setItem(getTenantKey(tenantId, 'partnerSettlementPayments'), emptyArrayJson);
    localStorage.setItem(getTenantKey(tenantId, 'reservations'), emptyArrayJson);
    localStorage.setItem(getTenantKey(tenantId, 'inventoryErrors'), emptyArrayJson);
    localStorage.setItem(getTenantKey(tenantId, 'auditLog'), emptyArrayJson);
    localStorage.setItem(getTenantKey(tenantId, 'stockMovements'), emptyArrayJson);
    localStorage.setItem(getTenantKey(tenantId, 'shifts'), emptyArrayJson);
    localStorage.setItem(getTenantKey(tenantId, 'warehouses'), emptyArrayJson);
    localStorage.setItem(getTenantKey(tenantId, 'stockLevels'), emptyArrayJson);
    localStorage.setItem(getTenantKey(tenantId, 'stockTransfers'), emptyArrayJson);
    localStorage.setItem(getTenantKey(tenantId, 'loyaltyLedger'), emptyArrayJson);
    localStorage.setItem(getTenantKey(tenantId, 'cheques'), emptyArrayJson);
    localStorage.setItem(getTenantKey(tenantId, 'bankAccounts'), emptyArrayJson);
    localStorage.setItem(getTenantKey(tenantId, 'cardSettlements'), emptyArrayJson);
    localStorage.setItem(getTenantKey(tenantId, 'bankLedgerEntries'), emptyArrayJson);
    localStorage.setItem(getTenantKey(tenantId, 'openingBalances'), emptyArrayJson);
    localStorage.setItem(getTenantKey(tenantId, 'stockBatches'), emptyArrayJson);
    localStorage.setItem(getTenantKey(tenantId, 'serialUnits'), emptyArrayJson);
    localStorage.setItem(getTenantKey(tenantId, 'demo_cleared'), 'true');

    const rawEmps = localStorage.getItem(getTenantKey(tenantId, 'employees'));
    const empsList: Employee[] = rawEmps ? JSON.parse(rawEmps) : INITIAL_EMPLOYEES;
    const ownerAccount = empsList.find(e => e.role === 'مدير عام' || e.username === 'admin') || INITIAL_EMPLOYEES[0];
    const cleanedStaff = [ownerAccount];
    localStorage.setItem(getTenantKey(tenantId, 'employees'), JSON.stringify(cleanedStaff));
    markDirty(tenantId, ['parts','invoices','customers','suppliers','supplierPayments','supplierPaymentSchedules','treasury','salesReturns','purchaseInvoices','purchaseReturns','expenses','partners','partnerWithdrawals','partnerCurrentAccountTransactions','partnerExitSettlements','partnerSettlementPayments','reservations','inventoryErrors','employees','auditLog','stockMovements','shifts','warehouses','stockLevels','stockTransfers','loyaltyLedger','cheques','stockBatches','serialUnits','bankAccounts','cardSettlements','bankLedgerEntries','openingBalances']);

    return cleanedStaff;
  } catch (err) {
    console.warn('Error clearing demo data:', err);
    return [INITIAL_EMPLOYEES[0]];
  }
}

export async function updateOwnerPassword(
  tenantId: string, 
  newPassword: string,
  newOwnerName?: string
): Promise<{ success: boolean; message: string; updatedEmployee?: Employee }> {
  try {
    if (!newPassword || newPassword.trim().length < 4) {
      return { success: false, message: 'كلمة المرور يجب أن تكون 4 خانات على الأقل.' };
    }
    const cleanPass = newPassword.trim();
    const raw = localStorage.getItem(getTenantKey(tenantId, 'employees'));
    let emps: Employee[] = raw ? JSON.parse(raw) : INITIAL_EMPLOYEES;

    let targetIdx = emps.findIndex(e => e.role === 'مدير عام' || e.username === 'admin');
    if (targetIdx < 0 && emps.length > 0) targetIdx = 0;

    if (targetIdx >= 0) {
      const { password: _legacyPlain, ...ownerWithoutPlain } = emps[targetIdx];
      emps[targetIdx] = {
        ...ownerWithoutPlain,
        passwordHash: await hashPassword(cleanPass),
        name: newOwnerName && newOwnerName.trim().length > 0 ? newOwnerName.trim() : emps[targetIdx].name,
      };
      localStorage.setItem(getTenantKey(tenantId, 'employees'), JSON.stringify(emps));
      markDirty(tenantId, ['employees']);

      const currentSession = loadUserSession();
      if (currentSession && (currentSession.employeeId === emps[targetIdx].id || currentSession.role === 'مدير عام')) {
        currentSession.employeeName = emps[targetIdx].name;
        saveUserSession(currentSession);
      }

      return {
        success: true,
        message: 'تم حفظ كلمة مرور المالك الجديدة بنجاح! يمكنك الآن تسجيل الدخول بها.',
        updatedEmployee: emps[targetIdx]
      };
    }

    return { success: false, message: 'لم يتم العثور على حساب المالك لتحديثه' };
  } catch (err) {
    return { success: false, message: 'حدث خطأ أثناء حفظ كلمة المرور الجديدة' };
  }
}

export function saveUserSession(session: UserSession | null): void {
  try {
    if (session) {
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } else {
      localStorage.removeItem(SESSION_KEY);
    }
  } catch (err) {
    console.warn('Error saving user session:', err);
  }
}

export function loadUserSession(): UserSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  return null;
}

export function clearUserSession(): void {
  saveUserSession(null);
}

export function saveDeviceLicenseKey(key: string): void {
  try {
    localStorage.setItem(SAVED_LICENSE_KEY, key.trim().toUpperCase());
  } catch {
    // ignore
  }
}

export function loadDeviceLicenseKey(): string {
  try {
    const saved = localStorage.getItem(SAVED_LICENSE_KEY);
    if (saved) return saved;
  } catch {
    // ignore
  }
  return INITIAL_TENANT_LICENSES[0].licenseKey;
}

export const getDeviceSavedLicenseKey = loadDeviceLicenseKey;

export async function authenticateShopUser(
  licenseKey: string,
  usernameOrPhone: string,
  passwordInput: string
): Promise<{ 
  success: boolean; 
  message: string; 
  session?: UserSession; 
  tenant?: TenantLicense; 
  employees?: Employee[];
}> {
  const cleanKey = licenseKey.trim().toUpperCase();
  const licenses = loadTenantLicenses();
  let tenant: TenantLicense | undefined = licenses.find(l => l.licenseKey.toUpperCase() === cleanKey);
  const cleanUser = usernameOrPhone.trim().toLowerCase();
  const cleanPass = passwordInput.trim();
  let preAuthenticatedBody: any = null;

  // The server registry is authoritative: a valid tenant may be absent from this
  // device's stale local license cache (notably isolated Preview tenants).
  if (!tenant && typeof navigator !== 'undefined' && navigator.onLine) {
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-license-key': cleanKey },
        body: JSON.stringify({ username: cleanUser, password: cleanPass }),
      });
      let body: any = {};
      try { body = await response.json(); } catch { /* invalid server response */ }
      if (response.ok && body?.license?.licenseKey && body?.employee?.id &&
          typeof body?.token === 'string' && body.token.length >= 32) {
        tenant = body.license as TenantLicense;
        preAuthenticatedBody = body;
      } else {
        return {
          success: false,
          message: body?.error || 'مفتاح ترخيص المحل غير مسجل. يرجى التأكد من المفتاح المعتمد وبيانات الدخول.',
        };
      }
    } catch {
      return {
        success: false,
        message: 'تعذّر الاتصال بخادم التحقق من الترخيص. تحقق من الإنترنت وحاول مجددًا.',
      };
    }
  }

  if (!tenant) {
    return {
      success: false,
      message: 'مفتاح ترخيص المحل غير مسجل. يرجى التأكد من كتابة المفتاح المعتمد الممنوح لك من إدارة المنظومة.'
    };
  }

  // Refresh cached license from the authoritative cloud registry before
  // checking expiry; otherwise a stale expired device cache blocks a renewed license.
  if (typeof navigator !== 'undefined' && navigator.onLine) {
    try {
      const licenseResponse = await fetch('/api/auth/bootstrap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-license-key': cleanKey },
        body: JSON.stringify({ licenseKey: cleanKey }),
      });
      let licenseBody: any = {};
      try { licenseBody = await licenseResponse.json(); } catch { /* invalid response */ }
      if (!licenseResponse.ok || !licenseBody?.tenant?.licenseKey) {
        // Explicit client/auth failures remain fail-closed. Only a temporary server
        // failure may use a previously cached license and its bounded offline lease.
        if (!isTemporaryAuthServiceFailure(licenseResponse.status)) {
          return {
            success: false,
            message: licenseBody?.error || 'تعذّر تحديث بيانات الترخيص من الخادم. تحقق من الاتصال وحاول مجددًا.',
          };
        }
      } else {
        tenant = licenseBody.tenant as TenantLicense;
        upsertTenantLicense(tenant);
      }
    } catch {
      // A network outage must not prevent a trusted device from opening its local data.
    }
  }

  if (tenant.status === 'معلق مؤقتاً') {
    return {
      success: false,
      message: 'تم تعليق ترخيص هذا المحل مؤقتاً من قِبل إدارة النظام. يرجى مراجعة إدارة المنظومة لتسوية الاشتراك.'
    };
  }

  const now = new Date().toISOString().split('T')[0];
  if (tenant.expiryDate < now) {
    return {
      success: false,
      message: `انتهت صلاحية ترخيص هذا المحل بتاريخ (${tenant.expiryDate}). يرجى تجديد الاشتراك مع الإدارة.`
    };
  }

  // Authenticate online against the cloud employee registry BEFORE consulting the
  // browser's local employee cache. A fresh device may have a valid license but no
  // downloaded employees yet; local cache must not block the server login request.
  const storeData = loadTenantStoreData(tenant);
  const employees = Array.isArray(storeData.employees) ? storeData.employees : [];
  const localEmployee = employees.find(e =>
    (e.username && e.username.toLowerCase() === cleanUser) ||
    e.phone === cleanUser ||
    e.name.toLowerCase() === cleanUser ||
    (cleanUser === 'admin' && e.role === 'مدير عام')
  );

  let serverSessionToken: string | undefined = preAuthenticatedBody?.token;
  let serverSessionExpiresAt: string | undefined = preAuthenticatedBody?.expiresAt;
  let localOnlyLogin = typeof navigator !== 'undefined' && !navigator.onLine;
  let cloudEmployee: Partial<Employee> | undefined = preAuthenticatedBody?.employee;

  if (typeof navigator !== 'undefined' && navigator.onLine && !preAuthenticatedBody) {
    try {
      const authResponse = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-license-key': tenant.licenseKey },
        body: JSON.stringify({ username: cleanUser, password: cleanPass }),
      });
      let authBody: any = {};
      try { authBody = await authResponse.json(); } catch { /* invalid response */ }
      if (!authResponse.ok || typeof authBody.token !== 'string' || authBody.token.length < 32 || !authBody.employee?.id) {
        // Invalid credentials, suspended users, revoked licenses and rate limits must
        // never be bypassed with cached credentials. Only 408/5xx may use a valid lease.
        if (!isTemporaryAuthServiceFailure(authResponse.status)) {
          return {
            success: false,
            message: authBody.error || 'تعذّر توثيق الموظف على الخادم. راجع مدير المحل لمطابقة حساب الموظف ثم أعد المحاولة.',
            employees,
          };
        }
        localOnlyLogin = true;
      } else {
        serverSessionToken = authBody.token;
        serverSessionExpiresAt = typeof authBody.expiresAt === 'string' ? authBody.expiresAt : undefined;
        cloudEmployee = authBody.employee as Partial<Employee>;
        localOnlyLogin = false;
      }
    } catch (e) {
      console.warn('Cloud employee authentication temporarily unavailable.', e);
      localOnlyLogin = true;
    }
  }

  // The server-authenticated identity is authoritative online. Local profile fields
  // are retained only when present; this does not write a partial employee list back
  // to storage or mark it dirty, which could overwrite the full cloud roster.
  const matchedEmp = cloudEmployee
    ? ({ ...(localEmployee || {}), ...cloudEmployee, username: localEmployee?.username || cleanUser, status: 'نشط' } as Employee)
    : localEmployee;

  if (!matchedEmp) {
    return {
      success: false,
      message: 'اسم المستخدم أو الموظف غير مسجل في هذا المحل. يرجى مراجعة صاحب المحل لإنشاء الحساب أو التحقق منه.',
      employees,
    };
  }

  if (matchedEmp.status === 'معلق') {
    return {
      success: false,
      message: 'تم إيقاف حساب هذا الموظف مؤقتاً بواسطة إدارة المحل.'
    };
  }

  if (localOnlyLogin) {
    let lease: unknown = null;
    try {
      const rawLease = localStorage.getItem(`malvia_offline_auth_lease_v1_${tenant.tenantId}_${matchedEmp.id}`);
      lease = rawLease ? JSON.parse(rawLease) : null;
    } catch { lease = null; }
    if (!isOfflineAuthLeaseValid(lease, tenant.tenantId, matchedEmp.id)) {
      return {
        success: false,
        message: 'يلزم تسجيل دخول ناجح عبر الإنترنت مرة واحدة لتفعيل العمل المحلي الآمن. بعد التفعيل يمكن متابعة العمل دون اتصال لمدة تصل إلى 72 ساعة.',
        employees,
      };
    }
  }

  // Offline-only login uses the locally cached employee and password.
  if (localOnlyLogin) {
    let passwordOk = false;
    if (matchedEmp.passwordHash && isHashed(matchedEmp.passwordHash)) {
      passwordOk = await verifyPassword(cleanPass, matchedEmp.passwordHash);
    } else {
      const legacyPlain = matchedEmp.password || '';
      passwordOk = cleanPass === legacyPlain;
    }
    if (!passwordOk) {
      return {
        success: false,
        message: 'كلمة المرور غير صحيحة. يرجى التأكد من كلمة المرور الخاصة بك أو مراجعة مدير المحل.',
        employees,
      };
    }
  }

  // Never persist a one-employee cloud response as the complete local roster.
  const authenticatedEmployees = employees.length ? employees : [matchedEmp];

  const session: UserSession = {
    tenantId: tenant.tenantId,
    licenseKey: tenant.licenseKey,
    companyName: tenant.companyName,
    employeeId: matchedEmp.id,
    employeeName: matchedEmp.name,
    role: matchedEmp.role,
    permissions: matchedEmp.permissions,
    loginTime: new Date().toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' }),
    serverSessionToken,
    serverSessionExpiresAt,
  };

  if (!localOnlyLogin && serverSessionToken) {
    try {
      localStorage.setItem(
        `malvia_offline_auth_lease_v1_${tenant.tenantId}_${matchedEmp.id}`,
        JSON.stringify({ tenantId: tenant.tenantId, employeeId: matchedEmp.id, verifiedAt: new Date().toISOString() }),
      );
    } catch (error) {
      console.warn('Could not persist the offline authentication lease.', error);
    }
  }

  saveUserSession(session);
  saveDeviceLicenseKey(tenant.licenseKey);
  setActiveTenantId(tenant.tenantId);

  return {
    success: true,
    message: `مرحباً بك يا ${matchedEmp.name} (${matchedEmp.role}) في نظام ${tenant.companyName}!` +
      (localOnlyLogin ? ' ⚠ دخول محلي مؤقت: بيانات الموظف غير متطابقة مع الخادم؛ المزامنة السحابية متوقفة حتى اعتماد الحساب.' : ''),
    session,
    tenant,
    employees: authenticatedEmployees
  };
}

export const authenticateShopStaff = authenticateShopUser;

export function getMasterOwnerPin(): string {
  try {
    return localStorage.getItem(MASTER_OWNER_PIN_KEY) || '';
  } catch {
    return '';
  }
}

export function setMasterOwnerPin(newPin: string): boolean {
  try {
    if (!newPin || newPin.trim().length < 3) return false;
    localStorage.setItem(MASTER_OWNER_PIN_KEY, newPin.trim());
    return true;
  } catch {
    return false;
  }
}

/** يضيف/يحدّث ترخيص محل جاء من السحابة في القائمة المحلية. */
export function upsertTenantLicense(license: TenantLicense): void {
  const list = loadTenantLicenses();
  const i = list.findIndex(l => l.tenantId === license.tenantId || l.licenseKey.toUpperCase() === license.licenseKey.toUpperCase());
  if (i >= 0) list[i] = { ...list[i], ...license }; else list.push(license);
  saveTenantLicenses(list);
}
