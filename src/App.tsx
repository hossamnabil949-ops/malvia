import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { currencyCode } from './utils/currency';
import { 
  loadTenantLicenses, 
  saveTenantLicenses, 
  getActiveTenantId, 
  setActiveTenantId, 
  loadTenantStoreData, 
  saveTenantStoreData,
  loadUserSession, 
  clearUserSession,
  getDeviceSavedLicenseKey,
  saveDeviceLicenseKey,
  clearTenantDemoData,
  updateOwnerPassword
} from './services/tenantService';
import { startSync, stopSync, SYNC_EVENT, fetchRegistry, pushRegistry } from './services/syncService';
import * as syncSvc from './services/syncService';
import { INITIAL_TENANT_LICENSES } from './data/autoPartsData';
import { SyncBadge } from './components/SyncBadge';

import { 
  AutoPart, 
  CartItem,
  Invoice, 
  SalesDraft,
  Customer, 
  Supplier, 
  SupplierPaymentSchedule,
  SupplierPayment,
  CustomerPayment,
  TreasuryTransaction, 
  Employee, 
  ShopSettings, 
  SalesReturn, 
  PurchaseInvoice, 
  PurchaseReturn,
  PurchaseRequisition, 
  Expense, 
  Partner, 
  TenantLicense, 
  UserSession,
  CarModel,
  InventoryDiscrepancyError,
  StocktakeSession,
  PaymentMethod,
  ProfitDistributionRecord,
  PartnerWithdrawal,
  PartnerExitSettlement,
  PartnerSettlementPayment,
  PartnerCurrentAccountTransaction,
  Shift
} from './types/autoParts';
import type { OpeningBalanceRecord } from './utils/openingBalanceLogic';
import { createDefaultChartOfAccounts, ensureAccountingPeriodForDocument, createOpeningBalanceEntry, roundCurrency } from './utils/accountingCore';
import { summarizeOpeningBalances } from './utils/openingBalanceLogic';
import type { LedgerAccount, AccountingPeriod, JournalEntry } from './utils/accountingCore';
import { prepareAccountingDocumentPosting, type AccountingDocumentKind } from './utils/accountingDocumentPosting';
import type { BankAccount, CardSettlementBatch, BankLedgerEntry } from './utils/bankLedger';
import { createBankMovementEntry, createBankTransferEntries, createCardSettlementEntries, createChequeBankEntry, createChequeBankReversalEntry, validateBankAccount, summarizeBankAccount } from './utils/bankLedger';
import { paymentAccountOf, requiresDirectBankAccount, requiresSpecificBankAccount } from './utils/paymentMethods';
import { applySupplierSchedulePayment, getSupplierSchedulePaymentState } from './utils/supplierPaymentScheduleLogic';
import { getOpenPartnerCurrentAccountOrigins, partnerCurrentAccountCashDirection, PARTNER_CURRENT_ACCOUNT_CATEGORIES } from './utils/partnerCurrentAccount';

import { INITIAL_SHOP_SETTINGS } from './data/autoPartsData';
import { DEFAULT_CAR_BRANDS, GENERAL_BRAND, normalizeBrand } from './data/brands';
import { isCreditMethod, summarizeTreasury } from './utils/treasuryAccounts';
import { findOpenShift, findOpenShifts, lastClosedShift, summarizeShift, stampNewTreasury, nextShiftNumber, countTotal, round2, varianceOf } from './utils/shiftLogic';
import { nextSalesInvoiceNumber } from './utils/invoiceNumber';
import { uniqueTransactionNumber } from './utils/uniqueTransactionNumber';
import { SaleError, computeVoidPlan, computeTotals, deductStock, isCreditPayment, weightedAverageUnitCost } from './utils/saleLogic';
import { cairoDateKey } from './utils/reportsLogic';
import type { AuditEntry, StockMovement, InvoicePayment, Warehouse, StockLevel, StockTransfer } from './types/autoParts';
import { MAIN_WAREHOUSE_ID, normalizeWarehouseId, availableIn, adjustLevel, adjustLevels, validateTransfer, applyTransfer, TransferError } from './utils/warehouseLogic';
import { WarehousesView } from './components/WarehousesView';
import { hasTabAccess, firstAllowedTab, isSimpleCashier, SIMPLE_MODE_TABS } from './utils/permissions';
import { BranchConsole } from './components/BranchConsole';
import { demoBranchData } from './demo/branchDemoData';
import { MAIN_BRANCH_ID } from './utils/branches';
import { resolveLoyalty, earnedPoints, loyaltyAfterReturn, addMonths, availableBalances, pendingExpiryEntries } from './utils/loyaltyLogic';
import type { LoyaltyEntry, LoyaltyEntryType } from './utils/loyaltyLogic';
import { ChequesView, NewChequeInput } from './components/ChequesView';
import {
  StockBatch, SerialUnit, TrackingMode, TRACKING_LABEL, allocateFefo, applyBatchOps, validateSerialSale, autoBatchNo, expiryBuckets, validateSerialIntake, unassignedStock, inStockUnits,
} from './utils/trackingLogic';
import { TrackingView } from './components/TrackingView';
import { ReportsHub } from './components/ReportsHub';
import { trackReturn } from './utils/returnTracking';
import {
  Cheque, ChequeAction, ChequeEffect, ChequeError, CHEQUE_PAYMENT_METHOD, ACTION_LABEL as CHEQUE_ACTION_LABEL, clearLabel as chequeClearLabel,
  registrationEffect, actionEffect, applyAction, validateCheque, initialStatus, pendingIncomingByCustomer, attentionCount, dueState,
} from './utils/chequeLogic';

const SALE_ERROR_MESSAGES: Record<string, string> = {
  OUT_OF_STOCK: 'الكمية المطلوبة أكبر من الرصيد المتاح في المخزن',
  INVALID_QTY: 'كمية غير صالحة',
  INVALID_PRICE: 'سعر غير صالح',
  PRICE_BELOW_COST: 'السعر أقل من التكلفة (يحتاج صلاحية المدير)',
  DISCOUNT_EXCEEDS_SUBTOTAL: 'الخصم أكبر من قيمة الفاتورة',
  PAYMENT_MISMATCH: 'مجموع المدفوعات لا يساوي إجمالي الفاتورة',
  CREDIT_REQUIRES_CUSTOMER: 'البيع الآجل يتطلب اختيار أو كتابة اسم العميل',
  EMPTY_CART: 'السلة فارغة',
};
const MAX_LOG_ENTRIES = 5000; // سقف السجلات حتى لا تكبر مساحة التخزين بلا حد

const todayISO = () => new Date().toISOString().split('T')[0];
const normKey = (v?: string) => (v || '').trim().toLowerCase();

// Components
import { Navigation, ActiveTab } from './components/Navigation';

// Modals

const lazyView = <T extends React.ComponentType<any>>(loader: () => Promise<{ default: T }>) => {
  const Component = React.lazy(loader);
  return (props: React.ComponentProps<T>) => (
    <React.Suspense fallback={<div className="p-6 text-center text-slate-400" role="status">جارٍ تحميل الشاشة...</div>}>
      <Component {...props} />
    </React.Suspense>
  );
};

const HomeDashboard = lazyView(() => import('./components/HomeDashboard').then(module => ({ default: module.HomeDashboard })));
const QuickPosView = lazyView(() => import('./components/QuickPosView').then(module => ({ default: module.QuickPosView })));
const InventoryView = lazyView(() => import('./components/InventoryView').then(module => ({ default: module.InventoryView })));
const InvoicesView = lazyView(() => import('./components/InvoicesView').then(module => ({ default: module.InvoicesView })));
const PurchasesView = lazyView(() => import('./components/PurchasesView').then(module => ({ default: module.PurchasesView })));
const CustomersView = lazyView(() => import('./components/CustomersView').then(module => ({ default: module.CustomersView })));
const SuppliersView = lazyView(() => import('./components/SuppliersView').then(module => ({ default: module.SuppliersView })));
const FinanceView = lazyView(() => import('./components/FinanceView').then(module => ({ default: module.FinanceView })));
const ReportsView = lazyView(() => import('./components/ReportsView').then(module => ({ default: module.ReportsView })));
const SettingsView = lazyView(() => import('./components/SettingsView').then(module => ({ default: module.SettingsView })));
const ShiftsView = lazyView(() => import('./components/ShiftsView').then(module => ({ default: module.ShiftsView })));
const InventoryErrorsModal = lazyView(() => import('./components/InventoryErrorsModal').then(module => ({ default: module.InventoryErrorsModal })));
const CarModelsModal = lazyView(() => import('./components/CarModelsModal').then(module => ({ default: module.CarModelsModal })));
const PhotoSharingModal = lazyView(() => import('./components/PhotoSharingModal').then(module => ({ default: module.PhotoSharingModal })));
const ExcelImportExportModal = lazyView(() => import('./components/ExcelImportExportModal').then(module => ({ default: module.ExcelImportExportModal })));
const SuperAdminPortal = lazyView(() => import('./components/SuperAdminPortal').then(module => ({ default: module.SuperAdminPortal })));
const TenantActivationGateway = lazyView(() => import('./components/TenantActivationGateway').then(module => ({ default: module.TenantActivationGateway })));
const ShopLoginView = lazyView(() => import('./components/ShopLoginView').then(module => ({ default: module.ShopLoginView })));
const SystemDeploymentGuideModal = lazyView(() => import('./components/SystemDeploymentGuideModal').then(module => ({ default: module.SystemDeploymentGuideModal })));
const NotificationsModal = lazyView(() => import('./components/NotificationsModal').then(module => ({ default: module.NotificationsModal })));
const LowStockView = lazyView(() => import('./components/LowStockView').then(module => ({ default: module.LowStockView })));
const VoiceAssistantModal = lazyView(() => import('./components/VoiceAssistantModal').then(module => ({ default: module.VoiceAssistantModal })));
const InventoryAuditModal = lazyView(() => import('./components/InventoryAuditModal').then(module => ({ default: module.InventoryAuditModal })));
const BarcodeStocktakeModal = lazyView(() => import('./components/BarcodeStocktakeModal').then(module => ({ default: module.BarcodeStocktakeModal })));
const InvoiceDetailModal = lazyView(() => import('./components/InvoiceDetailModal').then(module => ({ default: module.InvoiceDetailModal })));

export default function App() {
  // Tenant and License State
  const [licenses, setLicenses] = useState<TenantLicense[]>(() => loadTenantLicenses());
  const [activeTenantId, setActiveTenantIdState] = useState<string>(() => getActiveTenantId());
  const [currentUser, setCurrentUser] = useState<UserSession | null>(() => loadUserSession());
  const [showActivationGateway, setShowActivationGateway] = useState<boolean>(false);

  // Active Tenant
  const activeTenant = useMemo(() => {
    return licenses.find(l => l.tenantId === activeTenantId) || licenses[0];
  }, [licenses, activeTenantId]);

  // Store data state
  const [parts, setParts] = useState<AutoPart[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [salesDrafts, setSalesDrafts] = useState<SalesDraft[]>([]);
  const [resumeSalesDraft, setResumeSalesDraft] = useState<SalesDraft | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [supplierPayments, setSupplierPayments] = useState<import('./types/autoParts').SupplierPayment[]>([]);
  const [supplierPaymentSchedules, setSupplierPaymentSchedules] = useState<SupplierPaymentSchedule[]>([]);
  const [treasury, setTreasury] = useState<TreasuryTransaction[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [settings, setSettings] = useState<ShopSettings>(INITIAL_SHOP_SETTINGS);
  // كود العملة المشتق من إعدادات المحل: القيود بتتقارن بكود ISO، والإعدادات بتخزن اسم العملة.
  const accountingCurrency = currencyCode(settings?.currency);
  const [salesReturns, setSalesReturns] = useState<SalesReturn[]>([]);
  const [purchaseInvoices, setPurchaseInvoices] = useState<PurchaseInvoice[]>([]);
  const [purchaseReturns, setPurchaseReturns] = useState<PurchaseReturn[]>([]);
  const [purchaseRequisitions, setPurchaseRequisitions] = useState<PurchaseRequisition[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [partnerWithdrawals, setPartnerWithdrawals] = useState<PartnerWithdrawal[]>([]);
  const [partnerCurrentAccountTransactions, setPartnerCurrentAccountTransactions] = useState<PartnerCurrentAccountTransaction[]>([]);
  const [partnerExitSettlements, setPartnerExitSettlements] = useState<PartnerExitSettlement[]>([]);
  const [partnerSettlementPayments, setPartnerSettlementPayments] = useState<PartnerSettlementPayment[]>([]);
  const [carModels, setCarModels] = useState<CarModel[]>([]);
  const [inventoryErrors, setInventoryErrors] = useState<InventoryDiscrepancyError[]>([]);
  const [stocktakeSessions, setStocktakeSessions] = useState<StocktakeSession[]>([]);
  const [auditLog, setAuditLog] = useState<AuditEntry[]>([]);
  const [stockMovements, setStockMovements] = useState<StockMovement[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [stockLevels, setStockLevels] = useState<StockLevel[]>([]);
  const [stockTransfers, setStockTransfers] = useState<StockTransfer[]>([]);
  const [loyaltyLedger, setLoyaltyLedger] = useState<LoyaltyEntry[]>([]);
  const [loyaltyTick, setLoyaltyTick] = useState(0);
  const [cheques, setCheques] = useState<Cheque[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [cardSettlements, setCardSettlements] = useState<CardSettlementBatch[]>([]);
  const [bankLedgerEntries, setBankLedgerEntries] = useState<BankLedgerEntry[]>([]);
  const [openingBalances, setOpeningBalances] = useState<OpeningBalanceRecord[]>([]);
  const [stockBatches, setStockBatches] = useState<StockBatch[]>([]);
  const [serialUnits, setSerialUnits] = useState<SerialUnit[]>([]);
  const [accountingAccounts, setAccountingAccounts] = useState<LedgerAccount[]>([]);
  const [accountingPeriods, setAccountingPeriods] = useState<AccountingPeriod[]>([]);
  const [accountingJournalEntries, setAccountingJournalEntries] = useState<JournalEntry[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  // معرّفات حركات الخزنة المعروفة (المحمّلة) — أي حركة جديدة خارجها تُختم بوقتها ووردية الدرج
  const knownTreasuryIds = useRef<Set<string>>(new Set());

  // Cart state for POS
  const [cart, setCart] = useState<CartItem[]>([]);

  // Navigation & View State
  const [currentTab, setCurrentTab] = useState<ActiveTab>('dashboard');

  // الصلاحيات تُقرأ من سجل الموظف الحالي (تسري فوراً عند تعديلها) وليس من لقطة وقت الدخول
  const liveEmployee = currentUser ? employees.find(e => e.id === currentUser.employeeId) : undefined;
  const effectiveRole = liveEmployee?.role ?? currentUser?.role;
  const canManageCapital = effectiveRole === 'مدير عام' || effectiveRole === 'محاسب مالي';
  const effectivePermissions = liveEmployee?.permissions ?? currentUser?.permissions;
  // صلاحيات الترخيص على مستوى المحل تسبق صلاحيات الموظف؛ القيمة القديمة غير المحددة تظل مفعّلة للتوافق.
  const canUseInventoryFeature = activeTenant?.allowedFeatures?.canUseInventory !== false;
  const inventoryTabs = ['inventory', 'lowstock', 'warehouses', 'tracking'];
  const simpleMode = Boolean(currentUser) && isSimpleCashier(effectiveRole, effectivePermissions);
  const canAccessTab = (tab: string): boolean => {
    if (inventoryTabs.includes(tab) && !canUseInventoryFeature) return false;
    return !currentUser || (hasTabAccess(effectiveRole, effectivePermissions, tab) && (!simpleMode || SIMPLE_MODE_TABS.includes(tab)));
  };
  const canManageInventoryNow = canUseInventoryFeature && (!currentUser || hasTabAccess(effectiveRole, effectivePermissions, 'inventory'));
  const viewTab: ActiveTab | null = canAccessTab(currentTab) ? currentTab : null;
  useEffect(() => {
    // أي تحويل برمجي (بحث صوتي، أزرار سريعة...) لشاشة ممنوعة يرجع لأول شاشة مسموحة
    if (currentUser && !canAccessTab(currentTab)) {
      const next = simpleMode
        ? (SIMPLE_MODE_TABS.find(t => canAccessTab(t)) ?? 'pos')
        : firstAllowedTab(effectiveRole, effectivePermissions);
      setCurrentTab(next as ActiveTab);
    }
  }, [currentTab, currentUser, effectiveRole, effectivePermissions, simpleMode]);

  // Modals state
  const [showInventoryErrors, setShowInventoryErrors] = useState<boolean>(false);
  const [showCarModels, setShowCarModels] = useState<boolean>(false);
  const [showPhotoSharing, setShowPhotoSharing] = useState<boolean>(false);
  const [showExcelModal, setShowExcelModal] = useState<boolean>(false);
  const [showDeploymentGuide, setShowDeploymentGuide] = useState<boolean>(false);
  const [showNotifications, setShowNotifications] = useState<boolean>(false);
  const [syncWarningMessage, setSyncWarningMessage] = useState<string | null>(null);
  const [showVoiceAssistant, setShowVoiceAssistant] = useState<boolean>(false);
  const [showInventoryAudit, setShowInventoryAudit] = useState<boolean>(false);
  const [showBarcodeStocktake, setShowBarcodeStocktake] = useState<boolean>(false);

  // إغلاق أي نافذة مخزون مفتوحة فور تعطيل الميزة من لوحة المالك.
  useEffect(() => {
    if (!canUseInventoryFeature) {
      setShowInventoryErrors(false);
      setShowBarcodeStocktake(false);
      setShowInventoryAudit(false);
      setSelectedAuditPart(null);
    }
  }, [canUseInventoryFeature]);
  const [selectedAuditPart, setSelectedAuditPart] = useState<AutoPart | null>(null);
  const [selectedInvoiceForDetail, setSelectedInvoiceForDetail] = useState<Invoice | null>(null);

  // Load tenant data whenever activeTenant changes
  const reloadTenantData = useCallback((tenant: TenantLicense) => {
    const data = loadTenantStoreData(tenant);

    // توحيد أسماء الماركات القديمة (MG → إم جي ...) حتى تظهر القطع تحت زر الماركة الصحيح،
    // وإضافة أي ماركة موجودة في البيانات ولم تكن في القائمة.
    let partsData = data.parts;
    let modelsData = data.carModels;
    let changedParts = false;
    let changedModels = false;
    partsData = partsData.map(p => {
      const b = normalizeBrand(p.brand);
      if (b !== p.brand) { changedParts = true; return { ...p, brand: b }; }
      return p;
    });
    modelsData = modelsData.map(m => {
      const b = normalizeBrand(m.brand);
      if (b !== m.brand) { changedModels = true; return { ...m, brand: b }; }
      return m;
    });
    const baseSettings = data.settings || INITIAL_SHOP_SETTINGS;
    const baseBrands = (baseSettings.carBrands ?? DEFAULT_CAR_BRANDS).filter(b => b !== GENERAL_BRAND);
    const brandSet = new Set(baseBrands);
    const added: string[] = [];
    // أول مرة فقط (لم تُحفظ قائمة ماركات بعد): أضف كل ماركة موجودة في البيانات.
    // بعد ذلك لا نُرجع ماركة حذفها المستخدم عمداً.
    if (baseSettings.carBrands === undefined) {
      [...partsData.map(p => p.brand), ...modelsData.map(m => m.brand)].forEach(b => {
        if (b && b !== GENERAL_BRAND && b !== 'أخرى' && !brandSet.has(b)) { brandSet.add(b); added.push(b); }
      });
    }
    const nextSettings: ShopSettings = { ...baseSettings, carBrands: Array.from(brandSet) };
    const updates: Parameters<typeof saveTenantStoreData>[1] = {};
    if (changedParts) updates.parts = partsData;
    if (changedModels) updates.carModels = modelsData;
    if (baseSettings.carBrands === undefined) updates.settings = nextSettings;
    if (Object.keys(updates).length > 0) saveTenantStoreData(tenant.tenantId, updates);

    setParts(partsData);
    setInvoices(data.invoices);
    setSalesDrafts(data.salesDrafts || []);
    setResumeSalesDraft(null);
    setCustomers(data.customers);
    setSuppliers(data.suppliers);
    setSupplierPayments(data.supplierPayments || []);
    setSupplierPaymentSchedules(data.supplierPaymentSchedules || []);
    data.treasuryTransactions.forEach(t => knownTreasuryIds.current.add(t.id));
    setTreasury(data.treasuryTransactions);
    setShifts(data.shifts || []);
    setEmployees(data.employees);
    setSettings(nextSettings);
    setSalesReturns(data.salesReturns);
    setPurchaseInvoices(data.purchaseInvoices);
    setPurchaseReturns(data.purchaseReturns);
    setPurchaseRequisitions(data.purchaseRequisitions || []);
    setExpenses(data.expenses);
    setPartners((data.partners || []).map(partner => ({ ...partner, status: partner.status || 'ACTIVE' })));
    setPartnerWithdrawals(data.partnerWithdrawals || []);
    setPartnerCurrentAccountTransactions(data.partnerCurrentAccountTransactions || []);
    setPartnerExitSettlements(data.partnerExitSettlements || []);
    setPartnerSettlementPayments(data.partnerSettlementPayments || []);
    setCarModels(modelsData);
    setInventoryErrors(data.inventoryErrors);
    setStocktakeSessions(data.stocktakeSessions || []);
    setAuditLog(data.auditLog || []);
    setStockMovements(data.stockMovements || []);
    setWarehouses(data.warehouses || []);
    setStockLevels(data.stockLevels || []);
    setStockTransfers(data.stockTransfers || []);
    setLoyaltyLedger(data.loyaltyLedger || []);
    setCheques(data.cheques || []);
    setBankAccounts(data.bankAccounts || []);
    setCardSettlements(data.cardSettlements || []);
    setBankLedgerEntries(data.bankLedgerEntries || []);
    setOpeningBalances(data.openingBalances || []);
    setStockBatches(data.stockBatches || []);
    setSerialUnits(data.serialUnits || []);
    setAccountingAccounts(data.accountingAccounts || []);
    setAccountingPeriods(data.accountingPeriods || []);
    setAccountingJournalEntries(data.accountingJournalEntries || []);
  }, []);

  useEffect(() => {
    if (activeTenant) {
      reloadTenantData(activeTenant);
    }
  }, [activeTenant, reloadTenantData]);

  // المزامنة السحابية: تعمل طالما المستخدم مسجل دخول، وتعيد تحميل الشاشة عند وصول تغييرات من جهاز آخر
  useEffect(() => {
    if (!currentUser || !activeTenant) return;
    startSync(activeTenant.tenantId, activeTenant.licenseKey);
    return () => stopSync();
  }, [currentUser?.tenantId, activeTenant?.tenantId, activeTenant?.licenseKey]);

  useEffect(() => {
    const onRemote = () => { if (activeTenant) reloadTenantData(activeTenant); };
    window.addEventListener(SYNC_EVENT, onRemote);
    return () => window.removeEventListener(SYNC_EVENT, onRemote);
  }, [activeTenant, reloadTenantData]);

  useEffect(() => {
    const onSyncWarning = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      const warnings = Array.isArray(detail?.warnings) ? detail.warnings : [];
      const message = warnings.map((warning: any) => [
        String(warning?.message || 'تم رفض حركة مالية غير سليمة واستعادة السجل المعتمد.'),
        warning?.actor?.employeeName ? `الموظف: ${String(warning.actor.employeeName)}` : '',
        Array.isArray(warning?.affectedRecordIds) && warning.affectedRecordIds.length
          ? `الحركات المتأثرة: ${warning.affectedRecordIds.join('، ')}` : '',
        warning?.traceId ? `رقم التتبع: ${String(warning.traceId)}` : '',
      ].filter(Boolean).join('\n')).join('\n\n');
      if (message) setSyncWarningMessage(message);
    };
    window.addEventListener('malvia-sync-warning', onSyncWarning);
    return () => window.removeEventListener('malvia-sync-warning', onSyncWarning);
  }, []);

  // Handle URL Query Parameters (Direct links: admin, store, cashier, specific modules)
  useEffect(() => {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const hash = window.location.hash;
      const storeParam = urlParams.get('store');
      const tenantParam = urlParams.get('tenant') || urlParams.get('tenantId');
      const actionParam = urlParams.get('action');

      if (tenantParam) {
        const found = licenses.find(l => l.tenantId === tenantParam);
        if (found) {
          setActiveTenantId(tenantParam);
          setActiveTenantIdState(tenantParam);
        }
      }

      if (actionParam === 'errors') {
        setShowInventoryErrors(true);
      } else if (actionParam === 'carmodels') {
        setShowCarModels(true);
      } else if (actionParam === 'excel') {
        setShowExcelModal(true);
      } else if (storeParam === 'pos' || hash === '#pos') {
        setCurrentTab('pos');
      }
    } catch (e) {
      console.warn('URL param parse error:', e);
    }
  }, [licenses]);

  // Auto-persist changes to active tenant
  const persistChanges = useCallback((updates: Parameters<typeof saveTenantStoreData>[1]): boolean => {
    if (!activeTenantId) return false;
    return saveTenantStoreData(activeTenantId, updates);
  }, [activeTenantId]);
  // يرحّل المستندات المعتمدة إلى الأستاذ العام بمعرّف مصدر ثابت يمنع تكرار القيد.
  // لا يُرحّل طلب الشراء قبل الاستلام، ولا يُنشأ قيد عند الإلغاء.
  const postAccountingDocument = (
    kind: AccountingDocumentKind,
    document: Invoice | PurchaseInvoice | SalesReturn | PurchaseReturn | Expense | CustomerPayment | SupplierPayment | PartnerCurrentAccountTransaction | CardSettlementBatch | Cheque | { id: string; date: string; sourceBankAccountId: string; destinationBankAccountId: string; amount: number; reference?: string } | { id: string; date: string; amount: number; sourceMethod: string; destinationMethod: string; sourceBankAccountId?: string; destinationBankAccountId?: string; reference?: string },
    options: { originalInvoice?: Invoice | PurchaseInvoice; voidPlan?: ReturnType<typeof computeVoidPlan>; chequeLifecycle?: { action: 'clear' | 'bounce' | 'cancel'; previousStatus: Cheque['status']; eventId: string; eventDate: string } } = {},
  ): boolean => {
    const tenantId = activeTenant?.tenantId || '';
    if (!tenantId) return false;
    const context = { tenantId, branchId: 'MAIN', currency: accountingCurrency };
    const documentDate = options.chequeLifecycle?.eventDate
      || ('voidedAt' in document ? document.voidedAt?.slice(0, 10) || '' : '')
      || ('receivedAt' in document ? document.receivedAt?.slice(0, 10) || '' : '')
      || ('paymentDate' in document ? document.paymentDate : '')
      || ('receivedDate' in document ? document.receivedDate : '')
      || ('settlementDate' in document ? document.settlementDate : '')
      || ('date' in document ? document.date : '');
    const defaults = createDefaultChartOfAccounts(context);
    let nextAccounts = accountingAccounts.length ? [...accountingAccounts] : defaults;
    const knownSystemKeys = new Set(nextAccounts.map(account => account.systemKey).filter(Boolean));
    defaults.forEach(account => {
      if (account.systemKey && !knownSystemKeys.has(account.systemKey)
        && !nextAccounts.some(existing => existing.id === account.id)) nextAccounts.push(account);
    });
    if (kind === 'finance.account-transfer') {
      const movement = document as { sourceMethod: string; destinationMethod: string };
      [movement.sourceMethod, movement.destinationMethod].forEach(method => {
        const rail = paymentAccountOf(method);
        if (rail !== 'wallet' && rail !== 'instapay') return;
        if (rail === 'wallet' && (method === 'فودافون كاش ومحافظ إلكترونية' || method === 'محفظة إلكترونية')) return;
        const systemKey = rail + ':' + method;
        if (nextAccounts.some(account => account.systemKey === systemKey)) return;
        const prefix = rail === 'wallet' ? '1021-' : '1022-';
        const count = nextAccounts.filter(account => account.systemKey?.startsWith(rail + ':')).length + 1;
        nextAccounts.push({
          ...context, currency: accountingCurrency, id: tenantId + ':MAIN:' + systemKey,
          code: prefix + String(count).padStart(3, '0'),
          name: (rail === 'wallet' ? 'محفظة — ' : 'إنستاباي — ') + method,
          type: 'asset', normalBalance: 'debit', systemKey, active: true,
        });
      });
    }
    // Each active bank sub-ledger receives its own stable GL control account.
    bankAccounts.filter(bank => bank.active).forEach((bank, index) => {
      const systemKey = 'bank:' + bank.id;
      if (!nextAccounts.some(account => account.systemKey === systemKey)) {
        nextAccounts.push({
          ...context, currency: accountingCurrency, id: tenantId + ':MAIN:' + systemKey,
          code: '101-' + String(index + 1).padStart(3, '0'),
          name: 'البنك — ' + bank.name, type: 'asset', normalBalance: 'debit',
          systemKey, active: true,
        });
      }
    });
    // لا تدع فترات تخص محلًا/فرعًا/عملة أخرى تمنع إنشاء الفترة الافتراضية لهذا السياق.
    // إذا كانت هناك فترة لهذا السياق لكنها مغلقة أو لا تغطي التاريخ، نرفض الترحيل ولا نتجاوز الإغلاق.
    const nextPeriods = ensureAccountingPeriodForDocument(context, documentDate, accountingPeriods);
    const result = prepareAccountingDocumentPosting({
      kind, document, context, accounts: nextAccounts, periods: nextPeriods,
      existingEntries: accountingJournalEntries,
      actor: currentUser?.employeeName || 'مستخدم النظام',
      createdAt: new Date().toISOString(),
      ...(options.originalInvoice ? { originalInvoice: options.originalInvoice } : {}),
      ...(options.voidPlan ? { voidPlan: options.voidPlan } : {}),
      ...(options.chequeLifecycle ? { chequeLifecycle: options.chequeLifecycle } : {}),
    });
    if (result.status === 'skipped') return true;
    if (result.status === 'failed') {
      window.alert('لم يتم اعتماد المستند محاسبياً، لذلك أُوقفت العملية لحماية الأرصدة. سبب الرفض: ' + result.error);
      return false;
    }
    if (result.status === 'already-posted') return true;
    const nextEntries = [...accountingJournalEntries, result.entry];
    const saved = persistChanges({
      ...(!accountingAccounts.length || nextAccounts.length !== accountingAccounts.length ? { accountingAccounts: nextAccounts } : {}),
      ...(!accountingPeriods.length ? { accountingPeriods: nextPeriods } : {}),
      accountingJournalEntries: nextEntries,
    });
    if (!saved) {
      window.alert('تعذر حفظ القيد المحاسبي. لم يتم اعتماد المستند.');
      return false;
    }
    setAccountingAccounts(nextAccounts);
    setAccountingPeriods(nextPeriods);
    setAccountingJournalEntries(nextEntries);
    return true;
  };


  // سجل التدقيق: من فعل ماذا ومتى (يمنع التلاعب ويكشفه)
  const logAudit = (action: AuditEntry['action'], summary: string, entityId?: string, amount?: number) => {
    const entry: AuditEntry = {
      id: `AUD-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      at: new Date().toISOString(),
      userId: currentUser?.employeeId,
      userName: currentUser?.employeeName || 'غير معروف',
      userRole: currentUser?.role,
      action, summary, entityId, amount,
    };
    setAuditLog(prev => {
      const updated = [entry, ...prev].slice(0, MAX_LOG_ENTRIES);
      persistChanges({ auditLog: updated });
      return updated;
    });
  };

  // دفتر حركات المخزون: كل زيادة/نقص بسببه ورصيد بعده
  const logStockMovements = (
    list: { part: AutoPart; qtyDelta: number; type: StockMovement['type']; refId?: string; refNumber?: string }[]
  ) => {
    if (list.length === 0) return;
    const at = new Date().toISOString();
    const rows: StockMovement[] = list.map((m, i) => ({
      id: `MOV-${Date.now()}-${i}-${Math.floor(Math.random() * 1000)}`,
      at,
      partId: m.part.id,
      partNumber: m.part.partNumber,
      partName: m.part.name,
      type: m.type,
      qtyDelta: m.qtyDelta,
      balanceAfter: m.part.stockQuantity + m.qtyDelta,
      refId: m.refId,
      refNumber: m.refNumber,
      userName: currentUser?.employeeName || 'غير معروف',
    }));
    setStockMovements(prev => {
      const updated = [...rows, ...prev].slice(0, MAX_LOG_ENTRIES);
      persistChanges({ stockMovements: updated });
      return updated;
    });
  };

  // Current calculated treasury balance
  const treasuryBalance = useMemo(() => {
    return treasury.reduce((sum, tx) => {
      return tx.type === 'قبض' ? sum + tx.amount : sum - tx.amount;
    }, 0);
  }, [treasury]);

  // ---------- الورديات وجرد الدرج ----------
  const openShift = useMemo(() => findOpenShift(shifts), [shifts]);
  const openShiftsCount = useMemo(() => findOpenShifts(shifts).length, [shifts]);

  // أي حركة خزنة جديدة تُختم بوقتها ورقم الوردية المفتوحة (الحركات القديمة لا تُمسّ)
  useEffect(() => {
    if (!activeTenantId) return;
    const { list, changed } = stampNewTreasury(treasury, knownTreasuryIds.current, openShift?.id, new Date().toISOString());
    if (changed) {
      setTreasury(list);
      persistChanges({ treasuryTransactions: list });
    }
  }, [treasury, openShift?.id, activeTenantId, persistChanges]);

  const handleOpenShift = (p: { openingCash: number; denominations?: Record<string, number>; note?: string; carryOverDiff?: number }): boolean => {
    const pendingHandover = lastClosedShift(shifts);
    if (pendingHandover?.handoverRequired && !pendingHandover.handoverAcceptedAt) {
      window.alert('لا يمكن فتح وردية جديدة قبل اعتماد مستلم الوردية السابقة لجرد الدرج.');
      return false;
    }
    if (findOpenShift(shifts)) { window.alert('فيه وردية مفتوحة بالفعل. اقفلها الأول قبل فتح وردية جديدة.'); return false; }
    if (!Number.isFinite(p.openingCash) || p.openingCash < 0) { window.alert('كاش الافتتاح غير صالح'); return false; }
    const shift: Shift = {
      id: `SHIFT-${Date.now()}`,
      shiftNumber: nextShiftNumber(shifts),
      status: 'مفتوحة',
      openedAt: new Date().toISOString(),
      openedBy: currentUser?.employeeName || 'غير معروف',
      openedById: currentUser?.employeeId,
      openingCash: round2(p.openingCash),
      ...(p.denominations ? { openingDenominations: p.denominations } : {}),
      ...(p.carryOverDiff ? { carryOverDiff: round2(p.carryOverDiff) } : {}),
      ...(p.note?.trim() ? { openingNote: p.note.trim() } : {}),
    };
    setShifts(prev => {
      const updated = [shift, ...prev];
      persistChanges({ shifts: updated });
      return updated;
    });
    logAudit('shift.open', `فتح وردية ${shift.shiftNumber} بكاش افتتاح ${shift.openingCash} ج.م`, shift.id, shift.openingCash);
    if (shift.carryOverDiff) {
      logAudit('shift.variance', `فرق افتتاح ${shift.shiftNumber} عن إقفال الوردية السابقة: ${shift.carryOverDiff > 0 ? 'زيادة' : 'عجز'} ${Math.abs(shift.carryOverDiff)} ج.م`, shift.id, shift.carryOverDiff);
    }
    return true;
  };

  const handleCloseShift = (
    shiftId: string,
    p: { countedCash: number; denominations?: Record<string, number>; note?: string; postVariance: boolean }
  ): boolean => {
    const shift = shifts.find(s => s.id === shiftId);
    if (!shift || shift.status !== 'مفتوحة') { window.alert('الوردية دي مقفولة بالفعل أو غير موجودة.'); return false; }
    if (!Number.isFinite(p.countedCash) || p.countedCash < 0) { window.alert('الكاش المعدود غير صالح'); return false; }

    const sum = summarizeShift(shift, treasury);
    const counted = round2(p.countedCash);
    const variance = varianceOf(counted, sum.expectedCash);
    if (variance !== 0 && !(p.note || '').trim()) { window.alert('فيه فرق في الدرج — اكتب سبب الفرق قبل الإقفال.'); return false; }

    const nowISO = new Date().toISOString();
    let posted = false;
    if (variance !== 0 && p.postVariance) {
      const isShort = variance < 0;
      const amt = Math.abs(variance);
      const tx: TreasuryTransaction = {
        id: `TX-SHV-${Date.now()}`,
        txNumber: uniqueTransactionNumber('TX-SV'),
        date: nowISO.split('T')[0],
        time: new Date().toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' }),
        type: isShort ? 'صرف' : 'قبض',
        category: isShort ? 'عجز درج (تسوية وردية)' : 'زيادة درج (تسوية وردية)',
        amount: amt,
        paymentMethod: 'نقدي',
        balanceAfter: isShort ? treasuryBalance - amt : treasuryBalance + amt,
        referenceId: shift.id,
        description: `${isShort ? 'عجز' : 'زيادة'} درج وردية ${shift.shiftNumber} — ${(p.note || '').trim()}`,
        recordedBy: currentUser?.employeeName || 'غير معروف',
        at: nowISO,
        shiftId: shift.id,
      };
      knownTreasuryIds.current.add(tx.id);
      setTreasury(prev => {
        const updated = [tx, ...prev];
        persistChanges({ treasuryTransactions: updated });
        return updated;
      });
      posted = true;
    }

    const closed: Shift = {
      ...shift,
      status: 'مغلقة',
      closedAt: nowISO,
      closedBy: currentUser?.employeeName || 'غير معروف',
      closedById: currentUser?.employeeId,
      expectedCash: sum.expectedCash,
      countedCash: counted,
      ...(p.denominations && countTotal(p.denominations) > 0 ? { closingDenominations: p.denominations } : {}),
      variance,
      ...(p.note?.trim() ? { varianceNote: p.note.trim() } : {}),
      variancePosted: posted,
      cashIn: sum.cashIn,
      cashOut: sum.cashOut,
      cashSales: sum.cashSales,
      nonCash: sum.nonCash,
      invoiceCount: sum.invoiceCount,
      breakdown: sum.breakdown,
      handoverRequired: true,
    };
    setShifts(prev => {
      const updated = prev.map(s => (s.id === shiftId ? closed : s));
      persistChanges({ shifts: updated });
      return updated;
    });
    logAudit('shift.close', `إقفال وردية ${shift.shiftNumber}: متوقع ${sum.expectedCash} / فعلي ${counted}`, shift.id, counted);
    if (variance !== 0) {
      logAudit('shift.variance', `${variance < 0 ? 'عجز' : 'زيادة'} درج ${Math.abs(variance)} ج.م في ${shift.shiftNumber} — ${(p.note || '').trim()}`, shift.id, variance);
    }
    return true;
  };

  const handleAcceptShiftHandover = (
    shiftId: string,
    p: { receivedCash: number; denominations?: Record<string, number>; note?: string }
  ): boolean => {
    const shift = shifts.find(s => s.id === shiftId);
    if (!shift || shift.status !== 'مغلقة' || !shift.handoverRequired || shift.handoverAcceptedAt) {
      window.alert('تقرير التسليم غير موجود أو تم اعتماده بالفعل.');
      return false;
    }
    if (findOpenShift(shifts)) {
      window.alert('يوجد وردية مفتوحة بالفعل؛ لا يمكن اعتماد استلام وردية أخرى.');
      return false;
    }
    if (currentUser?.employeeId && shift.closedById && currentUser.employeeId === shift.closedById) {
      window.alert('اعتماد الاستلام يجب أن يتم بواسطة موظف مختلف عن الموظف الذي أغلق الوردية.');
      return false;
    }
    if (!Number.isFinite(p.receivedCash) || p.receivedCash < 0) {
      window.alert('المبلغ المستلم غير صالح.');
      return false;
    }
    const received = round2(p.receivedCash);
    const variance = varianceOf(received, Number(shift.countedCash) || 0);
    if (variance !== 0 && !(p.note || '').trim()) {
      window.alert('يوجد اختلاف بين جرد التسليم والمبلغ المستلم؛ اكتب سبب الاختلاف.');
      return false;
    }
    const accepted: Shift = {
      ...shift,
      handoverAcceptedAt: new Date().toISOString(),
      handoverAcceptedBy: currentUser?.employeeName || 'غير معروف',
      handoverAcceptedById: currentUser?.employeeId,
      handoverReceivedCash: received,
      ...(p.denominations ? { handoverReceivedDenominations: p.denominations } : {}),
      handoverVariance: variance,
      ...(p.note?.trim() ? { handoverNote: p.note.trim() } : {}),
    };
    const updated = shifts.map(s => s.id === shiftId ? accepted : s);
    if (!persistChanges({ shifts: updated })) {
      window.alert('تعذر حفظ اعتماد الاستلام؛ لم يتم اعتماد الوردية.');
      return false;
    }
    setShifts(updated);
    logAudit('shift.handover.accept', `اعتماد استلام درج وردية ${shift.shiftNumber}: المسلّم ${shift.countedCash || 0} / المستلم ${received}`, shift.id, received);
    return true;
  };

  const handleToggleRequireShift = (value: boolean) => {
    setSettings(prev => {
      const next = { ...prev, requireShiftForSales: value };
      persistChanges({ settings: next });
      return next;
    });
  };

  // ماركات السيارات التي يتعامل بها المحل («شامل» دائماً أولاً)
  const carBrands = useMemo(
    () => [GENERAL_BRAND, ...(settings.carBrands ?? DEFAULT_CAR_BRANDS).filter(b => b !== GENERAL_BRAND)],
    [settings.carBrands]
  );

  const saveCarBrands = (list: string[]) => {
    setSettings(prev => {
      const next = { ...prev, carBrands: list };
      persistChanges({ settings: next });
      return next;
    });
  };

  const handleAddBrand = (brand: string) => {
    const clean = normalizeBrand(brand);
    if (!clean || clean === GENERAL_BRAND) return;
    setSettings(prev => {
      const cur = (prev.carBrands ?? DEFAULT_CAR_BRANDS).filter(b => b !== GENERAL_BRAND);
      if (cur.includes(clean)) return prev;
      const next = { ...prev, carBrands: [...cur, clean] };
      persistChanges({ settings: next });
      return next;
    });
  };

  const handleRemoveBrand = (brand: string) => {
    const cur = (settings.carBrands ?? DEFAULT_CAR_BRANDS).filter(b => b !== GENERAL_BRAND && b !== brand);
    saveCarBrands(cur);
  };

  // Handlers for Inventory
  const handleUpdatePart = (updatedPart: AutoPart) => {
    if (!canUseInventoryFeature) return;
    const previous = parts.find(p => p.id === updatedPart.id);
    if (!previous) return;
    const changed: string[] = [];
    if (previous.name !== updatedPart.name) changed.push(`الاسم: ${previous.name} ← ${updatedPart.name}`);
    if (previous.partNumber !== updatedPart.partNumber) changed.push('رقم الصنف / OEM');
    if (previous.minAlertStock !== updatedPart.minAlertStock) changed.push('حد تنبيه المخزون');
    if (previous.isScreenOrDisplay !== updatedPart.isScreenOrDisplay) changed.push('تصنيف شاشة / تابلوه');
    if (previous.brand !== updatedPart.brand) changed.push('ماركة السيارة');
    if (previous.category !== updatedPart.category) changed.push('تصنيف الصنف');
    if (previous.compatibleModels !== updatedPart.compatibleModels) changed.push('الموديلات المتوافقة');
    if (previous.origin !== updatedPart.origin) changed.push('المنشأ');
    if (previous.shelfLocation !== updatedPart.shelfLocation) changed.push('مكان التخزين');
    if (previous.unit !== updatedPart.unit) changed.push('وحدة القياس');
    if (previous.costPrice !== updatedPart.costPrice) changed.push(`التكلفة: ${previous.costPrice} ← ${updatedPart.costPrice}`);
    if (previous.salePrice !== updatedPart.salePrice) changed.push(`سعر البيع: ${previous.salePrice} ← ${updatedPart.salePrice}`);
    if (previous.barcode !== updatedPart.barcode) changed.push('الباركود');
    if (previous.supplierBarcode !== updatedPart.supplierBarcode) changed.push('باركود المورد');
    const auditedPart = { ...updatedPart, updatedAt: todayISO() };
    setParts(prev => {
      const updated = prev.map(p => p.id === auditedPart.id ? auditedPart : p);
      persistChanges({ parts: updated });
      return updated;
    });
    if (changed.length) logAudit('part.update', `تعديل بيانات الصنف ${previous.name}: ${changed.join('، ')}`, updatedPart.id);
  };

  const handleAddPart = (newPart: AutoPart) => {
    if (!canUseInventoryFeature) return;
    // إدخال صنف موجود من شاشة المخزون يعني توريد كمية جديدة للصنف نفسه،
    // وليس إنشاء سجل مكرر. التكلفة تُحدّث بمتوسط التكلفة المرجح وسعر البيع بآخر سعر أدخله المستخدم.
    const matches = parts.filter(part => normKey(part.partNumber) === normKey(newPart.partNumber));
    if (matches.length > 1) {
      window.alert('رقم الصنف موجود لأكثر من سجل بالمخزون. لم يتم الحفظ حتى لا يتم تحديث صنف غير مقصود.');
      return;
    }
    const existing = matches[0];
    if (existing) {
      if (normKey(existing.name) !== normKey(newPart.name)) {
        window.alert('رقم الصنف مسجل باسم مختلف. راجع رقم الصنف قبل إضافة الكمية حتى لا يتم دمج صنفين مختلفين.');
        return;
      }
      const oldQty = Math.max(0, Number(existing.stockQuantity) || 0);
      const incomingQty = Math.max(0, Number(newPart.stockQuantity) || 0);
      const nextPart: AutoPart = {
        ...existing,
        stockQuantity: oldQty + incomingQty,
        costPrice: weightedAverageUnitCost(oldQty, Number(existing.costPrice) || 0, incomingQty, Number(newPart.costPrice) || 0),
        salePrice: Number(newPart.salePrice),
        barcode: newPart.barcode || existing.barcode,
        updatedAt: todayISO(),
      };
      const updated = parts.map(part => part.id === existing.id ? nextPart : part);
      setParts(updated);
      persistChanges({ parts: updated });
      if (incomingQty > 0) logStockMovements([{ part: existing, qtyDelta: incomingQty, type: 'purchase' }]);
      logAudit('part.restock', `إضافة كمية لصنف موجود ${existing.name} - الكمية ${incomingQty} - متوسط التكلفة ${nextPart.costPrice} - سعر البيع الجديد ${nextPart.salePrice}`, existing.id, incomingQty);
      return;
    }
    const created = { ...newPart, createdAt: newPart.createdAt || todayISO(), updatedAt: todayISO() };
    const updated = [created, ...parts];
    setParts(updated);
    persistChanges({ parts: updated });
    if (created.stockQuantity > 0) logStockMovements([{ part: { ...created, stockQuantity: 0 }, qtyDelta: created.stockQuantity, type: 'purchase' }]);
  };

  // حذف صنف (أُضيف بالخطأ): التحقق من باسورد المدير يتم في الواجهة قبل الاستدعاء.
  // الفواتير القديمة تحتفظ باسم ورقم الصنف داخل سطورها فلا تتأثر.
  const handleDeletePart = (partId: string, approvedBy: string) => {
    if (!canUseInventoryFeature) return;
    const target = parts.find(p => p.id === partId);
    if (!target) return;
    logAudit('part.delete', `حذف صنف ${target.name} (${target.partNumber}) - رصيد وقت الحذف ${target.stockQuantity} - باعتماد ${approvedBy}`, partId, target.stockQuantity);
    setParts(prev => { const u = prev.filter(p => p.id !== partId); persistChanges({ parts: u }); return u; });
    setStockLevels(prev => { const u = prev.filter(l => l.partId !== partId); persistChanges({ stockLevels: u }); return u; });
    setStockBatches(prev => { const u = prev.filter(b => b.partId !== partId); persistChanges({ stockBatches: u }); return u; });
    setSerialUnits(prev => { const u = prev.filter(s => s.partId !== partId); persistChanges({ serialUnits: u }); return u; });
    setCart(prev => prev.filter(item => item.part.id !== partId));
  };

  const handleUpdateStock = (partId: string, addedStock: number) => {
    if (!canUseInventoryFeature) return;
    const target = parts.find(p => p.id === partId);
    if (target) {
      logStockMovements([{ part: target, qtyDelta: Math.max(-target.stockQuantity, addedStock), type: 'adjustment' }]);
      logAudit('stock.adjust', `${addedStock >= 0 ? 'توريد/زيادة' : 'خصم'} ${Math.abs(addedStock)} من ${target.name}`, partId, addedStock);
    }
    setParts(prev => {
      const updated = prev.map(p => {
        if (p.id === partId) {
          return { ...p, stockQuantity: Math.max(0, p.stockQuantity + addedStock), updatedAt: todayISO() };
        }
        return p;
      });
      persistChanges({ parts: updated });
      return updated;
    });
  };

  const handleUpdatePartPrices = (partId: string, costPrice: number, salePrice: number, barcode?: string) => {
    if (!canUseInventoryFeature) return;
    setParts(prev => {
      const updated = prev.map(p => {
        if (p.id === partId) {
          return barcode === undefined
            ? { ...p, costPrice, salePrice }
            : { ...p, costPrice, salePrice, barcode: barcode || undefined, internalBarcode: barcode || undefined };
        }
        return p;
      });
      persistChanges({ parts: updated });
      return updated;
    });
  };

  // Cart Handlers for POS
  const handleAddToCart = (part: AutoPart) => {
    const live = parts.find(p => p.id === part.id) ?? part;   // الرصيد الحالي وليس نسخة قديمة
    const inCart = cart.find(item => item.part.id === part.id)?.quantity ?? 0;
    if (inCart + 1 > live.stockQuantity) {
      window.alert(`الرصيد المتاح من «${live.name}» هو ${live.stockQuantity} فقط`);
      return;
    }
    setCart(prev => {
      const existing = prev.find(item => item.part.id === part.id);
      if (existing) {
        return prev.map(item => 
          item.part.id === part.id 
            ? { ...item, quantity: item.quantity + 1 }
            : item
        );
      }
      return [...prev, { part: live, quantity: 1, customPrice: live.salePrice }];
    });
  };

  const handleUpdateCartQuantity = (partId: string, quantity: number) => {
    if (quantity <= 0) {
      handleRemoveFromCart(partId);
      return;
    }
    const live = parts.find(p => p.id === partId);
    if (live && quantity > live.stockQuantity) {
      window.alert(`الرصيد المتاح من «${live.name}» هو ${live.stockQuantity} فقط`);
      quantity = live.stockQuantity;
      if (quantity <= 0) { handleRemoveFromCart(partId); return; }
    }
    setCart(prev => prev.map(item => 
      item.part.id === partId ? { ...item, quantity } : item
    ));
  };

  const handleUpdateCartPrice = (partId: string, price: number) => {
    setCart(prev => prev.map(item => 
      item.part.id === partId ? { ...item, customPrice: Number.isFinite(price) && price >= 0 ? price : item.customPrice } : item
    ));
  };

  const handleRemoveFromCart = (partId: string) => {
    setCart(prev => prev.filter(item => item.part.id !== partId));
  };

  const handleClearCart = () => {
    setCart([]);
  };

  // Handlers for Invoices
  // ترجع true عند النجاح، و false لو رُفضت الفاتورة (رصيد غير كافٍ ...). لا يُخصم شيء عند الرفض.
  const handleAddCustomer = (newCust: Customer) => {
    setCustomers(prev => {
      const updated = [newCust, ...prev];
      persistChanges({ customers: updated });
      return updated;
    });
  };

  // ---------- نقاط الولاء (دفتر حركات هو مصدر الرصيد) ----------
  const appendLoyalty = (
    customerId: string | undefined,
    specs: { type: LoyaltyEntryType; points: number; refId?: string; refNumber?: string; note?: string; expires?: boolean }[]
  ) => {
    const cust = customerId ? customers.find(c => c.id === customerId) : undefined;
    if (!customerId || !cust) return;
    const cfg = resolveLoyalty(settings.loyalty);
    const base = Date.now();
    // فارق مللي ثانية بين حركات نفس العملية يضمن ترتيباً ثابتاً (الاستبدال قبل الاكتساب)
    const entries: LoyaltyEntry[] = specs
      .filter(s => s.points !== 0)
      .map((s, i) => {
        const at = new Date(base + i).toISOString();
        return {
          id: `LY-${base}-${i}-${Math.floor(Math.random() * 1000)}`,
          at,
          customerId,
          customerName: cust.name,
          type: s.type,
          points: s.points,
          refId: s.refId,
          refNumber: s.refNumber,
          note: s.note,
          userName: currentUser?.employeeName || 'غير معروف',
          expiresAt: s.expires && s.points > 0 && cfg.expiryMonths > 0 ? addMonths(at, cfg.expiryMonths) : undefined,
        };
      });
    if (entries.length === 0) return;
    setLoyaltyLedger(prev => {
      const updated = [...entries, ...prev];
      persistChanges({ loyaltyLedger: updated });
      return updated;
    });
  };

  const handleAdjustLoyalty = (customerId: string, delta: number, reason: string) => {
    if (effectiveRole !== 'مدير عام') {
      window.alert('تعديل نقاط الولاء يدوياً متاح للمدير العام فقط.');
      return;
    }
    const cust = customers.find(c => c.id === customerId);
    if (!cust || !delta) return;
    appendLoyalty(customerId, [{ type: 'adjust', points: delta, note: reason, expires: true }]);
    logAudit('loyalty.adjust', `نقاط ${cust.name}: ${delta > 0 ? '+' : ''}${delta} (${reason})`, customerId, delta);
  };

  // رصيد النقاط القابل للاستبدال لكل عميل (يستبعد المنتهي) — يُمرَّر للشاشات بدل الحقل القديم
  const loyaltyAvailable = useMemo(
    () => availableBalances(loyaltyLedger, new Date().toISOString()),
    [loyaltyLedger, loyaltyTick]
  );
  const chequesExposure = useMemo(() => pendingIncomingByCustomer(cheques), [cheques]);
  const customersWithPoints = useMemo(
    () => customers.map(c => ({ ...c, loyaltyPoints: loyaltyAvailable.get(c.id) ?? 0, chequesPending: chequesExposure.get(c.id) ?? 0 })),
    [customers, loyaltyAvailable, chequesExposure]
  );

  useEffect(() => {
    const t = setInterval(() => setLoyaltyTick(x => x + 1), 60 * 60 * 1000);
    return () => clearInterval(t);
  }, []);

  // (1) ترحيل أرصدة النسخة القديمة إلى السجل مرة واحدة (رقم ثابت => لا يتكرر)
  // (2) تسجيل انتهاء صلاحية الدفعات المستحقة (رقم وتاريخ ثابتان => آمن لو اشتغل جهازان معاً)
  useEffect(() => {
    if (!activeTenantId) return;
    const nowISO = new Date().toISOString();
    const have = new Set(loyaltyLedger.map(e => e.customerId));
    const openings: LoyaltyEntry[] = customers
      .filter(c => (c.loyaltyPoints || 0) > 0 && !have.has(c.id))
      .map(c => ({
        id: `LYO-${c.id}`, at: '2000-01-01T00:00:00.000Z', customerId: c.id, customerName: c.name, type: 'opening' as const,
        points: Math.floor(c.loyaltyPoints || 0), note: 'رصيد قبل تفعيل سجل النقاط', userName: 'النظام',
      }));
    const expiries = pendingExpiryEntries([...openings, ...loyaltyLedger], nowISO);
    const known = new Set(loyaltyLedger.map(e => e.id));
    const adds = [...openings, ...expiries].filter(e => !known.has(e.id));
    if (adds.length === 0) return;
    setLoyaltyLedger(prev => {
      const ids = new Set(prev.map(e => e.id));
      const fresh = adds.filter(e => !ids.has(e.id));
      if (fresh.length === 0) return prev;
      const updated = [...fresh, ...prev];
      persistChanges({ loyaltyLedger: updated });
      return updated;
    });
  }, [customers, loyaltyLedger, loyaltyTick, activeTenantId]);

  // ---------- الدفعات والسيريال ----------
  const commitBatches = (updater: (prev: StockBatch[]) => StockBatch[]) =>
    setStockBatches(prev => { const u = updater(prev); persistChanges({ stockBatches: u }); return u; });
  const commitSerials = (updater: (prev: SerialUnit[]) => SerialUnit[]) =>
    setSerialUnits(prev => { const u = updater(prev); persistChanges({ serialUnits: u }); return u; });

  /** عند توريد فاتورة مشتريات: تُنشأ دفعة/وحدات سيريال لكل سطر على صنف مُفعَّل له التتبع. */
  const registerPurchaseTracking = (invoice: PurchaseInvoice, allParts: AutoPart[]) => {
    const newBatches: StockBatch[] = [];
    const newUnits: SerialUnit[] = [];
    const stamp = Date.now();
    invoice.items.forEach((it, idx) => {
      const part = allParts.find(p => (it.partId && p.id === it.partId) || normKey(p.partNumber) === normKey(it.partNumber) || normKey(p.name) === normKey(it.partName));
      if (!part || !part.tracking || part.tracking === 'none') return;
      if (part.tracking === 'batch') {
        const seq = stockBatches.filter(b => b.partId === part.id && b.receivedDate === invoice.date).length + newBatches.filter(b => b.partId === part.id).length + 1;
        newBatches.push({
          id: `B-${stamp}-${idx}`,
          partId: part.id,
          batchNo: it.batchNo?.trim() || autoBatchNo(invoice.date, seq),
          expiryDate: it.expiryDate || undefined,
          receivedDate: invoice.date,
          quantity: it.quantity,
          initialQuantity: it.quantity,
          costPrice: it.costPrice,
          supplierName: invoice.supplierName,
          purchaseInvoiceId: invoice.id,
          purchaseInvoiceNumber: invoice.invoiceNumber,
        });
      } else if (part.tracking === 'serial') {
        const known = new Set(serialUnits.filter(u => u.partId === part.id).map(u => u.serial.trim().toLowerCase()));
        (it.serials || []).forEach((sn, i) => {
          const k = sn.trim().toLowerCase();
          if (!k || known.has(k)) return;     // دفاعي: لا يتكرر السيريال لنفس الصنف
          known.add(k);
          newUnits.push({
            id: `SN-${stamp}-${idx}-${i}`,
            partId: part.id,
            serial: sn.trim(),
            status: 'in_stock',
            receivedDate: invoice.date,
            purchaseInvoiceId: invoice.id,
            purchaseInvoiceNumber: invoice.invoiceNumber,
          });
        });
      }
    });
    if (newBatches.length) commitBatches(prev => [...newBatches, ...prev]);
    if (newUnits.length) commitSerials(prev => [...newUnits, ...prev]);
  };

  /** تطبيق أثر مرتجع (أو حذفه) على الدفعات والسيريال. يرجع الأسطر المحدّثة للفاتورة. */
  const applyReturnTracking = (inv: Invoice, retItems: { lineId?: string; partId?: string; partNumber: string; partName: string; quantity: number; unitPrice?: number; serials?: string[] }[], direction: 1 | -1) => {
    const batchOps: { batchId: string; qty: number }[] = [];
    const toStock = new Set<string>();
    const toSold = new Set<string>();
    const touchedPartIds = new Map<string, string>(); // serial -> partId
    retItems.forEach(r => {
      const it = inv.items.find((x, index) => r.lineId && (x.lineId || `${inv.id}:${index}`) === r.lineId)
        || (r.partId ? inv.items.find(x => x.partId === r.partId && (r.unitPrice === undefined || x.unitPrice === r.unitPrice)) : undefined)
        || inv.items.find(x => x.partNumber === r.partNumber && x.partName === r.partName && (r.unitPrice === undefined || x.unitPrice === r.unitPrice));
      if (!it) return;
      const res = trackReturn(it, r.quantity, r.serials, direction);
      batchOps.push(...res.batchOps);
      res.unitsToStock.forEach(s => { toStock.add(`${it.partId}|${s.trim().toLowerCase()}`); touchedPartIds.set(s, it.partId || ''); });
      res.unitsToSold.forEach(s => { toSold.add(`${it.partId}|${s.trim().toLowerCase()}`); touchedPartIds.set(s, it.partId || ''); });
    });
    if (batchOps.length) commitBatches(prev => applyBatchOps(prev, batchOps, 1));   // الكميات موقّعة: موجب يضيف وسالب يخصم
    if (toStock.size || toSold.size) {
      commitSerials(prev => prev.map(u => {
        const key = `${u.partId}|${u.serial.trim().toLowerCase()}`;
        if (toStock.has(key)) return { ...u, status: 'in_stock' as const, soldInvoiceId: undefined, soldInvoiceNumber: undefined, soldAt: undefined, customerName: undefined, customerPhone: undefined };
        if (toSold.has(key)) return { ...u, status: 'sold' as const, soldInvoiceId: inv.id, soldInvoiceNumber: inv.invoiceNumber, soldAt: inv.date, customerName: inv.customerName, customerPhone: inv.customerPhone };
        return u;
      }));
    }
  };

  /** نفس منطق الإرجاع لكن على مستوى سطر الفاتورة الذي يُحفظ (يستدعى داخل تحديث الحالة النقي). */
  const trackedInvoiceItem = (it: Invoice['items'][number], r: { quantity: number; serials?: string[] } | undefined, direction: 1 | -1) =>
    r && (it.batchAllocations?.length || it.serials?.length) ? trackReturn(it, r.quantity, r.serials, direction).item : it;

  // ---------- إدارة الدفعات والسيريال (يدوي) ----------
  const handleSetTracking = (partId: string, mode: TrackingMode) => {
    const part = parts.find(p => p.id === partId);
    if (!part) return;
    setParts(prev => {
      const updated = prev.map(p => (p.id === partId ? { ...p, tracking: mode === 'none' ? undefined : mode } : p));
      persistChanges({ parts: updated });
      return updated;
    });
    logAudit('stock.adjust', `نمط التتبع لـ ${part.name}: ${TRACKING_LABEL[mode]}`, partId);
  };

  const handleAddBatch = (input: { partId: string; batchNo: string; expiryDate?: string; quantity: number; note?: string }): { ok: boolean; message?: string } => {
    const part = parts.find(p => p.id === input.partId);
    if (!part) return { ok: false, message: 'اختر الصنف' };
    if (!(input.quantity > 0)) return { ok: false, message: 'الكمية يجب أن تكون أكبر من صفر' };
    const mine = stockBatches.filter(b => b.partId === part.id);
    const free = unassignedStock(part.stockQuantity, mine);
    if (input.quantity > free) return { ok: false, message: `المتاح بدون دفعة ${free} فقط (الرصيد الكلي ${part.stockQuantity} موزّع على دفعات)` };
    const today = todayISO();
    const batch: StockBatch = {
      id: `B-${Date.now()}`,
      partId: part.id,
      batchNo: input.batchNo.trim() || autoBatchNo(today, mine.filter(b => b.receivedDate === today).length + 1),
      expiryDate: input.expiryDate || undefined,
      receivedDate: today,
      quantity: input.quantity,
      initialQuantity: input.quantity,
      note: input.note?.trim() || undefined,
    };
    commitBatches(prev => [batch, ...prev]);
    logAudit('batch.create', `دفعة ${batch.batchNo} للصنف ${part.name} بكمية ${batch.quantity}${batch.expiryDate ? ` تنتهي ${batch.expiryDate}` : ''}`, batch.id, batch.quantity);
    return { ok: true };
  };

  const handleWriteOffBatch = (batchId: string, qty: number, reason: string): { ok: boolean; message?: string } => {
    const batch = stockBatches.find(b => b.id === batchId);
    const part = batch ? parts.find(p => p.id === batch.partId) : undefined;
    if (!batch || !part) return { ok: false, message: 'الدفعة غير موجودة' };
    if (!(qty > 0) || qty > batch.quantity) return { ok: false, message: `الكمية يجب أن تكون بين 1 و ${batch.quantity}` };
    if (reason.trim().length < 3) return { ok: false, message: 'اكتب سبب الإعدام / الاستبعاد' };
    commitBatches(prev => applyBatchOps(prev, [{ batchId, qty }], -1));
    const delta = -Math.min(qty, part.stockQuantity);
    setParts(prev => {
      const updated = prev.map(p => (p.id === part.id ? { ...p, stockQuantity: Math.max(0, p.stockQuantity - qty), updatedAt: todayISO() } : p));
      persistChanges({ parts: updated });
      return updated;
    });
    logStockMovements([{ part, qtyDelta: delta, type: 'adjustment', refId: batch.id, refNumber: batch.batchNo }]);
    logAudit('batch.writeoff', `إعدام ${qty} من دفعة ${batch.batchNo} (${part.name}): ${reason.trim()}`, batch.id, qty);
    return { ok: true };
  };

  const handleRegisterSerials = (partId: string, serials: string[]): { ok: boolean; message?: string } => {
    const part = parts.find(p => p.id === partId);
    if (!part) return { ok: false, message: 'اختر الصنف' };
    if (serials.length === 0) return { ok: false, message: 'اكتب رقماً تسلسلياً واحداً على الأقل' };
    const v = validateSerialIntake(serials, serials.length, partId, serialUnits);
    if (v.error === 'DUPLICATE_IN_LIST') return { ok: false, message: `الرقم ${v.detail} مكرر في القائمة` };
    if (v.error === 'ALREADY_EXISTS') return { ok: false, message: `الرقم ${v.detail} مسجّل بالفعل لهذا الصنف` };
    const free = Math.max(0, part.stockQuantity - inStockUnits(serialUnits, partId).length);
    if (serials.length > free) return { ok: false, message: `المتاح تسجيله ${free} فقط (رصيد الصنف ${part.stockQuantity} منها ${inStockUnits(serialUnits, partId).length} مسجّلة)` };
    const today = todayISO();
    const stamp = Date.now();
    const units: SerialUnit[] = serials.map((s, i) => ({ id: `SN-${stamp}-${i}`, partId, serial: s.trim(), status: 'in_stock', receivedDate: today }));
    commitSerials(prev => [...units, ...prev]);
    logAudit('serial.register', `تسجيل ${units.length} رقم تسلسلي للصنف ${part.name}`, partId, units.length);
    return { ok: true };
  };

  const handleScrapSerial = (unitId: string, reason: string): { ok: boolean; message?: string } => {
    const unit = serialUnits.find(u => u.id === unitId);
    const part = unit ? parts.find(p => p.id === unit.partId) : undefined;
    if (!unit || !part) return { ok: false, message: 'الوحدة غير موجودة' };
    if (unit.status !== 'in_stock') return { ok: false, message: 'لا يمكن استبعاد إلا وحدة موجودة بالمخزن' };
    if (reason.trim().length < 3) return { ok: false, message: 'اكتب سبب الاستبعاد' };
    commitSerials(prev => prev.map(u => (u.id === unitId ? { ...u, status: 'scrapped' as const, note: reason.trim() } : u)));
    setParts(prev => {
      const updated = prev.map(p => (p.id === part.id ? { ...p, stockQuantity: Math.max(0, p.stockQuantity - 1), updatedAt: todayISO() } : p));
      persistChanges({ parts: updated });
      return updated;
    });
    logStockMovements([{ part, qtyDelta: -Math.min(1, part.stockQuantity), type: 'adjustment', refId: unit.id, refNumber: unit.serial }]);
    logAudit('serial.scrap', `استبعاد السيريال ${unit.serial} (${part.name}): ${reason.trim()}`, unit.id, 1);
    return { ok: true };
  };

  // ---------- الشيكات ----------
  // يطبّق أثر الشيك على حساب العميل/المورد. التسجيل يخصم من الحساب، والارتداد/الإلغاء يعيده كما كان.
  const applyChequeEffectToParty = (cheque: Cheque, effect: ChequeEffect, isRegistration: boolean) => {
    if (cheque.partyType === 'customer' && effect.customerBalanceDelta) {
      setCustomers(prev => {
        const updated = prev.map(c => (c.id === cheque.partyId ? { ...c, balance: c.balance + effect.customerBalanceDelta } : c));
        persistChanges({ customers: updated });
        return updated;
      });
    }
    if (effect.supplier) {
      const sp = effect.supplier;
      setSuppliers(prev => {
        const updated = prev.map(s => {
          if (s.id !== cheque.partyId) return s;
          const debt = s.deferredDebt ?? s.balance ?? 0;
          const newDebt = Math.max(0, debt + sp.debtDelta);
          return {
            ...s,
            balance: newDebt,
            deferredDebt: newDebt,
            storeCredit: Math.max(0, (s.storeCredit || 0) + sp.creditDelta),
            totalPaid: Math.max(0, (s.totalPaid || 0) + sp.paidDelta),
            ...(isRegistration ? { lastPaymentDate: todayISO() } : {}),
          };
        });
        persistChanges({ suppliers: updated });
        return updated;
      });
    }
  };

  const handleAddCheque = (input: NewChequeInput): { ok: boolean; error?: ChequeError } => {
    const err = validateCheque(
      { number: input.number, amount: input.amount, dueDate: input.dueDate, partyId: input.partyId, bankName: input.bankName, direction: input.direction },
      cheques
    );
    if (err) return { ok: false, error: err };
    const isIncoming = input.direction === 'incoming';
    const party = isIncoming ? customers.find(c => c.id === input.partyId) : suppliers.find(s => s.id === input.partyId);
    if (!party) return { ok: false, error: 'PARTY_REQUIRED' };
    const { effect, applied } = registrationEffect(input.direction, input.amount, party as { balance: number; deferredDebt?: number });
    const nowISO = new Date().toISOString();
    const by = currentUser?.employeeName || 'غير معروف';
    const cheque: Cheque = {
      id: `CHQ-${Date.now()}`,
      number: input.number,
      direction: input.direction,
      status: initialStatus(input.direction),
      amount: input.amount,
      bankName: input.bankName,
      dueDate: input.dueDate,
      receivedDate: input.receivedDate || todayISO(),
      partyType: isIncoming ? 'customer' : 'supplier',
      partyId: input.partyId,
      partyName: party.name,
      drawerName: input.drawerName,
      notes: input.notes,
      createdBy: by,
      createdAt: nowISO,
      ...applied,
      history: [{ at: nowISO, status: initialStatus(input.direction), by, note: 'تسجيل الشيك' }],
    };
    if (!postAccountingDocument('cheque.register', cheque)) return { ok: false };
    applyChequeEffectToParty(cheque, effect, true);
    setCheques(prev => {
      const updated = [cheque, ...prev];
      persistChanges({ cheques: updated });
      return updated;
    });
    logAudit('cheque.create', `تسجيل شيك ${isIncoming ? 'وارد' : 'صادر'} رقم ${cheque.number} بمبلغ ${cheque.amount} (${party.name})`, cheque.id, cheque.amount);
    return { ok: true };
  };

  const handleChequeAction = (id: string, action: ChequeAction, note?: string, bankAccountId?: string): { ok: boolean; message?: string } => {
    const cur = cheques.find(c => c.id === id);
    if (!cur) return { ok: false, message: 'الشيك غير موجود' };
    const by = currentUser?.employeeName || 'غير معروف';
    const updated = applyAction(cur, action, by, new Date().toISOString(), note);
    if (!updated) return { ok: false, message: 'هذا الإجراء غير مسموح في حالة الشيك الحالية (ربما تغيّرت من جهاز آخر)' };
    const effect = actionEffect(cur, action);
    let nextBankEntries = bankLedgerEntries;
    if (action === 'clear') {
      if (!bankAccountId) return { ok: false, message: 'يجب تحديد الحساب البنكي الذي تم فيه التحصيل أو الصرف.' };
      const posting = createChequeBankEntry({
        chequeId: cur.id,
        bankAccountId,
        direction: cur.direction,
        amount: cur.amount,
        date: todayISO(),
        reference: cur.number,
        description: `${cur.direction === 'incoming' ? 'تحصيل شيك وارد' : 'صرف شيك صادر'} رقم ${cur.number} — ${cur.partyName}`,
      }, bankAccounts, bankLedgerEntries);
      if (posting.error || !posting.entry) {
        const messages: Record<string, string> = {
          CHEQUE_BANK_REQUIRED: 'الحساب البنكي غير موجود.',
          CHEQUE_BANK_INACTIVE: 'الحساب البنكي المحدد موقوف.',
          CHEQUE_BANK_DUPLICATE: 'تم ترحيل هذا الشيك إلى البنك من قبل.',
          CHEQUE_AMOUNT_INVALID: 'قيمة الشيك غير صالحة.',
          CHEQUE_DATE_INVALID: 'تاريخ ترحيل الشيك غير صالح.',
        };
        return { ok: false, message: messages[posting.error || ''] || 'تعذّر ترحيل الشيك إلى البنك.' };
      }
      nextBankEntries = [posting.entry, ...bankLedgerEntries];
    }
    const isPostClearBounce = action === 'bounce' && (cur.status === 'محصّل' || cur.status === 'مصروف');
    if (isPostClearBounce) {
      const reversal = createChequeBankReversalEntry({
        chequeId: cur.id,
        date: todayISO(),
        reference: cur.number,
        description: `عكس حركة شيك مرتد رقم ${cur.number} — ${cur.partyName}`,
      }, bankLedgerEntries);
      if (reversal.error || !reversal.entry) {
        return { ok: false, message: reversal.error === 'CHEQUE_BANK_DUPLICATE'
          ? 'تم عكس حركة هذا الشيك البنكية من قبل.'
          : 'تعذّر العثور على حركة البنك الأصلية لعكسها.' };
      }
      nextBankEntries = [reversal.entry, ...bankLedgerEntries];
    }
    const updatedCheque = action === 'clear' ? { ...updated, clearedBankAccountId: bankAccountId } : updated;
    if (action === 'clear' || action === 'bounce' || action === 'cancel') {
      const eventId = cur.id + ':' + action + ':' + cur.status + ':' + updatedCheque.status;
      if (!postAccountingDocument('cheque.lifecycle', updatedCheque, {
        chequeLifecycle: { action, previousStatus: cur.status, eventId, eventDate: todayISO() },
      })) return { ok: false, message: 'تعذر ترحيل أثر الشيك محاسبياً؛ لم يتم اعتماد الإجراء.' };
    }
    applyChequeEffectToParty(cur, effect, false);
    if (action === 'clear' || isPostClearBounce) {
      setBankLedgerEntries(nextBankEntries);
      persistChanges({ bankLedgerEntries: nextBankEntries });
    }
    if (effect.treasury) {
      const t = effect.treasury;
      const tx: TreasuryTransaction = {
        id: `TX-CHQ-${Date.now()}`,
        txNumber: uniqueTransactionNumber('TX-Q'),
        date: todayISO(),
        time: new Date().toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' }),
        type: t.type,
        category: t.category,
        amount: t.amount,
        paymentMethod: CHEQUE_PAYMENT_METHOD,
        balanceAfter: treasuryBalance + (t.type === 'قبض' ? t.amount : -t.amount),
        referenceId: cur.id,
        description: `${cur.direction === 'incoming' ? 'تحصيل شيك' : 'صرف شيك'} رقم ${cur.number} (${cur.partyName})`,
        recordedBy: by,
      };
      setTreasury(prev => {
        const list = [tx, ...prev];
        persistChanges({ treasuryTransactions: list });
        return list;
      });
    }
    setCheques(prev => {
      const list = prev.map(c => (c.id === id ? updatedCheque : c));
      persistChanges({ cheques: list });
      return list;
    });
    const label = action === 'clear' ? chequeClearLabel(cur.direction) : CHEQUE_ACTION_LABEL[action];
    logAudit('cheque.action', `${label}: شيك ${cur.number} (${cur.partyName}) ${cur.amount} ج.م`, cur.id, cur.amount);
    return { ok: true, message: `${label} — شيك ${cur.number}` };
  };

  // ---------- المخازن والفروع ----------
  // المخزن الرئيسي مشتق (الإجمالي - باقي المخازن)، فنحرّك فقط أرصدة المخازن غير الرئيسية.
  const shiftWarehouseStock = (
    warehouseId: string | undefined,
    rows: { partId?: string; partNumber?: string; qty: number }[],
    sign: 1 | -1
  ) => {
    if (normalizeWarehouseId(warehouseId) === MAIN_WAREHOUSE_ID) return;
    const lines = rows
      .map(r => ({ partId: r.partId || parts.find(p => p.partNumber === r.partNumber)?.id || '', qty: r.qty }))
      .filter(l => l.partId && l.qty > 0);
    if (lines.length === 0) return;
    setStockLevels(prev => {
      const updated = adjustLevels(prev, warehouseId, lines, sign);
      persistChanges({ stockLevels: updated });
      return updated;
    });
  };

  const handleSaveWarehouse = (w: Warehouse) => {
    if (!canUseInventoryFeature) return;
    setWarehouses(prev => {
      const updated = prev.some(x => x.id === w.id) ? prev.map(x => (x.id === w.id ? w : x)) : [...prev, w];
      persistChanges({ warehouses: updated });
      return updated;
    });
  };

  const handleCreateTransfer = (input: {
    fromWarehouseId: string; toWarehouseId: string; items: { partId: string; quantity: number }[]; note?: string;
  }): { ok: boolean; message?: string } => {
    if (!canUseInventoryFeature) return { ok: false, message: 'ميزة المخزون والجرد غير مفعّلة لهذا المحل.' };
    const lines = input.items.map(i => ({ partId: i.partId, qty: i.quantity }));
    try {
      validateTransfer(input.fromWarehouseId, input.toWarehouseId, lines, parts, stockLevels);
    } catch (e) {
      const code = e instanceof TransferError ? e.code : 'UNKNOWN';
      const messages: Record<string, string> = {
        EMPTY: 'أضف صنفاً واحداً على الأقل',
        SAME_WAREHOUSE: 'المخزن المحوَّل منه والمحوَّل إليه متطابقان',
        INVALID_QTY: 'الكمية يجب أن تكون عدداً صحيحاً أكبر من صفر',
        INSUFFICIENT_STOCK: 'الكمية المطلوبة أكبر من رصيد المخزن المحوَّل منه لأحد الأصناف',
      };
      return { ok: false, message: messages[code] || 'تعذّر تنفيذ التحويل' };
    }
    const nextLevels = applyTransfer(stockLevels, input.fromWarehouseId, input.toWarehouseId, lines);
    setStockLevels(nextLevels);
    persistChanges({ stockLevels: nextLevels });

    const now = new Date();
    const transfer: StockTransfer = {
      id: `TRF-${Date.now()}`,
      transferNumber: `TRF-${String(stockTransfers.length + 1).padStart(4, '0')}`,
      date: todayISO(),
      time: now.toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' }),
      fromWarehouseId: normalizeWarehouseId(input.fromWarehouseId),
      toWarehouseId: normalizeWarehouseId(input.toWarehouseId),
      items: input.items.map(i => {
        const part = parts.find(p => p.id === i.partId);
        return { partId: i.partId, partNumber: part?.partNumber || '', partName: part?.name || '', quantity: i.quantity };
      }),
      note: input.note?.trim() || undefined,
      createdBy: currentUser?.employeeName || 'غير معروف',
    };
    setStockTransfers(prev => {
      const updated = [transfer, ...prev];
      persistChanges({ stockTransfers: updated });
      return updated;
    });
    logAudit('stock.transfer', `تحويل مخزني ${transfer.transferNumber} (${input.items.length} صنف)`, transfer.id);
    return { ok: true, message: transfer.transferNumber };
  };

  const handleCreateInvoice = (invoice: Invoice): boolean => {
    const initialPayments: InvoicePayment[] = invoice.payments?.length
      ? invoice.payments
      : [{ method: invoice.paymentMethod, amount: invoice.grandTotal }];
    const posBankEntries: BankLedgerEntry[] = [];
    for (let index = 0; index < initialPayments.length; index++) {
      const payment = initialPayments[index];
      if (!requiresDirectBankAccount(String(payment.method))) continue;
      const posting = createBankMovementEntry({
        id: `pos-payment:${invoice.id}:${index}`, batchId: invoice.id,
        bankAccountId: payment.bankAccountId || '', direction: 'in', amount: payment.amount,
        date: invoice.date, reference: invoice.invoiceNumber,
        description: `تحصيل InstaPay إلى البنك — فاتورة ${invoice.invoiceNumber}`,
      }, bankAccounts, [...posBankEntries, ...bankLedgerEntries]);
      if (posting.error || !posting.entry) {
        window.alert('لا يمكن اعتماد الفاتورة: اختر حساباً بنكياً نشطاً لكل دفعة InstaPay البنكية.');
        return false;
      }
      posBankEntries.push(posting.entry);
    }
    const initialCreditAmount = initialPayments
      .filter(payment => isCreditPayment(String(payment.method)))
      .reduce((total, payment) => total + payment.amount, 0);
    if (initialCreditAmount > 0 && (!invoice.customerId || !customers.some(customer => customer.id === invoice.customerId))) {
      window.alert('البيع الآجل يتطلب اختيار عميل مسجل. إذا كان العميل جديداً، أضفه أولاً مع رقم هاتف صحيح ثم اختره في الفاتورة.');
      return false;
    }
    const duplicateNumber = invoices.find(existing => existing.invoiceNumber === invoice.invoiceNumber && existing.id !== invoice.id);
    if (duplicateNumber) {
      window.alert(`رقم الفاتورة ${invoice.invoiceNumber} مستخدم بالفعل على جهاز آخر. حدّث الترقيم وحاول مرة أخرى.`);
      return false;
    }
    // إلزام الوردية: لا بيع بدون وردية مفتوحة (لو الإعداد مفعّل) حتى يكون الدرج محسوباً
    if (settings.requireShiftForSales && !findOpenShift(shifts)) {
      window.alert('لازم تفتح وردية الأول (وتعدّ كاش الدرج) قبل ما تبيع.');
      setCurrentTab('shifts');
      return false;
    }
    // نقاط الولاء: إعادة التحقق من الرصيد على أحدث بيانات (قد يكون جهاز آخر استبدلها)
    const loyaltyCfg = resolveLoyalty(settings.loyalty);
    const loyaltyCustomer = invoice.customerId ? customers.find(c => c.id === invoice.customerId) : undefined;
    const redeemedPts = invoice.loyaltyRedeemedPoints || 0;
    const liveAvailable = invoice.customerId ? (availableBalances(loyaltyLedger, new Date().toISOString()).get(invoice.customerId) ?? 0) : 0;
    if (redeemedPts > 0 && (!loyaltyCfg.enabled || !loyaltyCustomer || liveAvailable < redeemedPts)) {
      window.alert('تعذّر إتمام البيع: رصيد نقاط الولاء للعميل لا يكفي لهذا الاستبدال (ربما استُخدمت النقاط من جهاز آخر).');
      return false;
    }
    const earnedPts = loyaltyCfg.enabled && loyaltyCustomer ? earnedPoints(invoice.grandTotal, loyaltyCfg.egpPerPoint) : 0;

    // 1) تجهيز السطور بمعرّف الصنف (المطابقة بالمعرّف أولاً، ثم رقم القطعة للفواتير القديمة)
    const lines = invoice.items.map(item => {
      const part = (item.partId && parts.find(p => p.id === item.partId))
        || parts.find(p => p.partNumber === item.partNumber);
      return { item, part, partId: part?.id ?? '' };
    });

    // 2) إعادة التحقق من الرصيد على أحدث بيانات (قد يكون جهاز آخر باع في الأثناء)
    let nextParts: AutoPart[];
    try {
      if (lines.some(l => !l.part)) throw new SaleError('INVALID_QTY');
      // الرصيد المتاح في مخزن البيع (قد يكون أقل من إجمالي الرصيد لو جزء منه في فرع آخر)
      const needByPart = new Map<string, number>();
      lines.forEach(l => needByPart.set(l.partId, (needByPart.get(l.partId) ?? 0) + l.item.quantity));
      for (const [pid, qty] of needByPart) {
        const total = parts.find(p => p.id === pid)?.stockQuantity ?? 0;
        const available = availableIn(total, stockLevels, pid, invoice.warehouseId);
        if (qty > available) throw new SaleError('OUT_OF_STOCK', { partId: pid, requested: qty, available });
      }
      nextParts = deductStock<AutoPart>(
        parts,
        lines.map(l => ({ partId: l.partId, qty: l.item.quantity, unitPrice: l.item.unitPrice, unitCost: l.item.costPrice ?? 0 }))
      ).map(p => (lines.some(l => l.partId === p.id) ? { ...p, updatedAt: todayISO() } : p));
    } catch (e) {
      const code = e instanceof SaleError ? e.code : 'INVALID_QTY';
      window.alert(`تعذّر إتمام البيع: ${SALE_ERROR_MESSAGES[code] || code}`);
      return false;
    }

    // 2ب) تتبع الدفعات والسيريال: يرفض البيع لو الصالح غير كافٍ أو السيريال غير متاح
    const trackedExtras: Record<number, { batchAllocations?: import('./utils/trackingLogic').BatchAllocation[]; serials?: string[] }> = {};
    const batchOpsAll: { batchId: string; qty: number }[] = [];
    const soldSerialKeys = new Set<string>();
    {
      let workingBatches = stockBatches;
      let workingUnits = serialUnits;
      for (let i = 0; i < lines.length; i++) {
        const { item, part } = lines[i];
        if (!part || !part.tracking || part.tracking === 'none') continue;
        if (part.tracking === 'batch') {
          const res = allocateFefo(workingBatches.filter(b => b.partId === part.id), item.quantity, part.stockQuantity, todayISO());
          if (!res.ok) {
            window.alert(`تعذّر إتمام البيع: «${part.name}» — الكمية الصالحة غير كافية${res.expiredQty > 0 ? ` (يوجد ${res.expiredQty} منتهية الصلاحية ولا تُباع، استبعدها من شاشة الدفعات)` : ''}.`);
            return false;
          }
          const ops = res.allocations.map(a => ({ batchId: a.batchId, qty: a.qty }));
          workingBatches = applyBatchOps(workingBatches, ops, -1);
          batchOpsAll.push(...ops);
          trackedExtras[i] = { batchAllocations: res.allocations };
        } else {
          const v = validateSerialSale(item.serials, item.quantity, part.id, workingUnits);
          if (v.error) {
            const why = v.error === 'COUNT_MISMATCH' ? `اختر ${item.quantity} رقم تسلسلي (المختار ${item.serials?.length ?? 0})`
              : v.error === 'DUPLICATE_IN_LIST' ? `الرقم ${v.detail} مكرر في الاختيار`
              : `الرقم التسلسلي ${v.detail} غير متاح بالمخزن لهذا الصنف`;
            window.alert(`تعذّر إتمام البيع: «${part.name}» — ${why}.`);
            return false;
          }
          v.units.forEach(u => soldSerialKeys.add(u.id));
          workingUnits = workingUnits.map(u => (soldSerialKeys.has(u.id) ? { ...u, status: 'sold' as const } : u));
          trackedExtras[i] = { serials: (item.serials || []).map(s => s.trim()) };
        }
      }
    }

    // 3) حفظ الفاتورة (بعد إضافة partId لكل سطر)
    const finalInvoice: Invoice = {
      ...invoice,
      items: invoice.items.map((it, i) => ({ ...it, partId: lines[i].partId, ...(trackedExtras[i] || {}) })),
      loyaltyEarned: earnedPts > 0 ? earnedPts : undefined,
    };
    if (!postAccountingDocument('sales.invoice', finalInvoice)) return false;
    appendLoyalty(finalInvoice.customerId, [
      { type: 'redeem', points: -redeemedPts, refId: finalInvoice.id, refNumber: finalInvoice.invoiceNumber },
      { type: 'earn', points: earnedPts, refId: finalInvoice.id, refNumber: finalInvoice.invoiceNumber, expires: true },
    ]);
    setInvoices(prev => {
      const updated = [finalInvoice, ...prev];
      persistChanges({ invoices: updated });
      return updated;
    });

    if (batchOpsAll.length) commitBatches(prev => applyBatchOps(prev, batchOpsAll, -1));
    if (soldSerialKeys.size) {
      commitSerials(prev => prev.map(u => (soldSerialKeys.has(u.id)
        ? { ...u, status: 'sold' as const, soldInvoiceId: finalInvoice.id, soldInvoiceNumber: finalInvoice.invoiceNumber, soldAt: finalInvoice.date, customerName: finalInvoice.customerName, customerPhone: finalInvoice.customerPhone }
        : u)));
    }

    // 4) المخزن + دفتر الحركات
    setParts(nextParts);
    persistChanges({ parts: nextParts });
    shiftWarehouseStock(finalInvoice.warehouseId, lines.map(l => ({ partId: l.partId, qty: l.item.quantity })), -1);
    logStockMovements(lines.map(l => ({
      part: l.part!, qtyDelta: -l.item.quantity, type: 'sale' as const, refId: finalInvoice.id, refNumber: finalInvoice.invoiceNumber,
    })));

    // 5) المدفوعات: كل طريقة دفع في حسابها بالخزنة، والآجل على حساب العميل
    const payments: InvoicePayment[] = initialPayments;
    const creditAmount = initialCreditAmount;

    if (creditAmount > 0 && finalInvoice.customerId) {
      setCustomers(prev => {
        const updated = prev.map(customer => customer.id === finalInvoice.customerId
          ? { ...customer, balance: customer.balance + creditAmount }
          : customer);
        persistChanges({ customers: updated });
        return updated;
      });
    }

    const cashPayments = payments.filter(p => !isCreditPayment(String(p.method)) && p.amount > 0);
    if (cashPayments.length > 0) {
      let running = treasuryBalance;
      const txs: TreasuryTransaction[] = cashPayments.map((p, i) => {
        running += p.amount;
        return {
          id: `TX-SALE-${Date.now()}-${i}`,
          txNumber: uniqueTransactionNumber('TX'),
          date: finalInvoice.date,
          time: finalInvoice.time || new Date().toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' }),
          type: 'قبض' as const,
          category: 'مبيعات كاشير (فواتير بيع)' as const,
          amount: p.amount,
          paymentMethod: String(p.method),
          bankAccountId: requiresDirectBankAccount(String(p.method)) ? p.bankAccountId : undefined,
          balanceAfter: running,
          referenceId: finalInvoice.id,
          description: `مبيعات فاتورة #${finalInvoice.invoiceNumber} - عميل: ${finalInvoice.customerName}`,
          recordedBy: currentUser?.employeeName || 'الكاشير',
        };
      });
      setTreasury(prev => {
        const updated = [...txs.reverse(), ...prev];
        persistChanges({ treasuryTransactions: updated });
        return updated;
      });
    }
    if (posBankEntries.length) {
      const nextBankEntries = [...posBankEntries, ...bankLedgerEntries];
      setBankLedgerEntries(nextBankEntries);
      persistChanges({ bankLedgerEntries: nextBankEntries });
    }

    // 6) تدقيق: من باع، وهل في سعر معدّل أو خصم
    logAudit('invoice.create', `فاتورة ${finalInvoice.invoiceNumber} - ${finalInvoice.customerName}`, finalInvoice.id, finalInvoice.grandTotal);
    if ((finalInvoice.discount || 0) > 0) {
      logAudit('invoice.discount', `خصم ${finalInvoice.discount} ج.م على فاتورة ${finalInvoice.invoiceNumber}`, finalInvoice.id, finalInvoice.discount);
    }
    finalInvoice.items.forEach(it => {
      const original = parts.find(p => p.id === it.partId)?.salePrice;
      if (original !== undefined && it.unitPrice !== original) {
        logAudit('invoice.price_override', `سعر ${it.partName}: ${original} ← ${it.unitPrice} (فاتورة ${finalInvoice.invoiceNumber})`, finalInvoice.id, it.unitPrice - original);
      }
    });

    // Clear cart on completion
    setCart([]);
    return true;
  };

  // إلغاء فاتورة بيع (Void): لا تُحذف الفاتورة (يبقى الترقيم متصلاً)، وتُعكس آثارها:
  // المخزون (المتبقي بعد أي مرتجع سابق) + الخزنة + حساب العميل الآجل. يتطلب سبباً وموافقة مدير.
  const handleVoidInvoice = (invoiceId: string, reason: string, approvedBy: string): boolean => {
    const inv = invoices.find(i => i.id === invoiceId);
    if (!inv || inv.status === 'ملغاة') return false;
    const cleanReason = reason.trim();
    if (cleanReason.length < 3) return false;

    const payments: InvoicePayment[] = inv.payments && inv.payments.length > 0
      ? inv.payments
      : [{ method: inv.paymentMethod, amount: inv.grandTotal }];
    // خطة العكس (دالة نقية مُختبرة): المرتجع السابق رُدّت قيمته وقته، فنعكس المتبقي فقط
    const plan = computeVoidPlan({
      grandTotal: inv.grandTotal,
      returnedAmount: inv.returnedAmount,
      items: inv.items,
      payments: payments.map(p => ({ method: String(p.method), amount: p.amount })),
      priorRefunds: salesReturns.filter(ret => ret.invoiceId === inv.id).map(ret => ({
        refundMethod: ret.refundMethod,
        totalRefundAmount: ret.totalRefundAmount,
      })),
    });
    const voidedAt = new Date().toISOString();
    const voidedBy = currentUser?.employeeName || 'غير معروف';
    const voidedInvoice: Invoice = {
      ...inv, status: 'ملغاة', voidedAt, voidedBy,
      voidApprovedBy: approvedBy, voidReason: cleanReason,
    };
    if (!postAccountingDocument('sales.invoice-void', voidedInvoice, { voidPlan: plan })) return false;
    const fraction = plan.fraction;
    // عكس الولاء: تُسحب النقاط المتبقية من الفاتورة وتُرد النقاط المستبدلة
    appendLoyalty(inv.customerId, [
      { type: 'reverse_earn', points: -loyaltyAfterReturn(inv.loyaltyEarned || 0, inv.grandTotal, inv.returnedAmount || 0), refId: inv.id, refNumber: inv.invoiceNumber, note: cleanReason },
      { type: 'reverse_redeem', points: inv.loyaltyRedeemedPoints || 0, refId: inv.id, refNumber: inv.invoiceNumber, note: cleanReason, expires: true },
    ]);

    // استرجاع الدفعات والسيريال لكل ما لم يرجع بمرتجع سابق
    applyReturnTracking(
      inv,
      inv.items
        .filter(it => it.batchAllocations?.length || it.serials?.length)
        .map(it => ({ partNumber: it.partNumber, partName: it.partName, quantity: it.quantity - (it.returnedQuantity || 0) }))
        .filter(r => r.quantity > 0),
      1
    );

    // 1) المخزون: إعادة الكميات المتبقية
    const moves: Parameters<typeof logStockMovements>[0] = [];
    const nextParts = parts.map(part => {
      const qty = plan.restock
        .filter(r => (r.partId ? r.partId === part.id : r.partNumber === part.partNumber))
        .reduce((sum, r) => sum + r.qty, 0);
      if (qty <= 0) return part;
      moves.push({ part, qtyDelta: qty, type: 'sale_void', refId: inv.id, refNumber: inv.invoiceNumber });
      return { ...part, stockQuantity: part.stockQuantity + qty, updatedAt: todayISO() };
    });
    setParts(nextParts);
    persistChanges({ parts: nextParts });
    shiftWarehouseStock(inv.warehouseId, plan.restock.map(r => ({ partId: r.partId, partNumber: r.partNumber, qty: r.qty })), 1);
    logStockMovements(moves);

    // 2) الفاتورة
    setInvoices(prev => {
      const updated = prev.map(i => i.id === invoiceId ? {
        ...i,
        status: 'ملغاة' as const,
        voidedAt,
        voidedBy,
        voidApprovedBy: approvedBy,
        voidReason: cleanReason,
      } : i);
      persistChanges({ invoices: updated });
      return updated;
    });

    // 3) المدفوعات: رد كل طريقة دفع من حسابها، وتخفيض مديونية العميل الآجل
    const creditAmount = plan.creditAmount;

    if (creditAmount > 0) {
      setCustomers(prev => {
        const updated = inv.customerId
          ? prev.map(customer => customer.id === inv.customerId
              ? { ...customer, balance: Math.max(0, customer.balance - creditAmount) }
              : customer)
          : prev;
        persistChanges({ customers: updated });
        return updated;
      });
    }

    const refunds = plan.refunds;
    if (refunds.length > 0) {
      let running = treasuryBalance;
      const txs: TreasuryTransaction[] = refunds.map((r, i) => {
        running -= r.amount;
        return {
          id: `TX-VOID-${Date.now()}-${i}`,
          txNumber: uniqueTransactionNumber('TX-V'),
          date: todayISO(),
          time: new Date().toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' }),
          type: 'صرف' as const,
          category: 'إلغاء فاتورة بيع (رد للخزنة)' as const,
          amount: r.amount,
          paymentMethod: r.method,
          balanceAfter: running,
          referenceId: inv.id,
          description: `إلغاء فاتورة #${inv.invoiceNumber} - ${cleanReason}`,
          recordedBy: currentUser?.employeeName || 'الكاشير',
        };
      });
      setTreasury(prev => {
        const updated = [...txs.reverse(), ...prev];
        persistChanges({ treasuryTransactions: updated });
        return updated;
      });
    }

    logAudit('invoice.void', `إلغاء فاتورة ${inv.invoiceNumber} — السبب: ${cleanReason} — بموافقة: ${approvedBy}`, inv.id, inv.grandTotal * fraction);
    return true;
  };

  // Handlers for Sales Returns
  const handleAddSalesReturn = (rawReturn: SalesReturn) => {
    // تثبيت السيريالات المرتجعة فعلياً داخل سجل المرتجع (المختارة من الشاشة أو تلقائياً)
    const origInv = invoices.find(i => i.id === rawReturn.invoiceId);
    if (origInv?.status === 'ملغاة') {
      window.alert('لا يمكن إنشاء مرتجع لفاتورة ملغاة.');
      return;
    }
    const salesReturn: SalesReturn = origInv
      ? {
          ...rawReturn,
          customerId: rawReturn.customerId || origInv.customerId,
          items: rawReturn.items.map(r => {
            const index = origInv.items.findIndex((x, i) => r.lineId && (x.lineId || `${origInv.id}:${i}`) === r.lineId);
            const byPartId = r.partId ? origInv.items.findIndex(x => x.partId === r.partId && x.unitPrice === r.unitPrice) : -1;
            const fallback = origInv.items.findIndex(x => x.partNumber === r.partNumber && x.partName === r.partName && x.unitPrice === r.unitPrice && (x.quantity - (x.returnedQuantity || 0)) >= r.quantity);
            const lineIndex = index >= 0 ? index : byPartId >= 0 ? byPartId : fallback;
            const it = lineIndex >= 0 ? origInv.items[lineIndex] : undefined;
            if (!it) return r;
            const lineId = it.lineId || `${origInv.id}:${lineIndex}`;
            const enriched = { ...r, lineId, partId: r.partId || it.partId };
            if (!it.serials?.length) return enriched;
            return { ...enriched, serials: trackReturn(it, r.quantity, r.serials, 1).unitsToStock };
          }),
        }
      : rawReturn;
    if (!origInv || !postAccountingDocument('sales.return', salesReturn, { originalInvoice: origInv })) return;
    if (origInv) applyReturnTracking(origInv, salesReturn.items, 1);
    setSalesReturns(prev => {
      const updated = [salesReturn, ...prev];
      persistChanges({ salesReturns: updated });
      return updated;
    });

    // خصم قيمة المرتجع من الفاتورة الأصلية وتحديث حالتها
    setInvoices(prev => {
      const updated = prev.map(inv => {
        if (inv.id !== salesReturn.invoiceId) return inv;
        const items = inv.items.map((it, index) => {
          const lineId = it.lineId || `${inv.id}:${index}`;
          const r = salesReturn.items.find(i => i.lineId === lineId)
            || (it.partId ? salesReturn.items.find(i => i.partId === it.partId && i.unitPrice === it.unitPrice) : undefined);
          return r
            ? { ...trackedInvoiceItem({ ...it, lineId }, r, 1), lineId, returnedQuantity: (it.returnedQuantity || 0) + r.quantity }
            : { ...it, lineId };
        });
        const allReturned = items.every(it => (it.returnedQuantity || 0) >= it.quantity);
        return {
          ...inv,
          items,
          returnedAmount: (inv.returnedAmount || 0) + salesReturn.totalRefundAmount,
          status: allReturned ? 'مرتجع كلي' as const : 'مرتجع جزئي' as const,
        };
      });
      persistChanges({ invoices: updated });
      return updated;
    });

    // Restock parts if returned
    if (salesReturn.items && salesReturn.items.length > 0) {
      const moves: Parameters<typeof logStockMovements>[0] = [];
      const qtyByPartId = new Map<string, number>();
      salesReturn.items.forEach(item => {
        let partId = item.partId;
        if (!partId) {
          const matches = parts.filter(p => p.partNumber === item.partNumber && p.name === item.partName);
          if (matches.length === 1) partId = matches[0].id;
        }
        if (partId) qtyByPartId.set(partId, (qtyByPartId.get(partId) || 0) + item.quantity);
      });
      const updated = parts.map(part => {
        const qty = qtyByPartId.get(part.id) || 0;
        if (qty <= 0) return part;
        moves.push({ part, qtyDelta: qty, type: 'sales_return', refId: salesReturn.id, refNumber: salesReturn.returnNumber });
        return { ...part, stockQuantity: part.stockQuantity + qty, updatedAt: todayISO() };
      });
      setParts(updated);
      persistChanges({ parts: updated });
      logStockMovements(moves);
    }
    shiftWarehouseStock(invoices.find(i => i.id === salesReturn.invoiceId)?.warehouseId,
      (salesReturn.items || []).map(i => ({ partId: i.partId, partNumber: i.partNumber, qty: i.quantity })), 1);
    {
      const inv = invoices.find(i => i.id === salesReturn.invoiceId);
      if (inv) {
        const before = loyaltyAfterReturn(inv.loyaltyEarned || 0, inv.grandTotal, inv.returnedAmount || 0);
        const after = loyaltyAfterReturn(inv.loyaltyEarned || 0, inv.grandTotal, (inv.returnedAmount || 0) + salesReturn.totalRefundAmount);
        appendLoyalty(inv.customerId, [{ type: 'return', points: -(before - after), refId: salesReturn.id, refNumber: salesReturn.returnNumber }]);
      }
    }
    logAudit('sales_return.create', `مرتجع مبيعات ${salesReturn.returnNumber || salesReturn.id} - ${salesReturn.customerName}`, salesReturn.id, -salesReturn.totalRefundAmount);

    // المرتجع على حساب العميل الآجل: يُخصم من مديونيته (وإن زاد عنها يصبح له رصيد دائن ظاهر بالسالب)
    if (salesReturn.refundMethod === 'خصم من رصيد العميل الآجل') {
      const original = invoices.find(i => i.id === salesReturn.invoiceId);
      setCustomers(prev => {
        const customerId = salesReturn.customerId || original?.customerId;
        const updated = customerId
          ? prev.map(c => c.id === customerId ? { ...c, balance: c.balance - salesReturn.totalRefundAmount } : c)
          : prev;
        persistChanges({ customers: updated });
        return updated;
      });
    }

    // Add refund treasury transaction if cash paid out
    if (salesReturn.totalRefundAmount > 0 && salesReturn.treasuryDeducted) {
      const original = invoices.find(i => i.id === salesReturn.invoiceId);
      const refundViaWallet = salesReturn.refundMethod === 'إنستاباي / محفظة';
      const newTx: TreasuryTransaction = {
        id: `TX-RET-${Date.now()}`,
        txNumber: uniqueTransactionNumber('TX-R'),
        date: salesReturn.date,
        time: salesReturn.time || new Date().toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' }),
        type: 'صرف',
        category: 'مرتجع مبيعات نقدي (صرف من الخزنة)',
        amount: salesReturn.totalRefundAmount,
        // يُخصم من نفس الحساب الذي دخلت منه الفاتورة (كاش/إنستاباي/فيزا...)
        paymentMethod: refundViaWallet ? (original && !isCreditMethod(original.paymentMethod) ? original.paymentMethod : 'انستاباي / InstaPay') : 'نقدي',
        balanceAfter: treasuryBalance - salesReturn.totalRefundAmount,
        referenceId: salesReturn.id,
        description: `مرتجع مبيعات #${salesReturn.returnNumber || salesReturn.id} - عميل: ${salesReturn.customerName}`,
        recordedBy: currentUser?.employeeName || 'الكاشير'
      };
      setTreasury(prev => {
        const updated = [newTx, ...prev];
        persistChanges({ treasuryTransactions: updated });
        return updated;
      });
    }
  };

  const handleDeleteSalesReturn = (returnId: string) => {
    const ret = salesReturns.find(r => r.id === returnId);
    setSalesReturns(prev => {
      const updated = prev.filter(r => r.id !== returnId);
      persistChanges({ salesReturns: updated });
      return updated;
    });
    if (!ret) return;

    const origInvForDelete = invoices.find(i => i.id === ret.invoiceId);
    if (origInvForDelete) applyReturnTracking(origInvForDelete, ret.items, -1);

    // عكس أثر المرتجع على الفاتورة
    setInvoices(prev => {
      const updated = prev.map(inv => {
        if (inv.id !== ret.invoiceId) return inv;
        const items = inv.items.map((it, index) => {
          const lineId = it.lineId || `${inv.id}:${index}`;
          const r = ret.items.find(i => i.lineId === lineId)
            || (it.partId ? ret.items.find(i => i.partId === it.partId && i.unitPrice === it.unitPrice) : undefined);
          return r
            ? { ...trackedInvoiceItem({ ...it, lineId }, r, -1), lineId, returnedQuantity: Math.max(0, (it.returnedQuantity || 0) - r.quantity) }
            : { ...it, lineId };
        });
        const returnedAmount = Math.max(0, (inv.returnedAmount || 0) - ret.totalRefundAmount);
        const anyReturned = items.some(it => (it.returnedQuantity || 0) > 0);
        const allReturned = items.every(it => (it.returnedQuantity || 0) >= it.quantity);
        return {
          ...inv,
          items,
          returnedAmount,
          status: !anyReturned ? 'مسددة' as const : allReturned ? 'مرتجع كلي' as const : 'مرتجع جزئي' as const,
        };
      });
      persistChanges({ invoices: updated });
      return updated;
    });

    // عكس المخزن: الكمية التي رجعت بالمرتجع تُسحب مرة أخرى
    {
      const moves: Parameters<typeof logStockMovements>[0] = [];
      const qtyByPartId = new Map<string, number>();
      ret.items.forEach(item => {
        let partId = item.partId;
        if (!partId) {
          const matches = parts.filter(p => p.partNumber === item.partNumber && p.name === item.partName);
          if (matches.length === 1) partId = matches[0].id;
        }
        if (partId) qtyByPartId.set(partId, (qtyByPartId.get(partId) || 0) + item.quantity);
      });
      const updated = parts.map(part => {
        const qty = qtyByPartId.get(part.id) || 0;
        if (qty <= 0) return part;
        moves.push({ part, qtyDelta: -qty, type: 'sales_return_delete', refId: ret.id, refNumber: ret.returnNumber });
        return { ...part, stockQuantity: Math.max(0, part.stockQuantity - qty), updatedAt: todayISO() };
      });
      setParts(updated);
      persistChanges({ parts: updated });
      logStockMovements(moves);
    }
    shiftWarehouseStock(invoices.find(i => i.id === ret.invoiceId)?.warehouseId,
      ret.items.map(i => ({ partId: i.partId, partNumber: i.partNumber, qty: i.quantity })), -1);
    {
      const inv = invoices.find(i => i.id === ret.invoiceId);
      if (inv) {
        const cur = inv.returnedAmount || 0;
        const before = loyaltyAfterReturn(inv.loyaltyEarned || 0, inv.grandTotal, cur);
        const after = loyaltyAfterReturn(inv.loyaltyEarned || 0, inv.grandTotal, Math.max(0, cur - ret.totalRefundAmount));
        appendLoyalty(inv.customerId, [{ type: 'return_undo', points: after - before, refId: ret.id, refNumber: ret.returnNumber, expires: true }]);
      }
    }
    logAudit('sales_return.delete', `حذف مرتجع مبيعات ${ret.returnNumber || ret.id}`, ret.id, ret.totalRefundAmount);

    // عكس رصيد العميل الآجل
    if (ret.refundMethod === 'خصم من رصيد العميل الآجل') {
      const original = invoices.find(i => i.id === ret.invoiceId);
      setCustomers(prev => {
        const customerId = ret.customerId || original?.customerId;
        const updated = customerId
          ? prev.map(c => c.id === customerId ? { ...c, balance: c.balance + ret.totalRefundAmount } : c)
          : prev;
        persistChanges({ customers: updated });
        return updated;
      });
    }

    // رد المبلغ للخزنة إن كان قد صُرف
    if (ret.totalRefundAmount > 0 && ret.treasuryDeducted) {
      const refundTx = treasury.find(t => t.referenceId === ret.id);
      const tx: TreasuryTransaction = {
        id: `TX-RETDEL-${Date.now()}`,
        txNumber: uniqueTransactionNumber('TX-RD'),
        date: todayISO(),
        time: new Date().toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' }),
        type: 'قبض',
        category: 'إلغاء مرتجع مبيعات (رد للخزنة)',
        amount: ret.totalRefundAmount,
        paymentMethod: refundTx?.paymentMethod || 'نقدي',
        balanceAfter: treasuryBalance + ret.totalRefundAmount,
        referenceId: ret.id,
        description: `حذف مرتجع مبيعات #${ret.returnNumber || ret.id} - عميل: ${ret.customerName}`,
        recordedBy: currentUser?.employeeName || 'الكاشير'
      };
      setTreasury(prev => {
        const updated = [tx, ...prev];
        persistChanges({ treasuryTransactions: updated });
        return updated;
      });
    }
  };

  // طلبات التوريد: سجل مستقل لا ينشئ فاتورة أو حركة مخزون/خزينة.
  const handleCreatePurchaseRequisition = (selectedParts: AutoPart[], quantities: Record<string, number>, supplierId?: string) => {
    if (!selectedParts.length) return;
    const supplier = suppliers.find(item => item.id === supplierId);
    const now = new Date();
    const stamp = now.toISOString();
    const suffix = Math.floor(Math.random() * 900 + 100);
    const items = selectedParts.map(part => {
      const quantity = Math.max(1, Math.floor(Number(quantities[part.id]) || 1));
      return {
        partId: part.id, partNumber: part.partNumber, partName: part.name,
        brand: part.brand, compatibleModels: part.compatibleModels, unit: part.unit,
        stockQuantity: part.stockQuantity, minAlertStock: part.minAlertStock,
        quantity, estimatedUnitCost: Number(part.costPrice) || 0,
        estimatedTotal: quantity * (Number(part.costPrice) || 0),
      };
    });
    const requisition: PurchaseRequisition = {
      id: `preq-${now.getTime()}-${suffix}`,
      requisitionNumber: `PR-${now.toISOString().slice(0,10).replace(/-/g,'')}-${String(now.getTime()).slice(-6)}-${suffix}`,
      date: now.toISOString().slice(0,10), createdAt: stamp, updatedAt: stamp,
      supplierId: supplier?.id, supplierName: supplier?.name,
      status: 'DRAFT', items, estimatedTotal: items.reduce((sum, item) => sum + item.estimatedTotal, 0),
      createdBy: currentUser?.employeeName || 'مستخدم النظام',
    };
    setPurchaseRequisitions(prev => {
      const updated = [requisition, ...prev];
      persistChanges({ purchaseRequisitions: updated });
      return updated;
    });
    window.alert(`تم حفظ طلب التوريد ${requisition.requisitionNumber} كمسودة في شاشة المشتريات.`);
  };

  const handleUpdatePurchaseRequisition = (requisition: PurchaseRequisition) => {
    setPurchaseRequisitions(prev => {
      const updated = prev.map(item => item.id === requisition.id ? { ...requisition, updatedAt: new Date().toISOString() } : item);
      persistChanges({ purchaseRequisitions: updated });
      return updated;
    });
  };

  // Handlers for Purchases
  const handleAddPurchaseInvoice = (invoice: PurchaseInvoice): boolean => {
    // Reject invalid quantities/costs and overpayment before any ledger or stock mutation.
    if (!invoice.supplierId || !Number.isFinite(invoice.grandTotal) || invoice.grandTotal < 0
      || !Number.isFinite(invoice.amountPaid) || invoice.amountPaid < 0
      || invoice.amountPaid > invoice.grandTotal + 0.005
      || !invoice.items.length
      || invoice.items.some(item => !Number.isFinite(item.quantity) || item.quantity <= 0
        || !Number.isFinite(item.costPrice) || item.costPrice < 0)) {
      window.alert('تعذّر حفظ فاتورة المشتريات: راجع المورد والكميات والتكلفة، وتأكد أن المدفوع لا يتجاوز إجمالي الفاتورة.');
      return false;
    }
    const sameInvoice = purchaseInvoices.find(existing => existing.id === invoice.id);
    const duplicateNumber = purchaseInvoices.find(existing => existing.invoiceNumber === invoice.invoiceNumber && existing.id !== invoice.id);
    const isPendingReceiptTransition = sameInvoice?.receiptStatus === 'pending' && invoice.receiptStatus === 'received';
    if ((sameInvoice && !isPendingReceiptTransition) || duplicateNumber) {
      window.alert('فاتورة المشتريات مسجلة بالفعل؛ تم إيقاف العملية لمنع التكرار.');
      return false;
    }
    if (invoice.receiptStatus === 'cancelled') {
      window.alert('لا يمكن اعتماد فاتورة مشتريات ملغاة.');
      return false;
    }
    if (invoice.receiptStatus === 'pending') {
      const nextPending = [invoice, ...purchaseInvoices.filter(existing => existing.id !== invoice.id)];
      if (!persistChanges({ purchaseInvoices: nextPending })) return false;
      setPurchaseInvoices(nextPending);
      return true;
    }
    const supplierCreditApplied = Math.min(
      Math.max(0, suppliers.find(supplier => supplier.id === invoice.supplierId)?.storeCredit || 0),
      Math.max(0, invoice.grandTotal - invoice.amountPaid),
    );
    invoice = { ...invoice, supplierCreditApplied };
    if (invoice.amountPaid > 0 && requiresSpecificBankAccount(invoice.paymentMethod)) {
      const posting = createBankMovementEntry({
        id: `purchase:${invoice.id}`, batchId: invoice.id, bankAccountId: invoice.bankAccountId || '',
        direction: 'out', amount: invoice.amountPaid, date: invoice.date, reference: invoice.invoiceNumber,
        description: `سداد فاتورة مشتريات ${invoice.invoiceNumber}`,
      }, bankAccounts, bankLedgerEntries);
      if (posting.error || !posting.entry) {
        window.alert('لا يمكن اعتماد السداد البنكي: اختر حساباً بنكياً نشطاً وتأكد من عدم تكرار الحركة.');
        return false;
      }
    }
    if (invoice.items.some(item => item.partId && !parts.some(part => part.id === item.partId))) {
      window.alert('أحد الأصناف المرتبطة بالفاتورة لم يعد موجوداً بالمخزون. حدّث الفاتورة قبل الحفظ.');
      return false;
    }

    // A new part must have an explicit selling price; never silently create it at cost.
    const hasExistingMatch = (item: PurchaseInvoice['items'][number]) => item.partId
      ? parts.some(part => part.id === item.partId)
      : parts.filter(part => part.partNumber === item.partNumber && part.name === item.partName
          && (!item.brand || normKey(part.brand) === normKey(item.brand))).length === 1;
    if (invoice.items.some(item => !hasExistingMatch(item) && !(Number.isFinite(item.salePrice) && item.salePrice > 0))) {
      window.alert('أدخل سعر بيع صحيحاً لكل صنف جديد قبل حفظ فاتورة المشتريات.');
      return false;
    }

    if (!postAccountingDocument('purchase.invoice', invoice)) return false;
    setPurchaseInvoices(prev => {
      const updated = [invoice, ...prev.filter(existing => existing.id !== invoice.id)];
      persistChanges({ purchaseInvoices: updated });
      return updated;
    });

    // Keep supplier ledger synchronized; excess supplier credit is consumed against this invoice.
    setSuppliers(prev => {
      const updated = prev.map(s => {
        if (s.id !== invoice.supplierId) return s;
        const remaining = Math.max(0, invoice.grandTotal - invoice.amountPaid);
        const credit = s.storeCredit || 0;
        const usedCredit = Math.min(credit, remaining);
        const debtNow = Math.max(0, (s.deferredDebt ?? s.balance ?? 0) + remaining - usedCredit);
        return {
          ...s,
          totalSupplied: (s.totalSupplied || 0) + invoice.grandTotal,
          totalPaid: (s.totalPaid || 0) + invoice.amountPaid,
          deferredDebt: debtNow,
          balance: debtNow,
          storeCredit: credit - usedCredit,
        };
      });
      persistChanges({ suppliers: updated });
      return updated;
    });

    {
      const today = todayISO();
      // Group duplicate lines by part ID; legacy lines use a strict unique identity.
      const byKey = new Map<string, { item: typeof invoice.items[number]; qty: number; purchaseCostTotal: number }>();
      invoice.items.forEach(item => {
        const key = item.partId
          ? `id:${item.partId}`
          : `legacy:${normKey(item.partNumber)}|${normKey(item.partName)}|${normKey(item.brand)}`;
        const current = byKey.get(key);
        if (current) byKey.set(key, {
          item,
          qty: current.qty + item.quantity,
          purchaseCostTotal: current.purchaseCostTotal + item.quantity * item.costPrice,
        });
        else byKey.set(key, { item, qty: item.quantity, purchaseCostTotal: item.quantity * item.costPrice });
      });

      const matched = new Set<string>();
      const movements: Parameters<typeof logStockMovements>[0] = [];
      const updatedExisting = parts.map(part => {
        const hit = [...byKey.entries()].find(([key, entry]) => {
          if (matched.has(key)) return false;
          if (entry.item.partId) return entry.item.partId === part.id;
          const candidates = parts.filter(candidate => candidate.partNumber === entry.item.partNumber
            && candidate.name === entry.item.partName
            && (!entry.item.brand || normKey(candidate.brand) === normKey(entry.item.brand)));
          return candidates.length === 1 && candidates[0].id === part.id;
        });
        if (!hit) return part;
        const [key, entry] = hit;
        matched.add(key);
        const oldQty = Math.max(0, Number(part.stockQuantity) || 0);
        const incomingQty = entry.qty;
        const incomingAverageCost = entry.purchaseCostTotal / incomingQty;
        const newCost = oldQty > 0
          ? ((oldQty * part.costPrice) + entry.purchaseCostTotal) / (oldQty + incomingQty)
          : incomingAverageCost;
        movements.push({ part, qtyDelta: incomingQty, type: 'purchase', refId: invoice.id, refNumber: invoice.invoiceNumber });
        return {
          ...part,
          stockQuantity: part.stockQuantity + incomingQty,
          costPrice: Math.round(newCost * 100) / 100,
          // سعر البيع المدخل في فاتورة التوريد هو أحدث سعر معتمد للصنف.
          salePrice: Number.isFinite(entry.item.salePrice) && entry.item.salePrice > 0 ? entry.item.salePrice : part.salePrice,
          updatedAt: today,
        };
      });

      const newParts: AutoPart[] = [];
      byKey.forEach(({ item, qty, purchaseCostTotal }, key) => {
        if (matched.has(key)) return;
        const created: AutoPart = {
          id: `p-${Date.now()}-${newParts.length}`,
          partNumber: item.partNumber || `NEW-${Date.now().toString().slice(-6)}-${newParts.length + 1}`,
          name: item.partName,
          brand: item.brand || GENERAL_BRAND,
          compatibleModels: item.compatibleModels?.trim() || 'عام',
          category: item.category,
          origin: 'تجاري درجة 1',
          shelfLocation: 'مستودع رئيسي',
          costPrice: Math.round((purchaseCostTotal / qty) * 100) / 100,
          salePrice: item.salePrice,
          stockQuantity: qty,
          minAlertStock: Math.max(0, Math.floor(settings.defaultMinAlertStock ?? 2)),
          unit: 'حبة',
          createdAt: today,
          updatedAt: today,
          ...(item.tracking && item.tracking !== 'none' ? { tracking: item.tracking } : {}),
        };
        newParts.push(created);
        movements.push({ part: { ...created, stockQuantity: 0 }, qtyDelta: qty, type: 'purchase', refId: invoice.id, refNumber: invoice.invoiceNumber });
      });

      const nextParts = [...newParts, ...updatedExisting];
      setParts(nextParts);
      persistChanges({ parts: nextParts });
      logStockMovements(movements);
      shiftWarehouseStock(invoice.warehouseId, movements.map(m => ({ partId: m.part.id, qty: m.qtyDelta })), 1);
      registerPurchaseTracking(invoice, nextParts);
    }
    logAudit('purchase.create', `فاتورة مشتريات ${invoice.invoiceNumber} - ${invoice.supplierName}`, invoice.id, invoice.grandTotal);

    if (invoice.amountPaid > 0) {
      const newTx: TreasuryTransaction = {
        id: `TX-PUR-${Date.now()}`,
        txNumber: uniqueTransactionNumber('TX-P'),
        date: invoice.date,
        time: invoice.time || new Date().toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' }),
        type: 'صرف',
        category: 'فاتورة مشتريات نقدية',
        amount: invoice.amountPaid,
        paymentMethod: invoice.paymentMethod,
        balanceAfter: treasuryBalance - invoice.amountPaid,
        referenceId: invoice.id,
        bankAccountId: invoice.bankAccountId,
        description: `مشتريات بضاعة فاتورة #${invoice.invoiceNumber} - مورد: ${invoice.supplierName}`,
        recordedBy: currentUser?.employeeName || 'إدارة المشتريات'
      };
      setTreasury(prev => {
        const updated = [newTx, ...prev];
        persistChanges({ treasuryTransactions: updated });
        return updated;
      });
      if (requiresSpecificBankAccount(invoice.paymentMethod)) {
        const posting = createBankMovementEntry({
          id: `purchase:${invoice.id}`, batchId: invoice.id, bankAccountId: invoice.bankAccountId || '',
          direction: 'out', amount: invoice.amountPaid, date: invoice.date, reference: invoice.invoiceNumber,
          description: `سداد فاتورة مشتريات ${invoice.invoiceNumber}`,
        }, bankAccounts, bankLedgerEntries);
        if (posting.entry) {
          const nextBankEntries = [posting.entry, ...bankLedgerEntries];
          setBankLedgerEntries(nextBankEntries);
          persistChanges({ bankLedgerEntries: nextBankEntries });
        }
      }
    }
    return true;
  };
  const handleReceivePurchaseInvoice = (invoiceId: string): boolean => {
    const canReceive = effectiveRole === 'مدير عام'
      || Boolean(effectivePermissions?.canReceivePurchases || effectivePermissions?.canManagePurchases);
    if (!canReceive) return false;
    const pending = purchaseInvoices.find(invoice => invoice.id === invoiceId);
    if (!pending || pending.receiptStatus !== 'pending') return false;
    const receivedAt = new Date().toISOString();
    return handleAddPurchaseInvoice({
      ...pending,
      receiptStatus: 'received',
      receivedAt,
      receivedById: currentUser?.employeeId,
      receivedBy: currentUser?.employeeName || pending.receivedBy,
    });
  };

  const handleCancelPendingPurchaseInvoice = (invoiceId: string): boolean => {
    const canCancel = effectiveRole === 'مدير عام' || Boolean(effectivePermissions?.canManagePurchases);
    if (!canCancel) return false;
    const pending = purchaseInvoices.find(invoice => invoice.id === invoiceId);
    if (!pending || pending.receiptStatus !== 'pending') return false;
    const cancelled = {
      ...pending, receiptStatus: 'cancelled' as const,
      cancelledAt: new Date().toISOString(),
      cancelledBy: currentUser?.employeeName || 'مستخدم النظام',
      cancellationReason: 'إلغاء قبل استلام البضاعة',
      cancellationApprovedBy: currentUser?.employeeName || 'مستخدم النظام',
    };
    const updated = purchaseInvoices.map(invoice => invoice.id === invoiceId ? cancelled : invoice);
    if (!persistChanges({ purchaseInvoices: updated })) {
      window.alert('تعذر حفظ إلغاء طلب الشراء.');
      return false;
    }
    setPurchaseInvoices(updated);
    return true;
  };

  const handleAddPurchaseReturn = (purchaseReturn: PurchaseReturn) => {
    const supplier = suppliers.find(s => s.id === purchaseReturn.supplierId);
    const originalInvoice = purchaseInvoices.find(i => i.id === purchaseReturn.purchaseInvoiceId);

    const debtBefore = supplier ? (supplier.deferredDebt ?? supplier.balance ?? 0) : 0;
    const invoiceDebtBefore = originalInvoice ? Math.max(0, originalInvoice.grandTotal - originalInvoice.amountPaid) : debtBefore;
    const cashRefund = Math.max(0, Math.min(purchaseReturn.cashRefundToTreasury || 0, purchaseReturn.totalReturnAmount));
    const bankRefund = Math.max(0, Math.min(purchaseReturn.bankRefundToAccount || 0, purchaseReturn.totalReturnAmount - cashRefund));
    const hasExplicitBreakdown = purchaseReturn.deductedFromDeferredDebt !== undefined || purchaseReturn.creditedToStoreBalance !== undefined || purchaseReturn.bankRefundToAccount !== undefined;
    const requestedDebt = hasExplicitBreakdown ? Math.max(0, purchaseReturn.deductedFromDeferredDebt || 0) : 0;
    const requestedCredit = hasExplicitBreakdown ? Math.max(0, purchaseReturn.creditedToStoreBalance || 0) : 0;
    const nonCash = Math.max(0, purchaseReturn.totalReturnAmount - cashRefund - bankRefund);
    const deducted = hasExplicitBreakdown ? requestedDebt : Math.min(nonCash, debtBefore);
    const credited = hasExplicitBreakdown ? requestedCredit : Math.max(0, nonCash - deducted);
    const allocated = cashRefund + bankRefund + deducted + credited;
    if (Math.abs(allocated - purchaseReturn.totalReturnAmount) > 0.01 || deducted > Math.min(debtBefore, invoiceDebtBefore) + 0.01) {
      window.alert('تعذر حفظ المرتجع: توزيع قيمة التسوية غير متوازن أو يتجاوز مديونية المورد.');
      return;
    }
    let bankRefundEntry: BankLedgerEntry | undefined;
    if (bankRefund > 0) {
      const posting = createBankMovementEntry({
        id: `purchase-return:${purchaseReturn.id}`, batchId: purchaseReturn.id,
        bankAccountId: purchaseReturn.bankAccountId || '', direction: 'in', amount: bankRefund,
        date: purchaseReturn.date, reference: purchaseReturn.returnNumber,
        description: `استرداد بنكي لمرتجع مشتريات ${purchaseReturn.returnNumber} من المورد ${purchaseReturn.supplierName}`,
      }, bankAccounts, bankLedgerEntries);
      if (posting.error || !posting.entry) {
        window.alert('تعذر تسجيل الاسترداد البنكي. اختر حساباً بنكياً نشطاً وتأكد من عدم تكرار حركة المرتجع.');
        return;
      }
      bankRefundEntry = posting.entry;
    }

    const finalReturn: PurchaseReturn = {
      ...purchaseReturn,
      cashRefundToTreasury: cashRefund,
      bankRefundToAccount: bankRefund,
      bankAccountId: bankRefund > 0 ? purchaseReturn.bankAccountId : undefined,
      deductedFromDeferredDebt: deducted,
      creditedToStoreBalance: credited,
      unpaidDebtBeforeReturn: debtBefore,
      unpaidDebtAfterReturn: debtBefore - deducted,
      isSettled: true,
    };
    if (!originalInvoice || !postAccountingDocument('purchase.return', finalReturn, { originalInvoice })) return;

    setPurchaseReturns(prev => {
      const updated = [finalReturn, ...prev];
      persistChanges({ purchaseReturns: updated });
      return updated;
    });

    // حساب المورد: تخفيض المديونية + رصيد دائن للمحل (لا يضيع الفائض ويظهر بدل الصفر)
    if (supplier) {
      setSuppliers(prev => {
        const updated = prev.map(s => {
          if (s.id !== purchaseReturn.supplierId) return s;
          const newDebt = Math.max(0, (s.deferredDebt ?? s.balance ?? 0) - deducted);
          return {
            ...s,
            deferredDebt: newDebt,
            balance: newDebt,
            storeCredit: (s.storeCredit || 0) + credited,
            totalReturned: (s.totalReturned || 0) + purchaseReturn.totalReturnAmount,
          };
        });
        persistChanges({ suppliers: updated });
        return updated;
      });
    }

    // خصم قيمة المرتجع من فاتورة المشتريات الأصلية وتحديث حالتها
    if (originalInvoice) {
      setPurchaseInvoices(prev => {
        const updated = prev.map(inv => {
          if (inv.id !== purchaseReturn.purchaseInvoiceId) return inv;
          const original = inv.originalGrandTotal ?? (inv.grandTotal + (inv.returnedAmount || 0));
          const returnedAmount = (inv.returnedAmount || 0) + purchaseReturn.totalReturnAmount;
          const newGrandTotal = Math.max(0, original - returnedAmount);
          const newPaid = Math.max(0, inv.amountPaid - cashRefund - bankRefund);
          const items = inv.items.map(it => {
            const r = purchaseReturn.items.find(i => i.partNumber === it.partNumber && i.partName === it.partName);
            return r ? { ...it, returnedQuantity: (it.returnedQuantity || 0) + r.quantity } : it;
          });
          return {
            ...inv,
            items,
            originalGrandTotal: original,
            returnedAmount,
            grandTotal: newGrandTotal,
            amountPaid: newPaid,
            remainingBalance: Math.max(0, newGrandTotal - newPaid),
            paymentStatus: newGrandTotal === 0 ? 'مرتجع كلي' as const : 'مرتجع جزئي' as const,
          };
        });
        persistChanges({ purchaseInvoices: updated });
        return updated;
      });
    }

    // Reduce stock
    {
      const moves: Parameters<typeof logStockMovements>[0] = [];
      const updated = parts.map(part => {
        const item = purchaseReturn.items.find(i => i.partNumber === part.partNumber);
        if (!item) return part;
        moves.push({ part, qtyDelta: -item.quantity, type: 'purchase_return', refId: purchaseReturn.id, refNumber: purchaseReturn.returnNumber });
        return { ...part, stockQuantity: Math.max(0, part.stockQuantity - item.quantity), updatedAt: todayISO() };
      });
      setParts(updated);
      persistChanges({ parts: updated });
      logStockMovements(moves);
    }
    shiftWarehouseStock(originalInvoice?.warehouseId,
      purchaseReturn.items.map(i => ({ partNumber: i.partNumber, qty: i.quantity })), -1);
    logAudit('purchase_return.create', `مرتجع مشتريات ${purchaseReturn.returnNumber || purchaseReturn.id} - ${purchaseReturn.supplierName}`, purchaseReturn.id, -purchaseReturn.totalReturnAmount);

    if (bankRefundEntry) {
      setBankLedgerEntries(prev => {
        const updated = [bankRefundEntry!, ...prev];
        persistChanges({ bankLedgerEntries: updated });
        return updated;
      });
    }

    // If cash refund received to treasury
    if (cashRefund > 0) {
      const newTx: TreasuryTransaction = {
        id: `TX-PR-${Date.now()}`,
        txNumber: uniqueTransactionNumber('TX-PR'),
        date: purchaseReturn.date,
        time: purchaseReturn.time,
        type: 'قبض',
        category: 'مرتجع مشتريات نقدي (توريد للخزنة)',
        amount: cashRefund,
        paymentMethod: 'كاش (نقدي)',
        balanceAfter: treasuryBalance + cashRefund,
        referenceId: purchaseReturn.id,
        description: `استرداد نقدي لمرتجع مشتريات من مورد: ${purchaseReturn.supplierName}`,
        recordedBy: currentUser?.employeeName || 'مسؤول المشتريات'
      };
      setTreasury(prev => {
        const updated = [newTx, ...prev];
        persistChanges({ treasuryTransactions: updated });
        return updated;
      });
    }
  };

  // تسوية مرتجع مشتريات قديم سُجّل قبل إصلاح الأرصدة: يطبّق أثره على رصيد المورد والفاتورة (بدون لمس المخزن أو الخزنة)
  const handleSettlePurchaseReturn = (returnId: string) => {
    const ret = purchaseReturns.find(r => r.id === returnId);
    if (!ret || ret.isSettled) return;

    const supplier = suppliers.find(s => s.id === ret.supplierId);
    logAudit('purchase_return.settle', `تسوية مرتجع مشتريات ${ret.returnNumber || ret.id}`, ret.id, ret.totalReturnAmount);
    const cashRefund = Math.min(Math.max(0, ret.cashRefundToTreasury || 0), ret.totalReturnAmount);
    const nonCash = Math.max(0, ret.totalReturnAmount - cashRefund);
    const debtBefore = supplier ? (supplier.deferredDebt ?? supplier.balance ?? 0) : 0;
    const deducted = Math.min(nonCash, debtBefore);
    const credited = nonCash - deducted;

    setPurchaseReturns(prev => {
      const updated = prev.map(r => r.id === returnId ? {
        ...r,
        deductedFromDeferredDebt: deducted,
        creditedToStoreBalance: credited,
        unpaidDebtBeforeReturn: debtBefore,
        unpaidDebtAfterReturn: debtBefore - deducted,
        isSettled: true,
      } : r);
      persistChanges({ purchaseReturns: updated });
      return updated;
    });

    if (supplier) {
      setSuppliers(prev => {
        const updated = prev.map(s => {
          if (s.id !== ret.supplierId) return s;
          const newDebt = Math.max(0, (s.deferredDebt ?? s.balance ?? 0) - deducted);
          return {
            ...s,
            deferredDebt: newDebt,
            balance: newDebt,
            storeCredit: (s.storeCredit || 0) + credited,
            totalReturned: (s.totalReturned || 0) + ret.totalReturnAmount,
          };
        });
        persistChanges({ suppliers: updated });
        return updated;
      });
    }

    setPurchaseInvoices(prev => {
      const updated = prev.map(inv => {
        if (inv.id !== ret.purchaseInvoiceId) return inv;
        if ((inv.returnedAmount || 0) >= ret.totalReturnAmount) return inv; // أثره مسجل على الفاتورة بالفعل
        const original = inv.originalGrandTotal ?? (inv.grandTotal + (inv.returnedAmount || 0));
        const returnedAmount = (inv.returnedAmount || 0) + ret.totalReturnAmount;
        const newGrandTotal = Math.max(0, original - returnedAmount);
        const newPaid = Math.max(0, inv.amountPaid - cashRefund);
        const items = inv.items.map(it => {
          const r = ret.items.find(i => i.partNumber === it.partNumber && i.partName === it.partName);
          return r ? { ...it, returnedQuantity: (it.returnedQuantity || 0) + r.quantity } : it;
        });
        return {
          ...inv,
          items,
          originalGrandTotal: original,
          returnedAmount,
          grandTotal: newGrandTotal,
          amountPaid: newPaid,
          remainingBalance: Math.max(0, newGrandTotal - newPaid),
          paymentStatus: newGrandTotal === 0 ? 'مرتجع كلي' as const : 'مرتجع جزئي' as const,
        };
      });
      persistChanges({ purchaseInvoices: updated });
      return updated;
    });
  };

  const handleDeletePurchaseReturn = (returnId: string) => {
    const ret = purchaseReturns.find(r => r.id === returnId);
    if (!ret) return;

    const cashRefund = Math.max(0, ret.cashRefundToTreasury || 0);
    const bankRefund = Math.max(0, ret.bankRefundToAccount || 0);
    let bankReversalEntry: BankLedgerEntry | undefined;
    if (bankRefund > 0) {
      const originalBankEntry = bankLedgerEntries.find(entry => entry.id === `purchase-return:${ret.id}`);
      if (!originalBankEntry) {
        window.alert('لا يمكن حذف المرتجع: حركة الاسترداد البنكي الأصلية غير موجودة في سجل البنك.');
        return;
      }
      const reversal = createBankMovementEntry({
        id: `purchase-return-reversal:${ret.id}`, batchId: ret.id,
        bankAccountId: originalBankEntry.bankAccountId || '', direction: 'out', amount: bankRefund,
        date: todayISO(), reference: ret.returnNumber,
        description: `عكس استرداد بنكي بسبب حذف مرتجع مشتريات ${ret.returnNumber}`,
      }, bankAccounts, bankLedgerEntries);
      if (reversal.error || !reversal.entry) {
        window.alert('لا يمكن حذف المرتجع الآن: تعذر تسجيل عكس حركة البنك. تحقق من تفعيل الحساب البنكي.');
        return;
      }
      bankReversalEntry = reversal.entry;
    }

    setPurchaseReturns(prev => {
      const updated = prev.filter(r => r.id !== returnId);
      persistChanges({ purchaseReturns: updated });
      return updated;
    });

    const deducted = ret.deductedFromDeferredDebt || 0;
    const credited = ret.creditedToStoreBalance || 0;
    const wasApplied = Boolean(ret.isSettled) || deducted > 0 || credited > 0;

    // عكس رصيد المورد (فقط إن كان أثر المرتجع قد طُبّق عليه)
    if (wasApplied) {
      setSuppliers(prev => {
        const updated = prev.map(s => {
          if (s.id !== ret.supplierId) return s;
          const newDebt = (s.deferredDebt ?? s.balance ?? 0) + deducted;
          return {
            ...s,
            deferredDebt: newDebt,
            balance: newDebt,
            storeCredit: Math.max(0, (s.storeCredit || 0) - credited),
            totalReturned: Math.max(0, (s.totalReturned || 0) - ret.totalReturnAmount),
          };
        });
        persistChanges({ suppliers: updated });
        return updated;
      });
    }

    // عكس أثره على فاتورة المشتريات
    setPurchaseInvoices(prev => {
      const updated = prev.map(inv => {
        if (inv.id !== ret.purchaseInvoiceId) return inv;
        if ((inv.returnedAmount || 0) < ret.totalReturnAmount) return inv; // لم يُطبَّق على الفاتورة أصلاً
        const returnedAmount = (inv.returnedAmount || 0) - ret.totalReturnAmount;
        const original = inv.originalGrandTotal ?? (inv.grandTotal + (inv.returnedAmount || 0));
        const newGrandTotal = Math.max(0, original - returnedAmount);
        const newPaid = inv.amountPaid + cashRefund + bankRefund;
        const items = inv.items.map(it => {
          const r = ret.items.find(i => i.partNumber === it.partNumber && i.partName === it.partName);
          return r ? { ...it, returnedQuantity: Math.max(0, (it.returnedQuantity || 0) - r.quantity) } : it;
        });
        const remaining = Math.max(0, newGrandTotal - newPaid);
        return {
          ...inv,
          items,
          originalGrandTotal: original,
          returnedAmount,
          grandTotal: newGrandTotal,
          amountPaid: newPaid,
          remainingBalance: remaining,
          paymentStatus: returnedAmount > 0
            ? (newGrandTotal === 0 ? 'مرتجع كلي' as const : 'مرتجع جزئي' as const)
            : (remaining === 0 ? 'مدفوعة نقداً' as const : newPaid > 0 ? 'مسددة جزئياً' as const : 'آجل' as const),
        };
      });
      persistChanges({ purchaseInvoices: updated });
      return updated;
    });

    // عكس المخزن: الكمية المرتجعة للمورد تعود للمخزن
    {
      const moves: Parameters<typeof logStockMovements>[0] = [];
      const updated = parts.map(part => {
        const item = ret.items.find(i => i.partNumber === part.partNumber);
        if (!item) return part;
        moves.push({ part, qtyDelta: item.quantity, type: 'purchase_return_delete', refId: ret.id, refNumber: ret.returnNumber });
        return { ...part, stockQuantity: part.stockQuantity + item.quantity, updatedAt: todayISO() };
      });
      setParts(updated);
      persistChanges({ parts: updated });
      logStockMovements(moves);
    }
    shiftWarehouseStock(purchaseInvoices.find(i => i.id === ret.purchaseInvoiceId)?.warehouseId,
      ret.items.map(i => ({ partNumber: i.partNumber, qty: i.quantity })), 1);
    logAudit('purchase_return.delete', `حذف مرتجع مشتريات ${ret.returnNumber || ret.id}`, ret.id, ret.totalReturnAmount);

    // عكس الاسترداد البنكي بقيد معاكس بدلاً من حذف أثر البنك الأصلي
    if (bankReversalEntry) {
      setBankLedgerEntries(prev => {
        const updated = [bankReversalEntry!, ...prev];
        persistChanges({ bankLedgerEntries: updated });
        return updated;
      });
    }

    // عكس الاسترداد النقدي
    if (cashRefund > 0) {
      const refundTx = treasury.find(t => t.referenceId === ret.id);
      const tx: TreasuryTransaction = {
        id: `TX-PRDEL-${Date.now()}`,
        txNumber: uniqueTransactionNumber('TX-PD'),
        date: todayISO(),
        time: new Date().toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' }),
        type: 'صرف',
        category: 'إلغاء مرتجع مشتريات (عكس الاسترداد)',
        amount: cashRefund,
        paymentMethod: refundTx?.paymentMethod || 'نقدي',
        balanceAfter: treasuryBalance - cashRefund,
        referenceId: ret.id,
        description: `حذف مرتجع مشتريات من مورد: ${ret.supplierName}`,
        recordedBy: currentUser?.employeeName || 'مسؤول المشتريات'
      };
      setTreasury(prev => {
        const updated = [tx, ...prev];
        persistChanges({ treasuryTransactions: updated });
        return updated;
      });
    }
  };

  // Handlers for Car Models
  const handleAddCarModel = (model: CarModel) => {
    setCarModels(prev => {
      const updated = [model, ...prev];
      persistChanges({ carModels: updated });
      return updated;
    });
  };

  const handleUpdateCarModel = (model: CarModel) => {
    setCarModels(prev => {
      const updated = prev.map(m => m.id === model.id ? model : m);
      persistChanges({ carModels: updated });
      return updated;
    });
  };

  const handleDeleteCarModel = (modelId: string) => {
    setCarModels(prev => {
      const updated = prev.filter(m => m.id !== modelId);
      persistChanges({ carModels: updated });
      return updated;
    });
  };

  // Handlers for Inventory Discrepancy Errors
  const handleAddInventoryError = (error: InventoryDiscrepancyError) => {
    if (!canUseInventoryFeature) return;
    setInventoryErrors(prev => {
      const updated = [error, ...prev];
      persistChanges({ inventoryErrors: updated });
      return updated;
    });
  };

  const handleReviewInventoryError = (errorId: string) => {
    if (!canUseInventoryFeature) return;
    const errorRecord = inventoryErrors.find(e => e.id === errorId);
    if (!errorRecord || errorRecord.isCorrected || !errorRecord.stocktakeSessionId) return;
    const session = stocktakeSessions.find(item => item.id === errorRecord.stocktakeSessionId);
    const isGeneralManager = effectiveRole === 'مدير عام';
    const ownerSelfCount = isGeneralManager && session?.createdById === currentUser?.employeeId;
    if (!session || (session.status !== 'recount_submitted' && !(ownerSelfCount && ['submitted', 'in_progress'].includes(session.status)))) {
      window.alert('لا يمكن مراجعة الفرق قبل اكتمال إعادة العد، إلا إذا كان المدير العام هو منفذ الجرد الأصلي ويعتمد جرده بنفسه.');
      return;
    }
    const reviewer = currentUser?.employeeName || 'مدير النظام';
    if (currentUser && effectiveRole !== 'مدير عام' && !effectivePermissions?.canManageInventory) {
      window.alert('مراجعة الجرد متاحة للمالك أو الموظف الممنوح صلاحية إدارة المخزون.');
      return;
    }
    // The session creator (manager) may review after the assigned employee
    // completes the independent recount. Only the recount operator is barred
    // from reviewing; final stock adjustment remains a separate approval step.
    const sessionItem = session.items?.find(item => item.partId === errorRecord.partId);
    const recountEmployeeId = sessionItem?.recountedById;
    if (!isGeneralManager && recountEmployeeId && recountEmployeeId === currentUser?.employeeId) {
      window.alert('يجب أن تكون المراجعة بواسطة موظف مختلف عن منفّذ إعادة العد أيضاً.');
      return;
    }
    // A second count that differs from the first is not silently accepted.
    // Block review/approval until a documented resolution is implemented.
    if (sessionItem && sessionItem.recountQuantity !== undefined && sessionItem.recountQuantity !== sessionItem.countedQuantity && sessionItem.thirdRecountQuantity === undefined && !(isGeneralManager && sessionItem.resolutionQuantity !== undefined && Boolean(sessionItem.resolutionReason?.trim()) && Boolean(sessionItem.resolvedById) && Boolean(sessionItem.resolvedAt))) {
      window.alert('يوجد اختلاف بين العد الأول وإعادة العد. يلزم عد ثالث مستقل، أو قرار حسم موثق من المدير العام.');
      return;
    }
    if (sessionItem?.thirdRecountQuantity !== undefined && sessionItem.thirdRecountQuantity !== sessionItem.countedQuantity && sessionItem.thirdRecountQuantity !== sessionItem.recountQuantity && (sessionItem.resolutionQuantity === undefined || !sessionItem.resolutionReason?.trim() || !sessionItem.resolvedById || !sessionItem.resolvedAt)) {
      window.alert('العد الثالث لا يطابق أياً من القراءتين. يلزم قرار حسم موثق من المدير قبل المراجعة.');
      return;
    }
    const updated = inventoryErrors.map(e => e.id === errorId
      ? { ...e, stocktakeReviewedBy: reviewer }
      : e);
    const relatedErrors = updated.filter(e => e.stocktakeSessionId === session.id);
    const allReviewed = relatedErrors.length > 0 && relatedErrors.every(e => Boolean(e.stocktakeReviewedBy));
    const updatedSessions = allReviewed
      ? stocktakeSessions.map(item => item.id === session.id ? { ...item, status: 'reviewed' as const, reviewedById: currentUser?.employeeId, reviewedByName: reviewer } : item)
      : stocktakeSessions;
    if (!persistChanges({ inventoryErrors: updated, ...(allReviewed ? { stocktakeSessions: updatedSessions } : {}) })) {
      window.alert('تعذر حفظ مراجعة الجرد. لم يتم تغيير حالة السجل.');
      return;
    }
    setInventoryErrors(updated);
    if (allReviewed) setStocktakeSessions(updatedSessions);
  };

  const handleRecordStocktakeRecount = (sessionId: string, partId: string, quantity: number) => {
    if (!canUseInventoryFeature) return;
    const employeeId = currentUser?.employeeId || '';
    const employeeName = currentUser?.employeeName || '';
    const session = stocktakeSessions.find(item => item.id === sessionId);
    const isGeneralManager = effectiveRole === 'مدير عام';
    if (!session || !employeeId || (!isGeneralManager && !session.assignedEmployeeIds.includes(employeeId))) {
      window.alert('هذه الجلسة غير مسندة إلى حساب الموظف الحالي، ويمكن للمدير العام استلام تنفيذها عند غياب الموظف المسند إليه.');
      return;
    }
    if (!isGeneralManager && session.createdById === employeeId) {
      window.alert('إعادة العد يجب أن ينفذها موظف مختلف عن منفذ العد الأول. يمكن للمدير العام تنفيذها استثنائياً مع تسجيل هويته.');
      return;
    }
    if (!Number.isFinite(quantity) || quantity < 0) return;
    const target = session.items?.find(item => item.partId === partId);
    if (!target || target.recountQuantity !== undefined) return;
    const now = new Date().toISOString();
    const items = (session.items || []).map(item => item.partId === partId
      ? { ...item, recountQuantity: quantity, recountedById: employeeId, recountedByName: employeeName, recountedAt: now }
      : item);
    const complete = items.length > 0 && items.every(item => item.recountQuantity !== undefined);
    const updatedSession: StocktakeSession = {
      ...session,
      ...(isGeneralManager && !session.assignedEmployeeIds.includes(employeeId) ? {
        recountOverrideById: employeeId,
        recountOverrideByName: employeeName,
        recountOverrideForEmployeeIds: session.assignedEmployeeIds,
      } : {}),
      items,
      status: complete ? 'recount_submitted' : 'in_progress',
      recountSubmittedAt: complete ? now : undefined,
      recounts: [...(session.recounts || []), { partId, employeeId, employeeName, quantity, countedAt: now }],
    };
    const updatedSessions = stocktakeSessions.map(item => item.id === sessionId ? updatedSession : item);
    if (!persistChanges({ stocktakeSessions: updatedSessions })) {
      window.alert('تعذر حفظ إعادة العد؛ لم يتم اعتماد الكمية.');
      return;
    }
    setStocktakeSessions(updatedSessions);
  };

  const handleRecordThirdStocktakeCount = (sessionId: string, partId: string, quantity: number) => {
    if (!canUseInventoryFeature) return;
    const employeeId = currentUser?.employeeId || '';
    const employeeName = currentUser?.employeeName || '';
    const session = stocktakeSessions.find(item => item.id === sessionId);
    const target = session?.items?.find(item => item.partId === partId);
    if (!session || !target || !employeeId || !effectivePermissions?.canManageInventory && effectiveRole !== 'مدير عام') {
      window.alert('العد الثالث متاح لمسؤول مخزون مخوّل فقط.'); return;
    }
    if (employeeId === session.createdById || employeeId === target.recountedById || target.thirdRecountQuantity !== undefined) {
      window.alert('يجب أن ينفذ العد الثالث شخص مستقل عن منفذ العد الأول وإعادة العد، ولم يسبق له تسجيل عد ثالث.'); return;
    }
    if (!Number.isFinite(quantity) || quantity < 0 || target.recountQuantity === undefined) return;
    const now = new Date().toISOString();
    const items = (session.items || []).map(item => item.partId === partId ? { ...item, thirdRecountQuantity: quantity, thirdRecountedById: employeeId, thirdRecountedByName: employeeName, thirdRecountedAt: now } : item);
    const next = stocktakeSessions.map(item => item.id === sessionId ? { ...session, items } : item);
    if (!persistChanges({ stocktakeSessions: next })) { window.alert('تعذر حفظ العد الثالث.'); return; }
    setStocktakeSessions(next);
  };

  const handleResolveStocktakeDifference = (sessionId: string, partId: string, quantity: number, reason: string) => {
    if (!canUseInventoryFeature) return;
    const employeeId = currentUser?.employeeId || '';
    const employeeName = currentUser?.employeeName || 'مدير النظام';
    const session = stocktakeSessions.find(item => item.id === sessionId);
    const target = session?.items?.find(item => item.partId === partId);
    const cleanReason = reason.trim();
    if (!session || !target || !employeeId || (effectiveRole !== 'مدير عام' && !effectivePermissions?.canManageInventory)) {
      window.alert('حسم اختلاف الجرد متاح للمدير أو لمسؤول مخزون مخوّل فقط.'); return;
    }
    const isGeneralManager = effectiveRole === 'مدير عام';
    const twoCountMismatch = target.recountQuantity !== undefined && target.countedQuantity !== target.recountQuantity;
    const threeCountMismatch = target.thirdRecountQuantity !== undefined && target.countedQuantity !== target.recountQuantity && target.thirdRecountQuantity !== target.countedQuantity && target.thirdRecountQuantity !== target.recountQuantity;
    if (!(threeCountMismatch || (isGeneralManager && twoCountMismatch && target.thirdRecountQuantity === undefined))) {
      window.alert('يلزم اختلاف موثق بين القراءات، أو قرار المدير العام عند اختلاف العد الأول وإعادة العد.'); return;
    }
    const availableReadings = [target.countedQuantity, target.recountQuantity, target.thirdRecountQuantity].filter((value): value is number => value !== undefined);
    if (!availableReadings.includes(quantity) || !cleanReason) {
      window.alert('اختر كمية من القراءات المسجلة واكتب سبباً واضحاً للحسم.'); return;
    }
    if (!isGeneralManager && employeeId === target.recountedById) {
      window.alert('لا يجوز لمنفذ إعادة العد إصدار قرار الحسم.'); return;
    }
    if (target.resolutionQuantity !== undefined) { window.alert('تم تسجيل قرار حسم لهذا الصنف بالفعل.'); return; }
    const at = new Date().toISOString();
    const items = (session.items || []).map(item => item.partId === partId ? { ...item, resolutionQuantity: quantity, resolutionReason: cleanReason, resolvedById: employeeId, resolvedByName: employeeName, resolvedAt: at } : item);
    const nextSessions = stocktakeSessions.map(item => item.id === sessionId ? { ...session, items } : item);
    const audit: AuditEntry = {
      id: `AUD-STOCKTAKE-RESOLVE-${sessionId}-${partId}`, at, userId: employeeId, userName: employeeName,
      userRole: effectiveRole, action: 'stocktake.resolve', entityId: sessionId,
      summary: `حسم اختلاف جرد ${target.partName}: العد الأول ${target.countedQuantity}، إعادة العد ${target.recountQuantity ?? 'لم ينفذ'}، العد الثالث ${target.thirdRecountQuantity ?? 'لم ينفذ'}، الكمية المختارة ${quantity}. السبب: ${cleanReason}`,
      amount: quantity,
    };
    const nextAudit = [audit, ...auditLog].slice(0, MAX_LOG_ENTRIES);
    if (!persistChanges({ stocktakeSessions: nextSessions, auditLog: nextAudit })) { window.alert('تعذر حفظ قرار الحسم وسجل التدقيق. لم يتم تغيير حالة الجرد.'); return; }
    setStocktakeSessions(nextSessions);
    setAuditLog(nextAudit);
  };

  const handleDeleteInventoryError = (errorId: string) => {
    if (!canUseInventoryFeature) return;
    setInventoryErrors(prev => {
      const updated = prev.filter(e => e.id !== errorId);
      persistChanges({ inventoryErrors: updated });
      return updated;
    });
  };

  const handleCorrectInventoryError = (
    errorId: string,
    action: InventoryDiscrepancyError['correctionAction']
  ) => {
    if (!canUseInventoryFeature) return;
    const errorRecord = inventoryErrors.find(e => e.id === errorId);
    if (!errorRecord || errorRecord.isCorrected) return;
    const stocktakeSession = errorRecord.stocktakeSessionId
      ? stocktakeSessions.find(item => item.id === errorRecord.stocktakeSessionId)
      : undefined;
    const verifiedRecountItem = stocktakeSession?.items?.find(item => item.partId === errorRecord.partId);
    const ownerSelfCount = Boolean(stocktakeSession && effectiveRole === 'مدير عام' && stocktakeSession.createdById === currentUser?.employeeId && verifiedRecountItem?.recountQuantity === undefined);
    if (errorRecord.stocktakeSessionId && (!stocktakeSession || stocktakeSession.status !== 'reviewed' || !errorRecord.stocktakeReviewedBy)) {
      window.alert('لا يمكن اعتماد فرق الجرد قبل اكتمال إعادة العد ومراجعة جميع فروقات الجلسة.');
      return;
    }
    if (stocktakeSession) {
      const recountOperatorId = verifiedRecountItem?.recountedById;
      const reviewerId = stocktakeSession.reviewedById;
      const approverId = currentUser?.employeeId;
      // Small-shop workflow: the manager may review and approve the same
      // stocktake. Only the employee who performed the recount is barred
      // from approving the resulting adjustment.
      const isGeneralManager = effectiveRole === 'مدير عام';
      if (!approverId || (!recountOperatorId && !ownerSelfCount) || !reviewerId) {
        window.alert('لا يمكن اعتماد التسوية قبل اكتمال بيانات العد والمراجع والمعتمد، أو تحقق حالة اعتماد المدير العام لجرده بنفسه. لم يتم تعديل المخزون.');
        return;
      }
      if (!isGeneralManager && approverId === recountOperatorId) {
        window.alert('لا يمكن لمنفذ إعادة العد اعتماد تسوية الجرد بنفسه. يجب أن يعتمدها المدير أو مسؤول آخر.');
        return;
      }
      if (!isGeneralManager && reviewerId === recountOperatorId) {
        window.alert('بيانات الجرد غير صحيحة: منفذ إعادة العد لا يمكنه مراجعة الجرد واعتماده.');
        return;
      }
    }
    if (stocktakeSession && verifiedRecountItem?.recountQuantity !== undefined && verifiedRecountItem.recountQuantity !== verifiedRecountItem.countedQuantity && verifiedRecountItem.thirdRecountQuantity === undefined && !(effectiveRole === 'مدير عام' && verifiedRecountItem.resolutionQuantity !== undefined && Boolean(verifiedRecountItem.resolutionReason?.trim()) && verifiedRecountItem.resolvedById && verifiedRecountItem.resolvedAt)) {
      window.alert('يوجد اختلاف بين العد الأول وإعادة العد. لا يمكن اعتماد التسوية قبل تسجيل عد ثالث مستقل أو قرار حسم موثق من المدير العام.'); return;
    }
    if (verifiedRecountItem?.thirdRecountQuantity !== undefined && verifiedRecountItem.thirdRecountQuantity !== verifiedRecountItem.countedQuantity && verifiedRecountItem.thirdRecountQuantity !== verifiedRecountItem.recountQuantity && (verifiedRecountItem.resolutionQuantity === undefined || !verifiedRecountItem.resolutionReason?.trim() || !verifiedRecountItem.resolvedById || !verifiedRecountItem.resolvedAt)) {
      window.alert('العد الثالث لا يحسم الاختلاف؛ يلزم قرار مدير موثق قبل التسوية.'); return;
    }
    if (stocktakeSession && !ownerSelfCount && (verifiedRecountItem?.recountQuantity === undefined || !verifiedRecountItem.recountedById)) {
      window.alert('لا يمكن اعتماد الفرق دون كمية إعادة عد محفوظة ومعرّف منفذها، إلا في حالة اعتماد المدير العام لجرده بنفسه. لم يتم تعديل المخزون.');
      return;
    }
    const approvedPhysicalQuantity = stocktakeSession ? (verifiedRecountItem!.resolutionQuantity ?? verifiedRecountItem!.thirdRecountQuantity ?? verifiedRecountItem!.recountQuantity ?? (ownerSelfCount ? verifiedRecountItem!.countedQuantity : undefined)!) : errorRecord.actualPhysicalStock;
    if (currentUser && effectiveRole !== 'مدير عام' && !effectivePermissions?.canManageInventory) {
      window.alert('اعتماد فروقات الجرد متاح للمالك أو الموظف الممنوح صلاحية إدارة المخزون.');
      return;
    }

    // Financial and employee-liability settlements must be posted through the
    // accounting/payroll source workflow; never disguise them as cash receipts.
    if (action !== 'تعديل رصيد المخزن') {
      window.alert('التسوية المالية أو تحميل أمين المخزن غير متاحين قبل ربطهما بقيد محاسبي ومستند اعتماد. لم يتم تسجيل أي حركة مالية.');
      return;
    }

    const targetPart = parts.find(p => p.id === errorRecord.partId);
    if (!targetPart) {
      window.alert('الصنف غير موجود. لم يتم اعتماد فرق الجرد.');
      return;
    }
    // Compare the selected warehouse snapshot, not the global item total.
    // Any intervening movement in that warehouse invalidates this count.
    const targetWarehouseId = normalizeWarehouseId(errorRecord.warehouseId);
    const currentWarehouseStock = availableIn(targetPart.stockQuantity, stockLevels, targetPart.id, targetWarehouseId);
    const snapshotWarehouseStock = errorRecord.snapshotWarehouseStock ?? errorRecord.systemStock;
    if (currentWarehouseStock !== snapshotWarehouseStock) {
      window.alert('رصيد المخزن تغيّر بعد تسجيل الجرد. أعد الجرد قبل اعتماد الفرق؛ لم يتم تعديل أي رصيد.');
      return;
    }
    // For a session-based stocktake, the independently saved recount is the
    // authoritative physical quantity. Never post the first count by mistake.
    const approvedDifference = approvedPhysicalQuantity - snapshotWarehouseStock;
    const adjustedWarehouseStock = currentWarehouseStock + approvedDifference;
    const adjustedStock = targetPart.stockQuantity + approvedDifference;
    if (!Number.isFinite(approvedPhysicalQuantity) || approvedPhysicalQuantity < 0
      || !Number.isFinite(adjustedWarehouseStock) || adjustedWarehouseStock < 0
      || adjustedWarehouseStock !== approvedPhysicalQuantity
      || !Number.isFinite(adjustedStock) || adjustedStock < 0) {
      window.alert('فرق الجرد لا ينتج رصيداً صحيحاً. لم يتم اعتماد التسوية.');
      return;
    }

    const now = new Date();
    const at = now.toISOString();
    const date = at.slice(0, 10);
    const updatedPart = { ...targetPart, stockQuantity: adjustedStock, updatedAt: date };
    const updatedRecord: InventoryDiscrepancyError = {
      ...errorRecord, actualPhysicalStock: approvedPhysicalQuantity, differenceQty: approvedDifference, estimatedFinancialImpact: Math.abs(approvedDifference) * (targetPart.costPrice || 0), isCorrected: true, correctionAction: action, correctedDate: date, correctedBy: currentUser?.employeeName || 'مدير النظام', stocktakeApprovedBy: currentUser?.employeeName || 'مدير النظام',
    };
    const nextParts = parts.map(p => p.id === targetPart.id ? updatedPart : p);
    const nextErrors = inventoryErrors.map(e => e.id === errorId ? updatedRecord : e);
    const nextStockLevels = adjustLevel(stockLevels, targetPart.id, targetWarehouseId, approvedDifference);
    const delta = adjustedStock - targetPart.stockQuantity;
    const movement: StockMovement = {
      id: `MOV-STOCKTAKE-${errorRecord.id}`, at, partId: targetPart.id,
      partNumber: targetPart.partNumber, partName: targetPart.name, type: 'adjustment',
      qtyDelta: delta, balanceAfter: adjustedStock, refId: errorRecord.id,
      refNumber: errorRecord.errorNumber, userName: currentUser?.employeeName || 'مدير النظام',
    };
    const audit: AuditEntry = {
      id: `AUD-STOCKTAKE-${errorRecord.id}`, at,
      userId: currentUser?.employeeId, userName: currentUser?.employeeName || 'مدير النظام',
      userRole: currentUser?.role, action: 'stock.adjust',
      entityId: errorRecord.id,
      summary: `اعتماد فرق جرد ${targetPart.name}: قبل التسوية ${targetPart.stockQuantity}، بعد التسوية ${adjustedStock}، الكمية الفعلية ${approvedPhysicalQuantity}. سبب الحسم: ${verifiedRecountItem?.resolutionReason || errorRecord.notes || 'اعتماد الجرد'}`,
      amount: delta,
    };
    const nextMovements = [movement, ...stockMovements].slice(0, MAX_LOG_ENTRIES);
    const nextAudit = [audit, ...auditLog].slice(0, MAX_LOG_ENTRIES);

    const relatedErrors = nextErrors.filter(e => e.stocktakeSessionId === errorRecord.stocktakeSessionId);
    const sessionFullyApproved = Boolean(stocktakeSession && relatedErrors.length > 0 && relatedErrors.every(e => e.isCorrected));
    const nextSessions = sessionFullyApproved
      ? stocktakeSessions.map(item => item.id === stocktakeSession!.id ? { ...item, status: 'approved' as const, approvedById: currentUser?.employeeId, approvedByName: currentUser?.employeeName || 'مدير النظام' } : item)
      : stocktakeSessions;
    // Persist all stocktake effects together so a partial local write cannot
    // leave the discrepancy marked corrected while stock remains unchanged.
    if (!persistChanges({
      parts: nextParts, inventoryErrors: nextErrors, stockLevels: nextStockLevels,
      stockMovements: nextMovements, auditLog: nextAudit,
      ...(sessionFullyApproved ? { stocktakeSessions: nextSessions } : {}),
    })) {
      window.alert('تعذر حفظ تسوية الجرد. لم يتم اعتمادها؛ راجع مساحة التخزين وخذ نسخة احتياطية.');
      return;
    }
    setParts(nextParts);
    setInventoryErrors(nextErrors);
    setStockLevels(nextStockLevels);
    setStockMovements(nextMovements);
    setAuditLog(nextAudit);
    if (sessionFullyApproved) setStocktakeSessions(nextSessions);
  };

  // Add Expense
  const handleAddExpense = (newExp: Expense) => {
    const canRecord = currentUser?.role === 'مدير عام' ||
      Boolean(effectivePermissions?.canManageExpenses || effectivePermissions?.canManageTreasury);
    if (!canRecord || !Number.isFinite(newExp.amount) || newExp.amount <= 0) return;
    if (requiresSpecificBankAccount(newExp.paymentMethod)) {
      const posting = createBankMovementEntry({
        id: `expense:${newExp.id}`, batchId: newExp.id, bankAccountId: newExp.bankAccountId || '',
        direction: 'out', amount: newExp.amount, date: newExp.date, reference: newExp.id,
        description: `مصروف بنكي: ${newExp.title}`,
      }, bankAccounts, bankLedgerEntries);
      if (posting.error || !posting.entry) { window.alert('اختر حساباً بنكياً نشطاً لتسجيل هذا المصروف.'); return; }
    }
    const expense: Expense = {
      ...newExp,
      bankLedgerEntryId: requiresSpecificBankAccount(newExp.paymentMethod) ? `expense:${newExp.id}` : undefined,
      recordedBy: currentUser?.employeeName || newExp.recordedBy || 'المحاسب',
    };
    if (!postAccountingDocument('expense', expense)) return;
    const tx: TreasuryTransaction = {
      id: `TX-EXP-${Date.now()}`,
      txNumber: uniqueTransactionNumber('TX-EX'),
      date: expense.date,
      time: new Date().toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' }),
      type: 'صرف',
      category: 'مصروفات تشغيلية',
      amount: expense.amount,
      paymentMethod: expense.paymentMethod,
      bankAccountId: expense.bankAccountId,
      balanceAfter: treasuryBalance - expense.amount,
      referenceId: expense.id,
      description: `مصروف: ${expense.title} (${expense.category})`,
      recordedBy: expense.recordedBy,
    };
    const nextExpenses = [expense, ...expenses];
    const nextTreasury = [tx, ...treasury];
    setExpenses(nextExpenses);
    setTreasury(nextTreasury);
    persistChanges({ expenses: nextExpenses, treasuryTransactions: nextTreasury });
    if (requiresSpecificBankAccount(expense.paymentMethod)) {
      const posting = createBankMovementEntry({
        id: `expense:${expense.id}`, batchId: expense.id, bankAccountId: expense.bankAccountId || '',
        direction: 'out', amount: expense.amount, date: expense.date, reference: expense.id,
        description: `مصروف بنكي: ${expense.title}`,
      }, bankAccounts, bankLedgerEntries);
      if (posting.entry) {
        const nextBankEntries = [posting.entry, ...bankLedgerEntries];
        setBankLedgerEntries(nextBankEntries);
        persistChanges({ bankLedgerEntries: nextBankEntries });
      }
    }
  };

  const handleAddOtherIncome = (input: { id: string; title: string; amount: number; date: string; paymentMethod: string; bankAccountId?: string }) => {
    const allowed = effectiveRole === 'مدير عام' || effectiveRole === 'محاسب مالي' || Boolean(effectivePermissions?.canManageTreasury);
    if (!allowed || !input.title.trim() || !Number.isFinite(input.amount) || input.amount <= 0) return;
    if (requiresSpecificBankAccount(input.paymentMethod)) {
      const posting = createBankMovementEntry({
        id: `other-income:${input.id}`, batchId: input.id, bankAccountId: input.bankAccountId || '',
        direction: 'in', amount: input.amount, date: input.date, reference: input.id,
        description: `إيراد آخر: ${input.title.trim()}`,
      }, bankAccounts, bankLedgerEntries);
      if (posting.error || !posting.entry) { window.alert('اختر حساباً بنكياً نشطاً لاستلام الإيراد.'); return; }
      const nextEntries = [posting.entry, ...bankLedgerEntries];
      setBankLedgerEntries(nextEntries);
      persistChanges({ bankLedgerEntries: nextEntries });
    }
    const tx: TreasuryTransaction = {
      id: `TX-OI-${input.id}`, txNumber: uniqueTransactionNumber('TX-OI'),
      date: input.date, time: new Date().toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' }),
      type: 'قبض', category: 'إيرادات أخرى', amount: input.amount, paymentMethod: input.paymentMethod,
      bankAccountId: input.bankAccountId, balanceAfter: treasuryBalance + input.amount,
      referenceId: input.id, description: `إيراد آخر: ${input.title.trim()}`,
      recordedBy: currentUser?.employeeName || 'المحاسب',
    };
    const nextTreasury = [tx, ...treasury];
    setTreasury(nextTreasury); persistChanges({ treasuryTransactions: nextTreasury });
    logAudit('treasury.income', `تسجيل إيراد آخر: ${input.title.trim()}`, input.id, input.amount);
  };

  const handleUpdateExpense = (updatedExpense: Expense) => {
    const allowed = currentUser?.role === 'مدير عام' || Boolean(effectivePermissions?.canManageExpenses || effectivePermissions?.canManageTreasury);
    const original = expenses.find(item => item.id === updatedExpense.id);
    if (!allowed || !original || !Number.isFinite(updatedExpense.amount) || updatedExpense.amount <= 0) return;
    const linkedTx = treasury.find(tx => tx.referenceId === original.id && tx.category === 'مصروفات تشغيلية');
    if (!linkedTx) { window.alert('تعذر العثور على سند الصرف المرتبط؛ لم يتم تعديل المصروف.'); return; }
    const now = new Date();
    const date = todayISO();
    const time = now.toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' });
    const oldBankEntryId = original.bankLedgerEntryId || (requiresSpecificBankAccount(original.paymentMethod) ? `expense:${original.id}` : undefined);
    let nextBankEntries = [...bankLedgerEntries];
    if (oldBankEntryId) {
      const oldEntry = nextBankEntries.find(entry => entry.id === oldBankEntryId);
      if (oldEntry) nextBankEntries = [{
        ...oldEntry, id: `expense-reversal:${original.id}:${Date.now()}`, batchId: original.id,
        direction: oldEntry.direction === 'out' ? 'in' : 'out', date, reference: original.id,
        description: `عكس قيد تعديل المصروف: ${original.title}`,
      }, ...nextBankEntries];
    }
    let newBankLedgerEntryId: string | undefined;
    if (requiresSpecificBankAccount(updatedExpense.paymentMethod)) {
      newBankLedgerEntryId = `expense-update:${updatedExpense.id}:${Date.now()}`;
      const posting = createBankMovementEntry({
        id: newBankLedgerEntryId, batchId: updatedExpense.id, bankAccountId: updatedExpense.bankAccountId || '',
        direction: 'out', amount: updatedExpense.amount, date: updatedExpense.date, reference: updatedExpense.id,
        description: `مصروف بنكي: ${updatedExpense.title}`,
      }, bankAccounts, nextBankEntries);
      if (posting.error || !posting.entry) { window.alert('اختر حساباً بنكياً نشطاً لتسجيل المصروف. لم يتم حفظ التعديل.'); return; }
      nextBankEntries = [posting.entry, ...nextBankEntries];
    }
    const nextExpense = { ...updatedExpense, bankLedgerEntryId: newBankLedgerEntryId, recordedBy: currentUser?.employeeName || updatedExpense.recordedBy };
    const nextExpenses = expenses.map(item => item.id === original.id ? nextExpense : item);
    const reversalTx: TreasuryTransaction = {
      id: `TX-EXP-REV-${Date.now()}`, txNumber: uniqueTransactionNumber('TX-EXR'),
      date, time, type: 'قبض', category: 'عكس مصروفات تشغيلية', amount: original.amount,
      paymentMethod: original.paymentMethod, bankAccountId: original.bankAccountId,
      balanceAfter: treasuryBalance + original.amount, referenceId: original.id,
      description: `عكس سند المصروف السابق قبل التعديل: ${original.title}`,
      recordedBy: currentUser?.employeeName || 'النظام',
    };
    const updatedTx: TreasuryTransaction = {
      id: `TX-EXP-UPD-${Date.now()}`, txNumber: uniqueTransactionNumber('TX-EXU'),
      date: updatedExpense.date, time, type: 'صرف', category: 'مصروفات تشغيلية', amount: updatedExpense.amount,
      paymentMethod: updatedExpense.paymentMethod, bankAccountId: updatedExpense.bankAccountId,
      balanceAfter: treasuryBalance + original.amount - updatedExpense.amount, referenceId: original.id,
      description: `مصروف معدل: ${updatedExpense.title} (${updatedExpense.category})`,
      recordedBy: nextExpense.recordedBy,
    };
    const nextTreasury = [updatedTx, reversalTx, ...treasury];
    setExpenses(nextExpenses); setTreasury(nextTreasury); setBankLedgerEntries(nextBankEntries);
    persistChanges({ expenses: nextExpenses, treasuryTransactions: nextTreasury, bankLedgerEntries: nextBankEntries });
    logAudit('expense.update', `تعديل المصروف: ${nextExpense.title} — تم عكس القيد السابق وإضافة القيد الجديد`, nextExpense.id, nextExpense.amount);
  };

  const handleDeleteExpense = (expenseId: string) => {
    const allowed = currentUser?.role === 'مدير عام' || Boolean(effectivePermissions?.canManageExpenses || effectivePermissions?.canManageTreasury);
    const original = expenses.find(item => item.id === expenseId);
    if (!allowed || !original) return;
    if (original.id.startsWith('EXP-') || original.id.includes('-FEE')) {
      window.alert('هذا المصروف ناتج عن تسوية مالية آلية ولا يمكن حذفه من سجل المصروفات.');
      return;
    }
    const linkedTx = treasury.find(tx => tx.referenceId === expenseId && tx.category === 'مصروفات تشغيلية');
    if (!linkedTx) { window.alert('تعذر العثور على سند الصرف المرتبط؛ لم يتم الحذف.'); return; }
    const date = todayISO();
    const time = new Date().toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' });
    const reversalTx: TreasuryTransaction = {
      id: `TX-EXP-DEL-${Date.now()}`, txNumber: uniqueTransactionNumber('TX-EXD'),
      date, time, type: 'قبض', category: 'عكس مصروفات تشغيلية', amount: original.amount,
      paymentMethod: original.paymentMethod, bankAccountId: original.bankAccountId,
      balanceAfter: treasuryBalance + original.amount, referenceId: expenseId,
      description: `عكس سند المصروف المحذوف: ${original.title}`,
      recordedBy: currentUser?.employeeName || 'النظام',
    };
    let nextBankEntries = [...bankLedgerEntries];
    const activeBankEntryId = original.bankLedgerEntryId || (requiresSpecificBankAccount(original.paymentMethod) ? `expense:${expenseId}` : undefined);
    if (activeBankEntryId) {
      const oldEntry = nextBankEntries.find(entry => entry.id === activeBankEntryId);
      if (oldEntry) nextBankEntries = [{
        ...oldEntry, id: `expense-delete-reversal:${expenseId}:${Date.now()}`, batchId: expenseId,
        direction: oldEntry.direction === 'out' ? 'in' : 'out', date, reference: expenseId,
        description: `عكس القيد البنكي للمصروف المحذوف: ${original.title}`,
      }, ...nextBankEntries];
    }
    const nextExpenses = expenses.filter(item => item.id !== expenseId);
    const nextTreasury = [reversalTx, ...treasury];
    setExpenses(nextExpenses); setTreasury(nextTreasury); setBankLedgerEntries(nextBankEntries);
    persistChanges({ expenses: nextExpenses, treasuryTransactions: nextTreasury, bankLedgerEntries: nextBankEntries });
    logAudit('expense.delete', `حذف المصروف: ${original.title} — تم إنشاء قيد عكسي مع الاحتفاظ بالتاريخ الأصلي`, expenseId, original.amount);
  };

  const handleAddBankAccount = (account: BankAccount) => {
    const validation = validateBankAccount(account, bankAccounts);
    if (validation) { window.alert('بيانات الحساب البنكي غير صالحة أو مكررة.'); return; }
    const updated = [account, ...bankAccounts];
    setBankAccounts(updated);
    persistChanges({ bankAccounts: updated });
  };

  const handleBankTransfer = (input: { id: string; sourceBankAccountId: string; destinationBankAccountId: string; amount: number; date: string; reference: string }): { ok: boolean; message?: string } => {
    const result = createBankTransferEntries(input, bankAccounts, bankLedgerEntries);
    if (result.error) {
      const messages: Record<string, string> = {
        BANK_TRANSFER_SOURCE_REQUIRED: 'اختر الحساب المصدر.',
        BANK_TRANSFER_DESTINATION_REQUIRED: 'اختر الحساب المستلم.',
        BANK_TRANSFER_SAME_ACCOUNT: 'يجب اختيار حسابين مختلفين.',
        BANK_TRANSFER_ACCOUNT_INACTIVE: 'الحساب المصدر أو المستلم غير موجود أو موقوف.',
        BANK_TRANSFER_DUPLICATE: 'تم تسجيل هذا التحويل من قبل.',
        BANK_TRANSFER_AMOUNT_INVALID: 'قيمة التحويل يجب أن تكون أكبر من صفر.',
        BANK_TRANSFER_DATE_INVALID: 'تاريخ التحويل غير صحيح.',
      };
      return { ok: false, message: messages[result.error] || 'بيانات التحويل غير صالحة.' };
    }
    if (!postAccountingDocument('bank.transfer', input)) return { ok: false, message: 'تعذر ترحيل التحويل البنكي محاسبياً.' };
    const nextEntries = [...result.entries, ...bankLedgerEntries];
    setBankLedgerEntries(nextEntries);
    persistChanges({ bankLedgerEntries: nextEntries });
    logAudit('bank.transfer', `تحويل بنكي بقيمة ${input.amount} ج.م من ${bankAccounts.find(a => a.id === input.sourceBankAccountId)?.name || ''} إلى ${bankAccounts.find(a => a.id === input.destinationBankAccountId)?.name || ''}`, input.id, input.amount);
    return { ok: true };
  };

  const handleTransferFunds = (input: {
    id: string; date: string; amount: number; sourceMethod: string; destinationMethod: string;
    sourceBankAccountId?: string; destinationBankAccountId?: string; reference?: string;
  }): { ok: boolean; message?: string } => {
    if (!input.id || !Number.isFinite(input.amount) || input.amount <= 0) return { ok: false, message: 'أدخل مبلغاً صحيحاً ورقم حركة صالحاً.' };
    if (!input.date || !input.sourceMethod || !input.destinationMethod) return { ok: false, message: 'حدد الحساب المصدر والمستلم والتاريخ.' };
    let sourceRail: ReturnType<typeof paymentAccountOf>, destinationRail: ReturnType<typeof paymentAccountOf>;
    try {
      sourceRail = paymentAccountOf(input.sourceMethod);
      destinationRail = paymentAccountOf(input.destinationMethod);
    } catch (error) { return { ok: false, message: error instanceof Error ? error.message : 'نوع الحساب غير معروف.' }; }
    if (sourceRail === 'credit' || destinationRail === 'credit') return { ok: false, message: 'لا يمكن التحويل إلى حساب آجل؛ اختر حساب سيولة.' };
    if (input.sourceMethod === input.destinationMethod
      && (sourceRail !== 'bank' || input.sourceBankAccountId === input.destinationBankAccountId)) {
      return { ok: false, message: 'اختر حسابين مختلفين.' };
    }
    const activeBank = (id?: string) => bankAccounts.find(account => account.id === id && account.active);
    if (sourceRail === 'bank' && !activeBank(input.sourceBankAccountId)) return { ok: false, message: 'اختر حساب البنك المصدر النشط.' };
    if (destinationRail === 'bank' && !activeBank(input.destinationBankAccountId)) return { ok: false, message: 'اختر حساب البنك المستلم النشط.' };
    if (treasury.some(tx => tx.referenceId === input.id)
      || bankLedgerEntries.some(entry => entry.batchId === input.id || entry.id.includes(input.id))) {
      return { ok: false, message: 'رقم الحركة مسجل من قبل؛ لم يتم تكرار التحويل.' };
    }
    const amount = round2(input.amount);
    const railBalance = (method: string, rail: ReturnType<typeof paymentAccountOf>, bankId?: string): number => {
      if (rail === 'bank') {
        const account = activeBank(bankId);
        return account ? summarizeBankAccount(account, bankLedgerEntries) : 0;
      }
      return treasury.reduce((sum, tx) => {
        let same = false;
        try {
          same = paymentAccountOf(tx.paymentMethod) === rail
            && (rail === 'cash' || (rail === 'wallet' && (method === 'فودافون كاش ومحافظ إلكترونية' || method === 'محفظة إلكترونية')) || tx.paymentMethod === method);
        } catch { same = false; }
        return same ? sum + (tx.type === 'قبض' ? tx.amount : -tx.amount) : sum;
      }, 0);
    };
    const sourceBalance = railBalance(input.sourceMethod, sourceRail, input.sourceBankAccountId);
    if (sourceBalance + 0.005 < amount) {
      return { ok: false, message: 'الرصيد المتاح في الحساب المصدر غير كافٍ. الرصيد الحالي: ' + sourceBalance.toLocaleString('en-US') + ' ج.م' };
    }
    const now = new Date();
    const by = currentUser?.employeeName || 'غير معروف';
    const nextTreasury: TreasuryTransaction[] = [];
    const nextBank: BankLedgerEntry[] = [];
    const makeTreasuryMovement = (method: string, type: 'قبض' | 'صرف', balanceAfter: number, suffix: string): TreasuryTransaction => ({
      id: 'FIN-TRF:' + input.id + ':' + suffix,
      txNumber: uniqueTransactionNumber('TX-TRF'),
      date: input.date,
      time: now.toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' }),
      type, category: 'تحويل بين الحسابات المالية', amount,
      paymentMethod: method, balanceAfter: round2(balanceAfter),
      referenceId: input.id,
      description: 'تحويل داخلي ' + (type === 'صرف' ? 'صادر إلى ' + input.destinationMethod : 'وارد من ' + input.sourceMethod)
        + (input.reference ? ' — مرجع: ' + input.reference : ''),
      recordedBy: by, at: now.toISOString(),
    });
    if (sourceRail === 'bank') {
      const created = createBankMovementEntry({
        id: 'finance-transfer:' + input.id + ':out', batchId: input.id,
        bankAccountId: input.sourceBankAccountId!, direction: 'out', amount,
        date: input.date, reference: input.reference || input.id, description: 'تحويل إلى ' + input.destinationMethod,
      }, bankAccounts, bankLedgerEntries);
      if (created.error || !created.entry) return { ok: false, message: 'تعذر إنشاء حركة الصرف من البنك المصدر.' };
      nextBank.push(created.entry);
    } else {
      nextTreasury.push(makeTreasuryMovement(input.sourceMethod, 'صرف', sourceBalance - amount, 'out'));
    }
    const destinationBalance = railBalance(input.destinationMethod, destinationRail, input.destinationBankAccountId);
    if (destinationRail === 'bank') {
      const created = createBankMovementEntry({
        id: 'finance-transfer:' + input.id + ':in', batchId: input.id,
        bankAccountId: input.destinationBankAccountId!, direction: 'in', amount,
        date: input.date, reference: input.reference || input.id, description: 'تحويل وارد من ' + input.sourceMethod,
      }, bankAccounts, [...bankLedgerEntries, ...nextBank]);
      if (created.error || !created.entry) return { ok: false, message: 'تعذر إنشاء حركة الإيداع في البنك المستلم.' };
      nextBank.push(created.entry);
    } else {
      nextTreasury.push(makeTreasuryMovement(input.destinationMethod, 'قبض', destinationBalance + amount, 'in'));
    }
    const document = { ...input, amount };
    if (!postAccountingDocument('finance.account-transfer', document)) return { ok: false, message: 'تم إيقاف التحويل لأن القيد المحاسبي لم يُعتمد.' };
    const saved = persistChanges({
      ...(nextTreasury.length ? { treasuryTransactions: [...nextTreasury, ...treasury] } : {}),
      ...(nextBank.length ? { bankLedgerEntries: [...nextBank, ...bankLedgerEntries] } : {}),
    });
    if (!saved) return { ok: false, message: 'تعذر حفظ دفاتر الحركة؛ راجع سجل الأستاذ قبل إعادة المحاولة.' };
    if (nextTreasury.length) {
      const updated = [...nextTreasury, ...treasury];
      setTreasury(updated);
      nextTreasury.forEach(tx => knownTreasuryIds.current.add(tx.id));
    }
    if (nextBank.length) setBankLedgerEntries([...nextBank, ...bankLedgerEntries]);
    logAudit('bank.transfer', 'تحويل داخلي ' + amount + ' ج.م من ' + input.sourceMethod + ' إلى ' + input.destinationMethod, input.id, amount);
    return { ok: true };
  };

  const handleSettleVisa = (batch: CardSettlementBatch): { ok: boolean; message?: string } => {
    const currentVisa = summarizeTreasury(treasury).accounts.find(a => a.key === 'visa')?.balance || 0;
    const outstanding = Math.max(0, currentVisa);
    if (batch.grossAmount > outstanding + 0.005) return { ok: false, message: 'قيمة التسوية أكبر من مستحقات الفيزا غير المسوّاة.' };
    const result = createCardSettlementEntries(batch, bankAccounts, cardSettlements);
    if (result.error) return { ok: false, message: result.error === 'SETTLEMENT_DUPLICATE' ? 'رقم التسوية مسجل من قبل.' : 'بيانات التسوية أو الحساب البنكي غير صالحة.' };
    if (!postAccountingDocument('bank.card-settlement', batch)) return { ok: false, message: 'تعذر ترحيل تسوية الفيزا محاسبياً.' };
    const nextSettlements = [batch, ...cardSettlements];
    const nextEntries = [...result.entries, ...bankLedgerEntries];
    const nextExpenses: Expense[] = batch.feeAmount > 0 ? [{
      id: `EXP-${batch.id}-FEE`, title: `عمولة تسوية فيزا — ${batch.processor}`,
      category: 'عمولات ورسوم بنكية', amount: batch.feeAmount, date: batch.settlementDate,
      paymentMethod: 'فيزا / بطاقة', notes: `مرجع التسوية: ${batch.reference} — مسجلة ضمن دفتر التسوية البنكية`,
      recordedBy: currentUser?.employeeName || 'النظام',
    }, ...expenses] : expenses;
    // قيّدان في دفتر الخزينة: إقفال إجمالي مستحقات الفيزا وإيداع الصافي بالبنك.
    // الفرق بينهما هو عمولة البنك، المسجلة كمصروف مستقل أعلاه.
    const settlementTime = new Date().toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' });
    const visaClearingTx: TreasuryTransaction = {
      id: `TX-VISA-CLEAR-${batch.id}`,
      txNumber: uniqueTransactionNumber('TX-VSC'),
      date: batch.settlementDate, time: settlementTime,
      type: 'صرف', category: 'تسوية مستحقات الفيزا',
      amount: batch.grossAmount, paymentMethod: 'فيزا / بطاقة',
      balanceAfter: treasuryBalance - batch.grossAmount,
      referenceId: batch.id, description: `إقفال مستحقات فيزا — مرجع ${batch.reference}`,
      recordedBy: currentUser?.employeeName || 'النظام',
    };
    const bankDepositTx: TreasuryTransaction = {
      id: `TX-VISA-BANK-${batch.id}`,
      txNumber: uniqueTransactionNumber('TX-VSB'),
      date: batch.settlementDate, time: settlementTime,
      type: 'قبض', category: 'إيداع صافي تسوية الفيزا بالبنك',
      amount: batch.netAmount, paymentMethod: 'تحويل بنكي',
      balanceAfter: treasuryBalance - batch.grossAmount + batch.netAmount,
      referenceId: batch.id, bankAccountId: batch.bankAccountId,
      description: `إيداع صافي تسوية الفيزا — ${batch.processor} — ${batch.reference}`,
      recordedBy: currentUser?.employeeName || 'النظام',
    };
    const nextTreasury = [bankDepositTx, visaClearingTx, ...treasury];
    setCardSettlements(nextSettlements); setBankLedgerEntries(nextEntries); setExpenses(nextExpenses); setTreasury(nextTreasury);
    persistChanges({
      cardSettlements: nextSettlements, bankLedgerEntries: nextEntries,
      expenses: nextExpenses, treasuryTransactions: nextTreasury,
    });
    logAudit('bank.settlement', `تسوية فيزا بقيمة ${batch.grossAmount} ج.م إلى ${bankAccounts.find(a => a.id === batch.bankAccountId)?.name || 'حساب بنكي'} — عمولة ${batch.feeAmount} ج.م`, batch.id, batch.grossAmount);
    return { ok: true };
  };

  // Active Notifications Count
  const activeNotificationsCount = useMemo(() => {
    const exhaustedStockCount = parts.filter(p => p.stockQuantity <= 0).length;
    const unresolvedErrors = inventoryErrors.filter(e => !e.isCorrected).length;
    const chequeAlerts = canAccessTab('cheques') ? attentionCount(cheques, todayISO(), 3) : 0; // يظهر فقط لمن يملك صلاحية الشيكات
    const bk = expiryBuckets(stockBatches, todayISO());
    const expiryAlerts = canAccessTab('tracking') ? bk.expired.length + bk.within30.length : 0;   // دفعات منتهية أو تنتهي خلال 30 يوماً
    return exhaustedStockCount + unresolvedErrors + chequeAlerts + expiryAlerts;
  }, [parts, inventoryErrors, cheques, stockBatches, effectiveRole, effectivePermissions]);

  // Auth / Login Handler
  const handleLoginSuccess = (session: UserSession, tenant: TenantLicense, emps: Employee[]) => {
    setCurrentUser(session);
    setActiveTenantId(tenant.tenantId);
    setActiveTenantIdState(tenant.tenantId);
    setEmployees(emps);
    setLicenses(loadTenantLicenses());
    reloadTenantData(tenant);
  };

  const handleLogout = () => {
    clearUserSession();
    setCurrentUser(null);
  };

  // Owner administration is isolated from the shop UI and is only rendered at /owner.
  // Production security still requires server-side authentication and API authorization.
  // ---- Back gesture / back button: never close the installed app by accident ----
  // Swiping from the screen edge (or pressing back) used to leave the app because it
  // has no browser history. Now back closes open dialogs, then returns to the home
  // page, and only a second back within 2 seconds actually leaves.
  const backStateRef = useRef({ tab: currentTab, anyModal: false });
  backStateRef.current = {
    tab: currentTab,
    anyModal:
      showInventoryErrors || showCarModels || showPhotoSharing || showExcelModal || showDeploymentGuide ||
      showNotifications || showVoiceAssistant || showInventoryAudit,
  };
  const lastBackRef = useRef(0);
  const [exitHint, setExitHint] = useState(false);

  useEffect(() => {
    try {
      window.history.pushState({ malvia: 'guard' }, '');
    } catch {
      return;
    }
    const onPop = () => {
      const { tab, anyModal } = backStateRef.current;
      if (!anyModal && tab === 'dashboard' && Date.now() - lastBackRef.current < 2000) {
        // second back in a row: really leave
        window.removeEventListener('popstate', onPop);
        window.history.back();
        return;
      }
      window.history.pushState({ malvia: 'guard' }, '');
      if (anyModal) {
        setShowInventoryErrors(false);
        setShowCarModels(false);
        setShowPhotoSharing(false);
        setShowExcelModal(false);
        setShowDeploymentGuide(false);
        setShowNotifications(false);
        setShowVoiceAssistant(false);
        setShowInventoryAudit(false);
      } else if (tab !== 'dashboard') {
        setCurrentTab('dashboard');
      } else {
        lastBackRef.current = Date.now();
        setExitHint(true);
        window.setTimeout(() => setExitHint(false), 2000);
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // صفحة صاحب المحل: كل الفروع / فرع واحد / مقارنة. بتفتح للمالك بس،
  // وبتقرا نفس بيانات النظام من غير أي نسخة تانية.
  // ?demo=1 بيعرض نفس الشاشات ببيانات وهمية محلية، من غير أي اتصال بقاعدة بيانات.
  if (window.location.pathname.replace(/\/$/, '') === '/branches') {
    const demoMode = new URLSearchParams(window.location.search).get('demo') === '1';
    const source = demoMode ? demoBranchData : { branches: null, warehouses, invoices, purchaseInvoices, expenses, treasury, stockLevels, parts };
    const branchMap = new Map<string, { id: string; name: string; active: boolean; createdAt: string }>();
    (source.branches || []).forEach(branch => branchMap.set(branch.id, branch));
    if (!demoMode) {
      warehouses.forEach(warehouse => {
        const id = warehouse.branchId || MAIN_BRANCH_ID;
        if (!branchMap.has(id)) {
          branchMap.set(id, { id, name: id === MAIN_BRANCH_ID ? 'الفرع الرئيسي' : (warehouse.branch || warehouse.name), active: true, createdAt: warehouse.createdAt });
        }
      });
      if (!branchMap.has(MAIN_BRANCH_ID)) branchMap.set(MAIN_BRANCH_ID, { id: MAIN_BRANCH_ID, name: 'الفرع الرئيسي', active: true, createdAt: '' });
    }
    const branchList = [...branchMap.values()];
    const branchLimit = demoMode ? branchList.length : Number(activeTenant?.branchLimit) || 1;
    const ownerOnly = demoMode || effectiveRole === 'مدير عام';
    return <div className="min-h-screen bg-slate-950 p-4">
      {demoMode && <div className="mx-auto mb-3 max-w-6xl rounded-xl border border-amber-600/40 bg-amber-950/20 p-3 text-xs text-amber-200">
        نسخة عرض ببيانات وهمية — مش بيانات محل حقيقي، ومفيش أي اتصال بقاعدة بيانات.
      </div>}
      {ownerOnly
        ? <BranchConsole
            branches={branchList}
            warehouses={source.warehouses}
            invoices={source.invoices}
            purchaseInvoices={source.purchaseInvoices}
            expenses={source.expenses}
            treasury={source.treasury}
            stockLevels={source.stockLevels}
            parts={source.parts}
            canSeeAllBranches={branchList.length > 1 && branchLimit > 1}
            currency={accountingCurrency}
          />
        : <div className="mx-auto mt-16 max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 text-center text-slate-200">
            <p className="text-sm">صفحة صاحب المحل متاحة للمالك فقط.</p>
            <a href="/" className="mt-4 inline-block rounded-lg bg-sky-600 px-4 py-2 text-sm text-white">رجوع للنظام</a>
          </div>}
    </div>;
  }

  if (window.location.pathname.replace(/\/$/, '') === '/owner') {
    return (
      <SuperAdminPortal
        isOpen={true}
        onClose={() => { fetch('/api/registry?auth=owner', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'logout' }) }).catch(() => {}).finally(() => window.location.replace('/')); }}
        licenses={licenses}
        activeTenantId={activeTenantId}
        onAuthenticated={async () => {
          const remote = await fetchRegistry();
          if (remote && remote.length > 0) { setLicenses(remote as TenantLicense[]); saveTenantLicenses(remote as TenantLicense[]); }
          else if (remote && remote.length === 0) {
            const demoKeys = new Set(INITIAL_TENANT_LICENSES.map(l => l.licenseKey.toUpperCase()));
            const mine = loadTenantLicenses().filter(l => !demoKeys.has(l.licenseKey.toUpperCase()));
            if (mine.length) { const result = await pushRegistry(mine); if (result.ok) { setLicenses(mine); saveTenantLicenses(mine); } }
          } else { window.alert('تعذر تحميل سجل المحلات: ' + syncSvc.lastRegistryError); }
        }}
        onUpdateLicenses={async (newLicenses) => {
          // Never report a renewal as successful until the central registry confirms it.
          const result = await pushRegistry(newLicenses);
          if (!result.ok) {
            window.alert('لم يتم حفظ التجديد في سجل التراخيص المركزي: ' + (result.error || 'خطأ غير معروف') + '. لم يتم اعتماد التغيير محلياً.');
            return;
          }
          setLicenses(newLicenses);
          saveTenantLicenses(newLicenses);
          window.alert('تم حفظ تحديث الترخيص في السجل المركزي بنجاح.');
        }}
        onSelectTenant={(tenantId) => { setActiveTenantId(tenantId); setActiveTenantIdState(tenantId); window.location.replace('/'); }}
      />
    );
  }

  // Check if license is locked or device needs activation
  const deviceSavedLicenseKey = getDeviceSavedLicenseKey();
  if (!activeTenant || (!currentUser && !deviceSavedLicenseKey && showActivationGateway)) {
    return (
      <TenantActivationGateway
        isOpen={true}
        licenses={licenses}
        currentLicense={activeTenant}
        onActivateKey={(key: string) => {
          const found = licenses.find(l => l.licenseKey.toUpperCase() === key.trim().toUpperCase());
          if (found) {
            saveDeviceLicenseKey(found.licenseKey);
            setActiveTenantId(found.tenantId);
            setActiveTenantIdState(found.tenantId);
            reloadTenantData(found);
            setShowActivationGateway(false);
            return { success: true, message: 'تم تفعيل المحل بنجاح', license: found };
          }
          return { success: false, message: 'مفتاح الترخيص غير صحيح' };
        }}
      />
    );
  }

  // If no user is logged in for this shop, display shop login view
  if (!currentUser) {
    return (
      <ShopLoginView
        licenses={licenses}
        onLoginSuccess={handleLoginSuccess}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-amber-500 selection:text-slate-950 pb-20 lg:pb-0" dir="rtl">
      <SyncBadge />
      {syncWarningMessage && (
        <div role="alert" className="fixed top-4 inset-x-3 z-[100] mx-auto max-w-2xl rounded-2xl border border-amber-500/50 bg-slate-900 p-4 text-white shadow-2xl">
          <div className="mb-2 flex items-center justify-between gap-3">
            <strong className="text-sm text-amber-300">تنبيه سلامة السجل المالي — المزامنة مستمرة</strong>
            <button type="button" onClick={() => setSyncWarningMessage(null)} className="rounded-lg px-2 py-1 text-xs font-bold text-slate-300 hover:bg-slate-700">إغلاق</button>
          </div>
          <p className="whitespace-pre-wrap text-xs leading-6 text-slate-200">{syncWarningMessage}</p>
        </div>
      )}
      {exitHint && (
        <div className="fixed bottom-24 lg:bottom-8 inset-x-0 z-[70] flex justify-center pointer-events-none">
          <div className="px-4 py-2 rounded-full bg-neutral-800 border border-neutral-700 text-xs font-bold text-white shadow-2xl">
            اضغط رجوع مرة أخرى للخروج من التطبيق
          </div>
        </div>
      )}
      
      {/* Sidebar + Top Bar + Mobile Bottom Bar (wraps the page content) */}
      <Navigation
        simpleMode={simpleMode}
        canAccessTab={canAccessTab}
        canManageInventory={canManageInventoryNow}
        currentTab={currentTab}
        onTabChange={setCurrentTab}
        activeNotificationsCount={activeNotificationsCount}
        onOpenNotifications={() => setShowNotifications(true)}
        onOpenVoiceAssistant={() => setShowVoiceAssistant(true)}
        onOpenDeploymentGuide={() => setShowDeploymentGuide(true)}
        onOpenInventoryAudit={() => { if (canUseInventoryFeature) setShowBarcodeStocktake(true); }}
        onOpenInventoryErrors={() => { if (canUseInventoryFeature) setShowInventoryErrors(true); }}
        onOpenCarModels={() => setShowCarModels(true)}
        onOpenPhotoSharing={() => setShowPhotoSharing(true)}
        onOpenExcelModal={() => setShowExcelModal(true)}
        onLogout={handleLogout}
        currentUser={currentUser}
        shopName={activeTenant.companyName}
      >
        {/* Main View Router */}
        {!viewTab && (
          <div className="p-6 rounded-2xl bg-surface-1 border border-rose-500/30 text-sm text-rose-300 font-bold">
            ليس لديك صلاحية فتح هذه الشاشة. تواصل مع المدير لتعديل صلاحياتك.
          </div>
        )}

        {viewTab === 'dashboard' && effectiveRole === 'مدير عام' && (
          <a href="/branches" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-sky-500/40 bg-sky-950/30 p-4 text-sm text-sky-100">
            <span>صفحة صاحب المحل — كل الفروع، فرع واحد، ومقارنة بينهم</span>
            <span className="rounded-lg bg-sky-600 px-3 py-1.5 font-bold text-white">افتح</span>
          </a>
        )}

        {viewTab === 'dashboard' && (
          <HomeDashboard
            parts={parts}
            invoices={invoices}
            treasuryTransactions={treasury}
            onOpenTreasuryReports={() => setCurrentTab('finance')}
            currentSession={currentUser && effectiveRole && effectivePermissions ? { ...currentUser, role: effectiveRole, permissions: effectivePermissions } : currentUser}
            onChangeTab={setCurrentTab}
            canAccessTab={canAccessTab}
            onOpenInvoiceModal={(inv) => setSelectedInvoiceForDetail(inv)}
            onAddNewPart={() => setCurrentTab('inventory')}
            onQuickSalePart={(part) => {
              handleAddToCart(part);
              setCurrentTab('pos');
            }}
            onOpenNotifications={() => setShowNotifications(true)}
            onOpenVoiceAssistant={() => setShowVoiceAssistant(true)}
                onOpenInventoryErrors={() => setShowInventoryErrors(true)}
            onOpenPhotoSharing={() => setShowPhotoSharing(true)}
            onOpenExcelModal={() => setShowExcelModal(true)}
          />
        )}

        {viewTab === 'pos' && (
          <QuickPosView
            parts={parts}
            carModels={carModels}
            invoices={invoices}
            carBrands={carBrands}
            onAddBrand={handleAddBrand}
            onRemoveBrand={handleRemoveBrand}
            customers={customersWithPoints}
            cart={cart}
            onAddToCart={handleAddToCart}
            onUpdateCartQuantity={handleUpdateCartQuantity}
            onUpdateCartPrice={handleUpdateCartPrice}
            onRemoveFromCart={handleRemoveFromCart}
            onClearCart={handleClearCart}
            onCheckoutComplete={handleCreateInvoice}
            salesDrafts={salesDrafts}
            resumeSalesDraft={resumeSalesDraft}
            onSaveSalesDraft={(draft) => {
              setSalesDrafts(prev => {
                const updated = [draft, ...prev.filter(item => item.id !== draft.id)];
                persistChanges({ salesDrafts: updated });
                return updated;
              });
            }}
            onResumeSalesDraft={(draft) => {
              setCart(draft.items.map(item => ({ ...item, part: parts.find(part => part.id === item.part.id) || item.part })));
              setResumeSalesDraft(draft);
              setCurrentTab('pos');
            }}
            onResumeSalesDraftApplied={() => setResumeSalesDraft(null)}
            onDeleteSalesDraft={(draftId) => {
              setSalesDrafts(prev => {
                const updated = prev.filter(item => item.id !== draftId);
                persistChanges({ salesDrafts: updated });
                return updated;
              });
            }}
            bankAccounts={bankAccounts}
            vatRate={settings.vatRate}
            taxRegistered={settings.taxRegistered}
            pricesIncludeVat={settings.pricesIncludeVat}
            canSellBelowCost={currentUser?.role === 'مدير عام'}
            employees={employees}
            maxDiscountPercent={10}
            warehouses={warehouses}
            stockLevels={stockLevels}
            loyalty={resolveLoyalty(settings.loyalty)}
            onAddCustomer={handleAddCustomer}
            serialUnits={serialUnits}
            stockBatches={stockBatches}
            cashierName={currentUser?.employeeName}
            cashierId={currentUser?.employeeId}
            onOpenVoiceAssistant={simpleMode ? undefined : () => setShowVoiceAssistant(true)}
            onOpenReturns={() => setCurrentTab('invoices')}
            shiftOpen={Boolean(openShift)}
            shiftRequired={Boolean(settings.requireShiftForSales)}
            onOpenShifts={() => setCurrentTab('shifts')}
          />
        )}

        {viewTab === 'lowstock' && (
          <LowStockView
            parts={parts}
            canManage={canManageInventoryNow}
            onUpdateStock={handleUpdateStock}
            onNavigateToInventory={() => setCurrentTab('inventory')}
          />
        )}

        {viewTab === 'warehouses' && (
          <WarehousesView
            warehouses={warehouses}
            parts={parts}
            stockLevels={stockLevels}
            transfers={stockTransfers}
            canManage={currentUser?.role === 'مدير عام' || Boolean(currentUser?.permissions?.canManageInventory)}
            onSaveWarehouse={handleSaveWarehouse}
            onTransfer={handleCreateTransfer}
          />
        )}

        {viewTab === 'tracking' && (
          <TrackingView
            parts={parts}
            batches={stockBatches}
            units={serialUnits}
            onSetTracking={handleSetTracking}
            onAddBatch={handleAddBatch}
            onWriteOff={handleWriteOffBatch}
            onRegisterSerials={handleRegisterSerials}
            onScrapSerial={handleScrapSerial}
          />
        )}

        {viewTab === 'cheques' && (
          <ChequesView
            cheques={cheques}
            customers={customers}
            suppliers={suppliers}
            onAdd={handleAddCheque}
            onAction={handleChequeAction}
            bankAccounts={bankAccounts}
            canRegister={currentUser?.role === 'مدير عام' || Boolean(effectivePermissions?.canRegisterCheques || effectivePermissions?.canManageTreasury)}
            canManageLifecycle={currentUser?.role === 'مدير عام' || Boolean(effectivePermissions?.canManageChequeLifecycle || effectivePermissions?.canManageTreasury)}
          />
        )}

        {viewTab === 'shifts' && (
          <ShiftsView
            shifts={shifts}
            treasury={treasury}
            isManager={currentUser?.role === 'مدير عام' || Boolean(effectivePermissions?.canManageTreasury)}
            canViewCashBalances={currentUser?.role === 'مدير عام' || Boolean(effectivePermissions?.canViewCashBalances)}
            currentUserName={currentUser?.employeeName || ''}
            requireShiftForSales={Boolean(settings.requireShiftForSales)}
            openShiftsCount={openShiftsCount}
            onOpenShift={handleOpenShift}
            onCloseShift={handleCloseShift}
            onAcceptHandover={handleAcceptShiftHandover}
            currentUserId={currentUser?.employeeId || ''}
            onToggleRequireShift={handleToggleRequireShift}
          />
        )}

        {viewTab === 'inventory' && (
          <InventoryView
            parts={parts}
            invoices={invoices}
            purchaseInvoices={purchaseInvoices}
            salesReturns={salesReturns}
            purchaseReturns={purchaseReturns}
            carBrands={carBrands}
            onAddBrand={handleAddBrand}
            onRemoveBrand={handleRemoveBrand}
            onAddNewPart={handleAddPart}
            onUpdateStock={handleUpdateStock}
            employees={employees}
            onDeletePart={handleDeletePart}
            onUpdatePartPrices={handleUpdatePartPrices}
            onUpdatePart={handleUpdatePart}
            ownerLicenseKey={activeTenant?.licenseKey || ''}
            onQuickSalePart={(part) => {
              handleAddToCart(part);
              setCurrentTab('pos');
            }}
            onOpenPhotoSharing={() => setShowPhotoSharing(true)}
            onOpenExcelModal={() => setShowExcelModal(true)}
            onOpenInventoryErrors={() => { if (canUseInventoryFeature) setShowInventoryErrors(true); }}
            onOpenBarcodeStocktake={() => { if (canUseInventoryFeature) setShowBarcodeStocktake(true); }}
          />
        )}

        {viewTab === 'invoices' && (
          <InvoicesView
            employees={employees}
            currentUserRole={currentUser?.role}
            currentUserName={currentUser?.employeeName}
            onVoidInvoice={handleVoidInvoice}
            invoices={invoices}
            salesReturns={salesReturns}
            onOpenInvoiceModal={(inv: Invoice) => setSelectedInvoiceForDetail(inv)}
            onSalesReturn={handleAddSalesReturn}
            onDeleteSalesReturn={handleDeleteSalesReturn}
          />
        )}

        {viewTab === 'purchases' && (
          <PurchasesView
            carBrands={carBrands.filter(b => b !== GENERAL_BRAND)}
            purchaseInvoices={purchaseInvoices}
            purchaseReturns={purchaseReturns}
            purchaseRequisitions={purchaseRequisitions}
            onUpdatePurchaseRequisition={handleUpdatePurchaseRequisition}
            suppliers={suppliers}
            warehouses={warehouses}
            serialUnits={serialUnits}
            parts={parts}
            treasuryBalance={treasuryBalance}
            onAddPurchaseInvoice={handleAddPurchaseInvoice}
            onReceivePurchaseInvoice={handleReceivePurchaseInvoice}
            onCancelPendingPurchaseInvoice={handleCancelPendingPurchaseInvoice}
            bankAccounts={bankAccounts}
            onPurchaseReturn={handleAddPurchaseReturn}
            onDeletePurchaseReturn={handleDeletePurchaseReturn}
            canReceiveOnly={currentUser?.role !== 'مدير عام' && Boolean(effectivePermissions?.canReceivePurchases && !effectivePermissions?.canManagePurchases)}
            onAddSupplier={(newSup: Supplier) => {
              setSuppliers(prev => {
                const updated = [newSup, ...prev];
                persistChanges({ suppliers: updated });
                return updated;
              });
            }}
          />
        )}

        {viewTab === 'customers' && (
          <CustomersView
            customers={customersWithPoints}
            invoices={invoices}
            bankAccounts={bankAccounts}
            onAddCustomer={handleAddCustomer}
            loyaltyEnabled={resolveLoyalty(settings.loyalty).enabled}
            canAdjustLoyalty={effectiveRole === 'مدير عام'}
            loyaltyEntries={loyaltyLedger}
            onAdjustLoyalty={handleAdjustLoyalty}
            onUpdateCustomer={(updatedCustomer: Customer) => {
              const previous = customers.find(c => c.id === updatedCustomer.id);
              if (!previous) return;
              logAudit('customer.update', `تعديل بيانات العميل/الورشة: ${previous.name} ← ${updatedCustomer.name}`, updatedCustomer.id);
              setCustomers(prev => {
                const updated = prev.map(c => c.id === updatedCustomer.id ? { ...c, name: updatedCustomer.name, phone: updatedCustomer.phone, type: updatedCustomer.type, creditLimit: updatedCustomer.creditLimit } : c);
                persistChanges({ customers: updated });
                return updated;
              });
            }}
            onArchiveCustomer={(customerId: string) => {
              const customer = customers.find(c => c.id === customerId);
              if (!customer) return;
              if (customer.balance > 0.005 || (customer.chequesPending ?? 0) > 0.005) {
                window.alert('لا يمكن حذف الحساب لوجود مديونية أو شيكات تحت التحصيل. قم بتسوية الرصيد أولاً.');
                return;
              }
              if (!window.confirm(`تأكيد حذف/أرشفة «${customer.name}»؟ سيتم إخفاء الحساب من البيع مع الاحتفاظ بالفواتير والسجلات السابقة.`)) return;
              logAudit('customer.archive', `أرشفة حساب العميل/الورشة: ${customer.name}`, customerId);
              setCustomers(prev => {
                const updated = prev.map(c => c.id === customerId ? { ...c, isArchived: true } : c);
                persistChanges({ customers: updated });
                return updated;
              });
            }}
            onUpdateCreditLimit={(customerId: string, limit: number) => {
              const cust = customers.find(c => c.id === customerId);
              logAudit('customer.credit_limit', `حد ائتمان ${cust?.name || customerId}: ${limit > 0 ? limit + ' ج.م' : 'غير محدود'}`, customerId, limit);
              setCustomers(prev => {
                const updated = prev.map(c => c.id === customerId ? { ...c, creditLimit: limit } : c);
                persistChanges({ customers: updated });
                return updated;
              });
            }}
            onSettleBalance={(customerId: string, amount: number, paymentMethod = 'نقدي', bankAccountId?: string) => {
              const cust = customers.find(c => c.id === customerId);
              if (!cust || !Number.isFinite(amount) || amount <= 0 || amount > cust.balance + 0.005) {
                window.alert('قيمة التحصيل غير صحيحة أو أكبر من رصيد العميل المستحق.');
                return;
              }
              if (requiresSpecificBankAccount(paymentMethod) && !bankAccounts.some(account => account.id === bankAccountId && account.active)) {
                window.alert('اختر حساباً بنكياً نشطاً قبل اعتماد التحصيل.'); return;
              }
              const receiptNumber = uniqueTransactionNumber('RCPT');
              const collectedAt = new Date();
              const collectedDate = todayISO();
              const collectedTime = collectedAt.toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' });
              const customerReceipt: CustomerPayment = {
                id: receiptNumber, receiptNumber, customerId, customerName: cust.name,
                amount, paymentDate: collectedDate, paymentMethod,
                treasuryTarget: bankAccountId || 'cash', recordedBy: currentUser?.employeeName || 'الكاشير',
              };
              if (!postAccountingDocument('customer.receipt', customerReceipt)) return;
              // Allocate collections to this customer's oldest open credit invoices (FIFO).
              setInvoices(prev => {
                let remaining = amount;
                const indices = prev.map((invoice, index) => ({ invoice, index }))
                  .filter(({ invoice }) => invoice.customerId === customerId && invoice.status !== 'ملغاة')
                  .sort((a, b) => a.invoice.date.localeCompare(b.invoice.date));
                const next = [...prev];
                for (const { invoice, index } of indices) {
                  if (remaining <= 0.005) break;
                  const originalCredit = invoice.creditAmount ?? (invoice.payments?.filter(payment => isCreditPayment(String(payment.method))).reduce((sum, payment) => sum + payment.amount, 0)
                    ?? (isCreditPayment(String(invoice.paymentMethod)) ? invoice.grandTotal : 0));
                  const alreadySettled = (invoice.settlementPayments || []).reduce((sum, payment) => sum + payment.amount, 0);
                  const creditReturns = salesReturns.filter(ret => ret.invoiceId === invoice.id && ret.refundMethod === 'خصم من رصيد العميل الآجل').reduce((sum, ret) => sum + ret.totalRefundAmount, 0);
                  const outstanding = Math.max(0, originalCredit - alreadySettled - creditReturns);
                  if (outstanding <= 0.005) continue;
                  const applied = Math.min(remaining, outstanding);
                  const settlementPayments = [...(invoice.settlementPayments || []), {
                    amount: applied, date: collectedDate, time: collectedTime, paymentMethod, receiptNumber,
                  }];
                  const newOutstanding = Math.max(0, outstanding - applied);
                  const paymentStatus = newOutstanding <= 0.005 ? 'مسددة' as const
                    : alreadySettled + applied > 0 ? 'مسددة جزئياً' as const : 'آجلة' as const;
                  next[index] = {
                    ...invoice,
                    settlementPayments,
                    paymentStatus,
                    status: invoice.status === 'مرتجع جزئي' || invoice.status === 'مرتجع كلي'
                      ? invoice.status
                      : paymentStatus,
                  };
                  remaining -= applied;
                }
                persistChanges({ invoices: next });
                return next;
              });
              logAudit('customer.collect', `تحصيل ${amount} ج.م من ${cust?.name || customerId}`, customerId, amount);
              setCustomers(prev => {
                const updated = prev.map(c => c.id === customerId ? { ...c, balance: Math.max(0, c.balance - amount) } : c);
                persistChanges({ customers: updated });
                return updated;
              });
              // التحصيل من العميل يدخل الخزنة (كان لا يُسجَّل في الخزنة)
              const tx: TreasuryTransaction = {
                id: `TX-CUST-${Date.now()}`,
                txNumber: receiptNumber,
                date: todayISO(),
                time: new Date().toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' }),
                type: 'قبض',
                category: 'تحصيل من عميل / ورشة',
                amount,
                paymentMethod: paymentMethod as PaymentMethod,
                bankAccountId: requiresSpecificBankAccount(paymentMethod) ? bankAccountId : undefined,
                balanceAfter: treasuryBalance + amount,
                referenceId: customerId,
                description: `تحصيل من عميل: ${cust?.name || customerId}`,
                recordedBy: currentUser?.employeeName || 'الكاشير'
              };
              setTreasury(prev => {
                const updated = [tx, ...prev];
                persistChanges({ treasuryTransactions: updated });
                return updated;
              });
              if (requiresSpecificBankAccount(paymentMethod)) {
                const posting = createBankMovementEntry({
                  id: `customer-collection:${receiptNumber}`, batchId: receiptNumber,
                  bankAccountId: bankAccountId || '', direction: 'in', amount, date: collectedDate,
                  reference: receiptNumber, description: `تحصيل من العميل ${cust.name}`,
                }, bankAccounts, bankLedgerEntries);
                if (posting.entry) {
                  const nextEntries = [posting.entry, ...bankLedgerEntries];
                  setBankLedgerEntries(nextEntries); persistChanges({ bankLedgerEntries: nextEntries });
                }
              }
            }}
          />
        )}

        {viewTab === 'suppliers' && (
          <SuppliersView
            suppliers={suppliers}
            bankAccounts={bankAccounts}
            supplierPayments={supplierPayments}
            supplierPaymentSchedules={supplierPaymentSchedules}
            onChangeSupplierPaymentSchedules={(next) => { setSupplierPaymentSchedules(next); persistChanges({ supplierPaymentSchedules: next }); }}
            purchaseInvoices={purchaseInvoices}
            purchaseReturns={purchaseReturns}
            treasuryBalance={treasuryBalance}
            onUpdateSupplier={(updatedSupplier) => {
              setSuppliers(prev => { const updated = prev.map(s => s.id === updatedSupplier.id ? updatedSupplier : s); persistChanges({ suppliers: updated }); return updated; });
            }}
            onAddPurchaseReturn={handleAddPurchaseReturn}
            onSettlePurchaseReturn={handleSettlePurchaseReturn}
            onAddSupplier={(newSup: Supplier) => {
              setSuppliers(prev => {
                const updated = [newSup, ...prev];
                persistChanges({ suppliers: updated });
                return updated;
              });
            }}
            onSettleSupplierPayment={(supplierId, amount, paymentDate, paymentMethod, _treasurySource, notes, scheduleId, bankAccountId) => {
              const reject = (message: string) => { window.alert(message); return false; };
              const supplier = suppliers.find(s => s.id === supplierId);
              const schedule = scheduleId ? supplierPaymentSchedules.find(x => x.id === scheduleId) : undefined;
              if (!supplier || !Number.isFinite(amount) || amount <= 0) return reject('بيانات السداد غير صحيحة.');
              const scheduleState = schedule ? getSupplierSchedulePaymentState(schedule, supplierPayments) : undefined;
              if (scheduleId && (!schedule || !scheduleState || scheduleState.status === 'cancelled' || scheduleState.status === 'paid')) {
                return reject('هذا القسط ملغى أو تم سداده بالفعل.');
              }
              // Accept an amount above this installment: close the installment and
              // let the supplier's remaining debt/store-credit calculation absorb the excess.

              const stamp = Date.now();
              const paymentId = 'SP-' + stamp + '-' + Math.random().toString(36).slice(2,7);
              const txId = 'TX-SUPP-' + stamp + '-' + Math.random().toString(36).slice(2,7);
              let bankPostingEntry: (typeof bankLedgerEntries)[number] | undefined;
              if (requiresSpecificBankAccount(paymentMethod)) {
                const posting = createBankMovementEntry({
                  id: 'supplier-payment:' + paymentId, batchId: paymentId, bankAccountId: bankAccountId || '',
                  direction: 'out', amount, date: paymentDate, reference: paymentId,
                  description: 'سداد مورد ' + supplier.name,
                }, bankAccounts, bankLedgerEntries);
                if (posting.error || !posting.entry) return reject('اختر حساباً بنكياً نشطاً قبل اعتماد السداد.');
                bankPostingEntry = posting.entry;
              }

              const debt = supplier.deferredDebt ?? supplier.balance ?? 0;
              const newDebt = Math.max(0, debt - amount);
              const overpaid = Math.max(0, amount - debt);
              const updatedSuppliers = suppliers.map(s => s.id === supplierId
                ? { ...s, balance: newDebt, deferredDebt: newDebt, storeCredit: (s.storeCredit || 0) + overpaid, totalPaid: (s.totalPaid || 0) + amount, lastPaymentDate: paymentDate }
                : s);
              const payableApplied = Math.min(amount, Math.max(0, debt));
              const paymentRecord: SupplierPayment = {
                id: paymentId, paymentNumber: paymentId.slice(-6), supplierId, supplierName: supplier.name,
                amount, payableApplied, paymentDate, paymentMethod, treasurySource: _treasurySource, bankAccountId, notes,
                recordedBy: currentUser?.employeeName || 'مسؤول المشتريات', scheduleId,
              };
              if (!postAccountingDocument('supplier.payment', paymentRecord)) return reject('تعذر ترحيل سداد المورد محاسبياً؛ لم يتم اعتماد السداد.');
              const tx: TreasuryTransaction = {
                id: txId, txNumber: uniqueTransactionNumber('TX-S'), date: paymentDate,
                time: new Date().toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' }),
                type: 'صرف', category: 'سداد دفعة لمورد', amount, paymentMethod: paymentMethod as PaymentMethod,
                balanceAfter: treasuryBalance - amount, referenceId: paymentId,
                bankAccountId, description: 'سداد مورد #' + supplierId + ': ' + notes,
                recordedBy: currentUser?.employeeName || 'مسؤول المشتريات',
              };
              const updatedPayments = [paymentRecord, ...supplierPayments];
              const updatedTreasury = [tx, ...treasury];
              const updatedBankEntries = bankPostingEntry ? [bankPostingEntry, ...bankLedgerEntries] : bankLedgerEntries;
              const updatedSchedules = schedule
                ? supplierPaymentSchedules.map(item => item.id === schedule.id
                    ? (applySupplierSchedulePayment(item, supplierPayments, amount, paymentId, txId, new Date().toISOString()) || item)
                    : item)
                : supplierPaymentSchedules;

              const saved = persistChanges({
                suppliers: updatedSuppliers,
                supplierPayments: updatedPayments,
                treasuryTransactions: updatedTreasury,
                ...(schedule ? { supplierPaymentSchedules: updatedSchedules } : {}),
                ...(bankPostingEntry ? { bankLedgerEntries: updatedBankEntries } : {}),
              });
              if (!saved) return reject('تعذّر حفظ السداد محلياً. لم يتم اعتماد العملية؛ حاول مرة أخرى بعد التأكد من مساحة الجهاز.');

              setSuppliers(updatedSuppliers);
              setSupplierPayments(updatedPayments);
              setTreasury(updatedTreasury);
              if (schedule) setSupplierPaymentSchedules(updatedSchedules);
              if (bankPostingEntry) setBankLedgerEntries(updatedBankEntries);
              return true;
            }}
          />
        )}

        {viewTab === 'finance' && (
          <FinanceView
            auditLog={auditLog}
            stockMovements={stockMovements}
            invoices={invoices}
            parts={parts}
            customers={customers}
            suppliers={suppliers}
            salesReturns={salesReturns}
            purchaseInvoices={purchaseInvoices}
            purchaseReturns={purchaseReturns}
            taxRegistered={Boolean(settings.taxRegistered)}
            expenses={expenses}
            partners={partners}
            distributions={[]}
            treasuryTransactions={treasury}
            shifts={shifts}
            treasuryBalance={treasuryBalance}
            onAddExpense={handleAddExpense}
            onUpdateExpense={handleUpdateExpense}
            onDeleteExpense={handleDeleteExpense}
            onAddOtherIncome={handleAddOtherIncome}
            bankAccounts={bankAccounts}
            cardSettlements={cardSettlements}
            bankLedgerEntries={bankLedgerEntries}
            openingBalances={openingBalances}
            canManageOpeningBalances={canManageCapital}
            accountingTenantId={activeTenant?.tenantId || ''}
            accountingLicenseKey={activeTenant?.licenseKey || ''}
            accountingBranchId="MAIN"
            accountingCurrency={accountingCurrency}
            accountingAccounts={accountingAccounts}
            accountingPeriods={accountingPeriods}
            accountingJournalEntries={accountingJournalEntries}
            canManageAccounting={effectiveRole === 'مدير عام' || Boolean(effectivePermissions?.canPostAccountingJournal)}
            onSaveAccounting={(updates) => {
              if (!activeTenant?.tenantId) return false;
              const saved = persistChanges({
                ...(updates.accounts ? { accountingAccounts: updates.accounts } : {}),
                ...(updates.periods ? { accountingPeriods: updates.periods } : {}),
                ...(updates.entries ? { accountingJournalEntries: updates.entries } : {}),
              });
              if (!saved) return false;
              if (updates.accounts) setAccountingAccounts(updates.accounts);
              if (updates.periods) setAccountingPeriods(updates.periods);
              if (updates.entries) setAccountingJournalEntries(updates.entries);
              return true;
            }}
            currentUserName={currentUser?.employeeName || 'المدير العام'}
            onApproveOpeningBalances={(record: OpeningBalanceRecord) => {
              if (!canManageCapital) return false;
              const alreadyApproved = openingBalances.find(item => item.status === 'approved');
              if (alreadyApproved) {
                if (alreadyApproved.id !== record.id) { window.alert('يوجد سجل افتتاحي معتمد مختلف. تم إيقاف الإصلاح لحماية البيانات.'); return false; }
                const accountingContext = { tenantId: activeTenant.tenantId, branchId: 'MAIN', currency: accountingCurrency };
                const defaults = createDefaultChartOfAccounts(accountingContext);
                const accounts = [...accountingAccounts];
                const ensure = (systemKey: string, code: string, name: string, type: 'asset' | 'liability' | 'equity', normalBalance: 'debit' | 'credit') => {
                  const found = accounts.find(x => x.tenantId === accountingContext.tenantId && x.branchId === accountingContext.branchId && x.currency.toUpperCase() === 'EGP' && x.systemKey === systemKey)
                    || defaults.find(x => x.systemKey === systemKey);
                  if (found) { if (!accounts.some(x => x.id === found.id)) accounts.push(found); return found.id; }
                  const created = { ...accountingContext, id: accountingContext.tenantId + ':MAIN:' + systemKey, code, name, type, normalBalance, systemKey, active: true };
                  accounts.push(created); return created.id;
                };
                const summary = summarizeOpeningBalances(record);
                const lines: Array<{accountId:string;debit:number;credit:number;description?:string}> = [];
                const add = (id:string, amount:number, side:'debit'|'credit', description:string) => { const value=roundCurrency(amount); if(value>0) lines.push({accountId:id,debit:side==='debit'?value:0,credit:side==='credit'?value:0,description}); };
                const mappings: Record<string,{key:string;code:string;name:string;type:'asset'|'liability'}> = {
                  inventory:{key:'inventory',code:'1200',name:'المخزون',type:'asset'}, cash:{key:'cash',code:'1000',name:'الخزينة',type:'asset'},
                  wallet:{key:'wallet',code:'1021',name:'المحافظ الإلكترونية',type:'asset'}, fixed_asset:{key:'fixed-assets',code:'1301',name:'الأصول الثابتة',type:'asset'},
                  prepaid:{key:'prepaid-expenses',code:'1401',name:'مصروفات وتأمينات مقدمة',type:'asset'}, customer_receivable:{key:'receivables',code:'1100',name:'العملاء',type:'asset'},
                  other_asset:{key:'other-opening-assets',code:'1450',name:'أصول افتتاحية أخرى',type:'asset'}, supplier_payable:{key:'payables',code:'2000',name:'الموردون',type:'liability'},
                  loan:{key:'opening-loans',code:'2101',name:'قروض والتزامات تمويلية',type:'liability'}, other_liability:{key:'other-opening-liabilities',code:'2201',name:'التزامات افتتاحية أخرى',type:'liability'}
                };
                for (const [category, config] of Object.entries(mappings)) {
                  const amount=record.lines.filter(line=>line.category===category).reduce((sum,line)=>sum+line.amount,0);
                  add(ensure(config.key,config.code,config.name,config.type,config.type==='asset'?'debit':'credit'),amount,config.type==='asset'?'debit':'credit','رصيد افتتاحي: '+config.name);
                }
                const bankTotals=new Map<string,number>();
                record.lines.filter(line=>line.category==='bank'&&line.bankAccountId).forEach(line=>bankTotals.set(line.bankAccountId!, (bankTotals.get(line.bankAccountId!)||0)+line.amount));
                for(const [bankId,amount] of bankTotals){const bank=bankAccounts.find(x=>x.id===bankId);if(!bank){window.alert('حساب بنكي غير موجود؛ لم يتم الإصلاح.');return false;}add(ensure('bank:'+bankId,'101-'+String(bankAccounts.indexOf(bank)+1).padStart(3,'0'),'البنك — '+bank.name,'asset','debit'),amount,'debit','رصيد افتتاحي بالبنك — '+bank.name);}
                add(ensure('partner-current-receivable','1150','جاري الشركاء - مستحق للشركة','asset','debit'),summary.partnerCurrentAccountReceivable,'debit','جاري الشركاء المدين افتتاحيًا');
                add(ensure('partner-current-account','2010','جاري الشركاء - مستحق للشركاء','liability','credit'),summary.partnerCurrentAccountPayable,'credit','جاري الشركاء الدائن افتتاحيًا');
                add(ensure('capital','3000','رأس المال','equity','credit'),summary.partnerCapital,'credit','رأس المال التاريخي للشركاء');
                const retained=ensure('retained-earnings','3100','أرباح وخسائر متراكمة افتتاحية غير مفصلة','equity','credit');
                if(summary.openingEquityAdjustment>=0)add(retained,summary.openingEquityAdjustment,'credit','فائض افتتاحي غير مفصل');
                else add(retained,Math.abs(summary.openingEquityAdjustment),'debit','عجز افتتاحي غير مفصل');
                const periods=ensureAccountingPeriodForDocument(accountingContext,record.cutoverDate,accountingPeriods);
                const period=periods.find(x=>x.tenantId===accountingContext.tenantId&&x.branchId==='MAIN'&&x.currency.toUpperCase()==='EGP'&&x.startDate<=record.cutoverDate&&x.endDate>=record.cutoverDate&&x.status==='open');
                if(!period){window.alert('لا توجد فترة محاسبية مفتوحة بتاريخ القطع. لم يتم الإصلاح.');return false;}
                const journal=createOpeningBalanceEntry({...accountingContext,batchId:record.id,activationDate:record.cutoverDate,date:record.cutoverDate,periodId:period.id,memo:'قيد افتتاحي مستدرك للسجل المعتمد — '+record.cutoverDate,lines,reconciliation:(['cash','banks','inventory','receivables','payables','partnerCurrentAccounts','equity'] as const).map(category=>({category,status:'matched' as const,evidenceRef:record.id+':'+category})),createdAt:new Date().toISOString(),createdBy:currentUser.employeeName},accounts,periods,accountingJournalEntries);
                if(!journal.entry){window.alert(journal.error==='DUPLICATE_POSTING'?'يوجد قيد افتتاحي بالفعل؛ لم يتم إنشاء نسخة أخرى.':'تعذر إنشاء القيد الافتتاحي: '+journal.error);return false;}
                const entries=[...accountingJournalEntries,journal.entry];
                if(!persistChanges({accountingAccounts:accounts,accountingPeriods:periods,accountingJournalEntries:entries,auditLog:[{id:record.id+':JOURNAL-REPAIR:'+Date.now(),at:new Date().toISOString(),userId:currentUser.employeeId,userName:currentUser.employeeName,userRole:currentUser.role,action:'capital.opening.create',entityId:record.id,summary:'استدراك قيد افتتاحي مفقود دون إعادة اعتماد الأرصدة',amount:summary.assets},...auditLog]})){window.alert('فشل حفظ القيد المستدرك؛ لم يتم اعتماد الإصلاح.');return false;}
                setAccountingAccounts(accounts);setAccountingPeriods(periods);setAccountingJournalEntries(entries);
                setAuditLog([{id:record.id+':JOURNAL-REPAIR:'+Date.now(),at:new Date().toISOString(),userId:currentUser.employeeId,userName:currentUser.employeeName,userRole:currentUser.role,action:'capital.opening.create',entityId:record.id,summary:'استدراك قيد افتتاحي مفقود دون إعادة اعتماد الأرصدة',amount:summary.assets},...auditLog]);
                window.alert('تم استدراك القيد الافتتاحي مرة واحدة دون إعادة تحميل المخزون أو الخزينة أو أرصدة العملاء والموردين.');
                return true;
              }
              const nextParts = parts.map(part => {
                const rows = record.lines.filter(line => line.category === 'inventory' && line.partId === part.id);
                if (!rows.length) return part;
                const qty = rows.reduce((sum, line) => sum + (line.quantity || 0), 0);
                const cost = rows.reduce((sum, line) => sum + line.amount, 0);
                const nextQty = part.stockQuantity + qty;
                return { ...part, stockQuantity: nextQty, costPrice: nextQty ? ((part.stockQuantity * part.costPrice) + cost) / nextQty : part.costPrice, updatedAt: record.cutoverDate };
              });
              const movements: StockMovement[] = record.lines.filter(line => line.category === 'inventory' && line.partId && line.quantity && line.unitCost !== undefined).map((line, i) => {
                const part = nextParts.find(item => item.id === line.partId)!;
                return { id: record.id + ':STOCK:' + i, at: record.approvedAt || new Date().toISOString(), partId: part.id, partNumber: part.partNumber, partName: part.name, type: 'import', qtyDelta: line.quantity || 0, balanceAfter: part.stockQuantity, refId: record.id, refNumber: record.id, userName: currentUser.employeeName };
              });
              const cash = record.lines.filter(line => line.category === 'cash').reduce((sum, line) => sum + line.amount, 0);
              const cashRows: TreasuryTransaction[] = cash > 0 ? [{ id: record.id + ':CASH', txNumber: uniqueTransactionNumber('TX-OPEN'), date: record.cutoverDate, time: '00:00', type: 'قبض', category: 'إيداع نقدي إضافي', amount: cash, paymentMethod: 'نقدي', balanceAfter: (summarizeTreasury(treasury).accounts.find(a => a.key === 'cash')?.balance || 0) + cash, referenceId: record.id, description: 'رصيد خزينة افتتاحي عند بدء MALVIA', recordedBy: currentUser.employeeName }] : [];
              const wallet = record.lines.filter(line => line.category === 'wallet').reduce((sum, line) => sum + line.amount, 0);
              const walletRows: TreasuryTransaction[] = wallet > 0 ? [{ id: record.id + ':WALLET', txNumber: uniqueTransactionNumber('TX-OPEN-W'), date: record.cutoverDate, time: '00:00', type: 'قبض', category: 'إيداع نقدي إضافي', amount: wallet, paymentMethod: 'محفظة إلكترونية', balanceAfter: (summarizeTreasury(treasury).accounts.find(a => a.key === 'wallet')?.balance || 0) + wallet, referenceId: record.id, description: 'رصيد محفظة افتتاحي عند بدء MALVIA', recordedBy: currentUser.employeeName }] : [];
              const bankTotals = new Map<string, number>();
              record.lines.filter(line => line.category === 'bank' && line.bankAccountId).forEach(line => bankTotals.set(line.bankAccountId!, (bankTotals.get(line.bankAccountId!) || 0) + line.amount));
              const nextBanks = bankAccounts.map(account => bankTotals.has(account.id) ? { ...account, openingBalance: bankTotals.get(account.id)!, openingDate: record.cutoverDate } : account);
              const receivables = new Map<string, number>();
              const payables = new Map<string, number>();
              record.lines.forEach(line => { if (line.entityId && line.category === 'customer_receivable') receivables.set(line.entityId, (receivables.get(line.entityId) || 0) + line.amount); if (line.entityId && line.category === 'supplier_payable') payables.set(line.entityId, (payables.get(line.entityId) || 0) + line.amount); });
              const nextCustomers = customers.map(customer => receivables.has(customer.id) ? { ...customer, balance: (customer.balance || 0) + receivables.get(customer.id)! } : customer);
              const nextSuppliers = suppliers.map(supplier => payables.has(supplier.id) ? { ...supplier, balance: (supplier.balance || 0) + payables.get(supplier.id)!, deferredDebt: (supplier.deferredDebt || 0) + payables.get(supplier.id)! } : supplier);
              const nextPartners = partners.map(partner => {
                const opening = record.partners.find(item => item.partnerId === partner.id);
                if (!opening) return partner;
                const initialCapital = opening.originalContribution;
                return { ...partner, initialCapital, sharePercentage: opening.ownershipPercentage, totalCurrentCapital: initialCapital + (partner.addedCapital || 0) + (partner.reinvestedProfits || 0) };
              });
              const nextTreasury = [...cashRows, ...walletRows, ...treasury];
              const nextMovements = [...movements, ...stockMovements];
              const audit: AuditEntry = { id: record.id + ':AUDIT', at: record.approvedAt || new Date().toISOString(), userId: currentUser.employeeId, userName: currentUser.employeeName, userRole: currentUser.role, action: 'capital.opening.create', entityId: record.id, summary: 'اعتماد الأرصدة الافتتاحية بتاريخ ' + record.cutoverDate, amount: record.originalCapital };
              const nextAudit = [audit, ...auditLog];
              // Create one immutable, idempotent opening journal in the same approval transaction.
              const accountingContext = { tenantId: activeTenant.tenantId, branchId: 'MAIN', currency: accountingCurrency };
              const defaultAccounts = createDefaultChartOfAccounts(accountingContext);
              const mergedAccounts = [...accountingAccounts];
              const ensureAccount = (systemKey: string, code: string, name: string, type: 'asset' | 'liability' | 'equity', normalBalance: 'debit' | 'credit') => {
                const found = mergedAccounts.find(account => account.tenantId === accountingContext.tenantId && account.branchId === accountingContext.branchId && account.systemKey === systemKey)
                  || defaultAccounts.find(account => account.systemKey === systemKey);
                if (found) {
                  if (!mergedAccounts.some(account => account.id === found.id)) mergedAccounts.push(found);
                  return found.id;
                }
                const account = { ...accountingContext, id: accountingContext.tenantId + ':' + accountingContext.branchId + ':' + systemKey,
                  code, name, type, normalBalance, systemKey, active: true };
                mergedAccounts.push(account);
                return account.id;
              };
              const systemKeys: Record<string, { key: string; code: string; name: string; type: 'asset' | 'liability'; normal: 'debit' | 'credit' }> = {
                inventory: { key: 'inventory', code: '1200', name: 'المخزون', type: 'asset', normal: 'debit' },
                cash: { key: 'cash', code: '1000', name: 'الخزينة', type: 'asset', normal: 'debit' },
                wallet: { key: 'wallet', code: '1021', name: 'المحافظ الإلكترونية', type: 'asset', normal: 'debit' },
                fixed_asset: { key: 'fixed-assets', code: '1300', name: 'الأصول الثابتة', type: 'asset', normal: 'debit' },
                prepaid: { key: 'prepaid-expenses', code: '1400', name: 'مصروفات وتأمينات مقدمة', type: 'asset', normal: 'debit' },
                customer_receivable: { key: 'receivables', code: '1100', name: 'العملاء', type: 'asset', normal: 'debit' },
                other_asset: { key: 'other-opening-assets', code: '1450', name: 'أصول افتتاحية أخرى', type: 'asset', normal: 'debit' },
                supplier_payable: { key: 'payables', code: '2000', name: 'الموردون', type: 'liability', normal: 'credit' },
                loan: { key: 'opening-loans', code: '2100', name: 'قروض والتزامات تمويلية', type: 'liability', normal: 'credit' },
                other_liability: { key: 'other-opening-liabilities', code: '2200', name: 'التزامات افتتاحية أخرى', type: 'liability', normal: 'credit' },
              };
              const summary = summarizeOpeningBalances(record);
              const journalLines: Array<{ accountId: string; debit: number; credit: number; description?: string }> = [];
              const addLine = (accountId: string, amount: number, side: 'debit' | 'credit', description: string) => {
                const value = roundCurrency(amount);
                if (value > 0) journalLines.push({ accountId, debit: side === 'debit' ? value : 0, credit: side === 'credit' ? value : 0, description });
              };
              for (const [category, config] of Object.entries(systemKeys)) {
                const amount = record.lines.filter(line => line.category === category).reduce((sum, line) => sum + line.amount, 0);
                if (config.type === 'asset') addLine(ensureAccount(config.key, config.code, config.name, 'asset', 'debit'), amount, 'debit', 'رصيد افتتاحي: ' + config.name);
                else addLine(ensureAccount(config.key, config.code, config.name, 'liability', 'credit'), amount, 'credit', 'رصيد افتتاحي: ' + config.name);
              }
              const openingBankTotals = new Map<string, number>();
              record.lines.filter(line => line.category === 'bank' && line.bankAccountId).forEach(line => openingBankTotals.set(line.bankAccountId!, (openingBankTotals.get(line.bankAccountId!) || 0) + line.amount));
              for (const [bankId, amount] of openingBankTotals) {
                const bank = bankAccounts.find(item => item.id === bankId);
                if (!bank) { window.alert('تعذر اعتماد القيد: الحساب البنكي المرتبط بالرصيد الافتتاحي غير موجود.'); return false; }
                const bankAccountId = ensureAccount('bank:' + bankId, '101-' + String(Math.max(1, bankAccounts.indexOf(bank) + 1)).padStart(3, '0'), 'البنك — ' + bank.name, 'asset', 'debit');
                addLine(bankAccountId, amount, 'debit', 'رصيد افتتاحي بالبنك — ' + bank.name);
              }
              const partnerCurrentAsset = ensureAccount('partner-current-receivable', '1150', 'جاري الشركاء - مستحق للشركة', 'asset', 'debit');
              const partnerCurrentLiability = ensureAccount('partner-current-account', '2010', 'جاري الشركاء - مستحق للشركاء', 'liability', 'credit');
              addLine(partnerCurrentAsset, summary.partnerCurrentAccountReceivable, 'debit', 'جاري الشركاء المدين افتتاحيًا');
              addLine(partnerCurrentLiability, summary.partnerCurrentAccountPayable, 'credit', 'جاري الشركاء الدائن افتتاحيًا');
              const capitalAccount = ensureAccount('capital', '3000', 'رأس المال', 'equity', 'credit');
              const retainedAccount = ensureAccount('retained-earnings', '3100', 'أرباح وخسائر متراكمة افتتاحية غير مفصلة', 'equity', 'credit');
              addLine(capitalAccount, summary.partnerCapital, 'credit', 'رأس المال التاريخي للشركاء');
              if (summary.openingEquityAdjustment >= 0) addLine(retainedAccount, summary.openingEquityAdjustment, 'credit', 'فائض افتتاحي غير مفصل');
              else addLine(retainedAccount, Math.abs(summary.openingEquityAdjustment), 'debit', 'عجز افتتاحي غير مفصل');
              const openingPeriods = ensureAccountingPeriodForDocument(accountingContext, record.cutoverDate, accountingPeriods);
              const openingPeriod = openingPeriods.find(period => period.tenantId === accountingContext.tenantId && period.branchId === accountingContext.branchId && period.currency.toUpperCase() === 'EGP' && period.startDate <= record.cutoverDate && period.endDate >= record.cutoverDate && period.status === 'open');
              if (!openingPeriod) { window.alert('تعذر اعتماد القيد الافتتاحي: لا توجد فترة محاسبية مفتوحة بتاريخ بداية MALVIA.'); return false; }
              const openingJournal = createOpeningBalanceEntry({
                ...accountingContext, batchId: record.id, activationDate: record.cutoverDate, date: record.cutoverDate,
                periodId: openingPeriod.id, memo: 'القيد الافتتاحي عند بدء MALVIA — ' + record.cutoverDate,
                lines: journalLines,
                reconciliation: (['cash','banks','inventory','receivables','payables','partnerCurrentAccounts','equity'] as const).map(category => ({ category, status: 'matched' as const, evidenceRef: record.id + ':' + category })),
                createdAt: record.approvedAt || new Date().toISOString(), createdBy: currentUser.employeeName,
              }, mergedAccounts, openingPeriods, accountingJournalEntries);
              if (!openingJournal.entry) { window.alert('تعذر إنشاء القيد الافتتاحي: ' + openingJournal.error); return false; }
              const nextJournalEntries = [...accountingJournalEntries, openingJournal.entry];
              const persistOpening = persistChanges({ parts: nextParts, stockMovements: nextMovements, treasuryTransactions: nextTreasury, bankAccounts: nextBanks, partners: nextPartners, customers: nextCustomers, suppliers: nextSuppliers, openingBalances: [record], auditLog: nextAudit, accountingAccounts: mergedAccounts, accountingPeriods: openingPeriods, accountingJournalEntries: nextJournalEntries });
              if (!persistOpening) { window.alert('فشل حفظ اعتماد الأرصدة والقيد الافتتاحي. لم يتم اعتماد العملية.'); return false; }
              setAccountingAccounts(mergedAccounts); setAccountingPeriods(openingPeriods); setAccountingJournalEntries(nextJournalEntries);
              setParts(nextParts); setStockMovements(nextMovements); setTreasury(nextTreasury); setBankAccounts(nextBanks); setPartners(nextPartners); setCustomers(nextCustomers); setSuppliers(nextSuppliers); setOpeningBalances([record]); setAuditLog(nextAudit);
              return true;
            }}
            outstandingVisaBalance={Math.max(0, summarizeTreasury(treasury).accounts.find(a => a.key === 'visa')?.balance || 0)}
            onAddBankAccount={handleAddBankAccount}
            onSettleVisa={handleSettleVisa}
            onTransferBank={handleBankTransfer}
            onTransferFunds={handleTransferFunds}
            canManageExpenses={currentUser?.role === 'مدير عام' || Boolean(effectivePermissions?.canManageExpenses || effectivePermissions?.canManageTreasury)}
            canManageTreasury={effectiveRole === 'مدير عام' || effectiveRole === 'محاسب مالي' || Boolean(effectivePermissions?.canManageTreasury)}
            canManagePartners={canManageCapital}
            partnerWithdrawals={partnerWithdrawals}
            partnerExitSettlements={partnerExitSettlements}
            partnerSettlementPayments={partnerSettlementPayments}
            partnerCurrentAccountTransactions={partnerCurrentAccountTransactions}
            onRecordPartnerCurrentAccount={(record: PartnerCurrentAccountTransaction) => {
              if (!canManageCapital || !(effectiveRole === 'مدير عام' || effectiveRole === 'محاسب مالي' || Boolean(effectivePermissions?.canManageTreasury))) {
                window.alert('تسجيل جاري الشركاء يتطلب صلاحية إدارة الشركاء والخزينة.');
                return false;
              }
              const target = partners.find(partner => partner.id === record.partnerId);
              if (!target || !Number.isFinite(record.amount) || record.amount <= 0
                || partnerCurrentAccountTransactions.some(item => item.id === record.id)
                || treasury.some(item => item.id === record.treasuryTransactionId)) return false;
              if ((target.status || 'ACTIVE') !== 'ACTIVE' &&
                (record.type === 'partner_deposit' || record.type === 'partner_withdrawal')) {
                window.alert('لا يمكن تسجيل إيداع أو سحب جديد لشريك متخارج.');
                return false;
              }
              const isSettlement = record.type === 'partner_repayment' || record.type === 'company_repayment';
              if (isSettlement) {
                const origins = getOpenPartnerCurrentAccountOrigins(target.id, record.type as 'partner_repayment' | 'company_repayment', partnerCurrentAccountTransactions, openingBalances);
                const origin = origins.find(item => item.id === record.relatedTransactionId);
                if (!origin || record.amount > origin.remainingAmount + 0.005) {
                  window.alert('الحركة الأصلية غير موجودة أو المبلغ أكبر من المتبقي.');
                  return false;
                }
              } else if (record.relatedTransactionId) return false;

              const isBank = requiresDirectBankAccount(record.paymentMethod);
              const isWallet = record.paymentMethod === 'محفظة إلكترونية';
              if (!isBank && !isWallet && record.paymentMethod !== 'نقدي') {
                window.alert('طريقة الحركة يجب أن تكون نقدي أو تحويل بنكي أو محفظة إلكترونية.');
                return false;
              }
              const bankAccount = isBank ? bankAccounts.find(account => account.id === record.bankAccountId && account.active) : undefined;
              if (isBank && !bankAccount) {
                window.alert('اختر حساباً بنكياً نشطاً.');
                return false;
              }
              if (!isBank && record.bankAccountId) return false;

              const direction = partnerCurrentAccountCashDirection(record.type);
              const treasurySummary = summarizeTreasury(treasury);
              const accountKey = isBank ? 'bank' : isWallet ? 'wallet' : 'cash';
              const available = isBank
                ? summarizeBankAccount(bankAccount!, bankLedgerEntries)
                : (treasurySummary.accounts.find(account => account.key === accountKey)?.balance || 0);
              if (direction === 'out' && record.amount > available + 0.005) {
                window.alert(`الرصيد المتاح في ${isBank ? 'الحساب البنكي' : isWallet ? 'المحفظة الإلكترونية' : 'درج الخزينة'} غير كافٍ. المتاح ${available.toLocaleString('en-US')} ج.م.`);
                return false;
              }

              let bankEntry: BankLedgerEntry | null = null;
              if (isBank) {
                const posting = createBankMovementEntry({
                  id: `partner-current-account:${record.id}`,
                  batchId: record.id,
                  bankAccountId: record.bankAccountId || '',
                  direction,
                  amount: record.amount,
                  date: record.date,
                  reference: record.reference || record.id,
                  description: `جاري الشركاء — ${target.name}`,
                }, bankAccounts, bankLedgerEntries);
                if (posting.error || !posting.entry) {
                  window.alert('تعذر تسجيل الحركة البنكية. راجع الحساب البنكي وحالة السجل.');
                  return false;
                }
                bankEntry = posting.entry;
              }

              const tx: TreasuryTransaction = {
                id: record.treasuryTransactionId,
                txNumber: uniqueTransactionNumber('TX-PCA'),
                date: record.date,
                time: new Date().toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' }),
                type: direction === 'in' ? 'قبض' : 'صرف',
                category: PARTNER_CURRENT_ACCOUNT_CATEGORIES[record.type],
                amount: record.amount,
                paymentMethod: record.paymentMethod as PaymentMethod,
                bankAccountId: isBank ? record.bankAccountId : undefined,
                balanceAfter: direction === 'in' ? available + record.amount : available - record.amount,
                referenceId: record.id,
                description: `${PARTNER_CURRENT_ACCOUNT_CATEGORIES[record.type]} — ${target.name}`,
                recordedBy: currentUser?.employeeName || 'المحاسب المالي',
              };
              // Persist the same canonical optional bank-account value used by the paired treasury entry.
              const normalizedRecord = { ...record, partnerName: target.name, bankAccountId: isBank ? record.bankAccountId : undefined };
              if (!postAccountingDocument('partner.current-account', normalizedRecord)) return false;
              const nextCurrentAccount = [normalizedRecord, ...partnerCurrentAccountTransactions];
              const nextTreasury = [tx, ...treasury];
              const nextBankEntries = bankEntry ? [bankEntry, ...bankLedgerEntries] : bankLedgerEntries;
              setPartnerCurrentAccountTransactions(nextCurrentAccount);
              setTreasury(nextTreasury);
              if (bankEntry) setBankLedgerEntries(nextBankEntries);
              persistChanges({
                partnerCurrentAccountTransactions: nextCurrentAccount,
                treasuryTransactions: nextTreasury,
                bankLedgerEntries: nextBankEntries,
              });
              logAudit('partner.current_account', `${PARTNER_CURRENT_ACCOUNT_CATEGORIES[record.type]} للشريك ${target.name}: ${record.amount} ج.م عبر ${record.paymentMethod}`, record.id, record.amount);
              return true;
            }}
            onUpdatePartnerProfile={(partnerId, profile) => {
              if (!canManageCapital) return false;
              if (!profile.name.trim() || !profile.phone.trim() || partners.some(p => p.id !== partnerId && p.phone === profile.phone.trim())) { window.alert('بيانات الشريك غير صالحة أو رقم الهاتف مستخدم.'); return false; }
              const next = partners.map(p => p.id === partnerId ? { ...p, name: profile.name.trim(), role: profile.role.trim(), phone: profile.phone.trim() } : p);
              setPartners(next); persistChanges({ partners: next });
              logAudit('partner.profile.update', `تعديل بيانات الشريك ${profile.name}`, partnerId);
              return true;
            }}
            onRecordPartnerWithdrawal={(record: PartnerWithdrawal) => {
              if (!canManageCapital) return false;
              const target = partners.find(p => p.id === record.partnerId && (p.status || 'ACTIVE') === 'ACTIVE');
              if (!target || !Number.isFinite(record.amount) || record.amount <= 0 || partnerWithdrawals.some(x => x.id === record.id)) return false;
              let bankEntry: BankLedgerEntry | null = null;
              if (requiresSpecificBankAccount(record.paymentMethod)) {
                const posting = createBankMovementEntry({ id: `partner-withdrawal:${record.id}`, batchId: record.id, bankAccountId: record.bankAccountId || '', direction: 'out', amount: record.amount, date: record.date, reference: record.id, description: `${record.kind === 'advance' ? 'سلفة على' : 'مسحوبات'} الشريك ${target.name}` }, bankAccounts, bankLedgerEntries);
                if (posting.error || !posting.entry) { window.alert('اختر حساباً بنكياً نشطاً للصرف.'); return false; }
                bankEntry = posting.entry;
              }
              const nextWithdrawals = [record, ...partnerWithdrawals]; setPartnerWithdrawals(nextWithdrawals); persistChanges({ partnerWithdrawals: nextWithdrawals });
              if (record.kind === 'withdrawal') {
                const nextPartners = partners.map(p => p.id === target.id ? { ...p, totalWithdrawn: (p.totalWithdrawn || 0) + record.amount } : p);
                setPartners(nextPartners); persistChanges({ partners: nextPartners });
              }
              if (!requiresSpecificBankAccount(record.paymentMethod)) {
                const tx: TreasuryTransaction = { id: `TX-PW-${record.id}`, txNumber: uniqueTransactionNumber('TX-PW'), date: record.date, time: new Date().toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' }), type: 'صرف', category: 'مسحوبات شريك', amount: record.amount, paymentMethod: 'نقدي', balanceAfter: treasuryBalance - record.amount, referenceId: record.id, description: `${record.kind === 'advance' ? 'سلفة على' : 'مسحوبات'} الشريك ${target.name}`, recordedBy: currentUser?.employeeName || 'المحاسب' };
                const nextTreasury = [tx, ...treasury]; setTreasury(nextTreasury); persistChanges({ treasuryTransactions: nextTreasury });
              }
              if (bankEntry) { const nextEntries = [bankEntry, ...bankLedgerEntries]; setBankLedgerEntries(nextEntries); persistChanges({ bankLedgerEntries: nextEntries }); }
              logAudit(record.kind === 'advance' ? 'partner.advance' : 'partner.withdrawal', `${record.kind === 'advance' ? 'سلفة' : 'مسحوبات شخصية'} للشريك ${target.name}: ${record.amount} ج.م`, record.id, record.amount);
              return true;
            }}
            onCreatePartnerExitSettlement={(record: PartnerExitSettlement) => {
              if (!canManageCapital || !partners.some(p => p.id === record.partnerId && (p.status || 'ACTIVE') === 'ACTIVE') || partnerExitSettlements.some(s => s.partnerId === record.partnerId && !['paid','cancelled'].includes(s.status))) return false;
              const next = [record, ...partnerExitSettlements]; setPartnerExitSettlements(next); persistChanges({ partnerExitSettlements: next });
              logAudit('partner.exit', `إنشاء مسودة تسوية تخارج للشريك ${record.partnerName} بصافي ${record.netPayable} ج.م — لم يعتمد بعد`, record.id, record.netPayable);
              return true;
            }}
            onApprovePartnerExitSettlement={(settlementId: string) => {
              if (!canManageCapital) return false;
              const settlement = partnerExitSettlements.find(s => s.id === settlementId && s.status === 'draft');
              if (!settlement) return false;
              const nextSettlements = partnerExitSettlements.map(s => s.id === settlementId ? { ...s, status: 'approved' as const, approvedAt: new Date().toISOString(), approvedBy: currentUser?.employeeName || 'المحاسب' } : s);
              const nextPartners = partners.map(p => p.id === settlement.partnerId ? { ...p, status: 'EXITED' as const, exitDate: settlement.exitDate, exitSettlementId: settlement.id } : p);
              setPartnerExitSettlements(nextSettlements); setPartners(nextPartners);
              persistChanges({ partnerExitSettlements: nextSettlements, partners: nextPartners });
              logAudit('partner.exit', `اعتماد تخارج الشريك ${settlement.partnerName} اعتباراً من ${settlement.exitDate} مع إثبات مستحق ${settlement.netPayable} ج.م`, settlement.id, settlement.netPayable);
              return true;
            }}
            onRecordPartnerSettlementPayment={(payment: PartnerSettlementPayment) => {
              if (!canManageCapital || partnerSettlementPayments.some(p => p.id === payment.id)) return false;
              const settlement = partnerExitSettlements.find(s => s.id === payment.settlementId && ['approved','partially_paid'].includes(s.status));
              const paidBefore = partnerSettlementPayments.filter(p => p.settlementId === payment.settlementId).reduce((sum,p) => sum + p.amount, 0);
              if (!settlement || !Number.isFinite(payment.amount) || payment.amount <= 0 || payment.amount > settlement.netPayable - paidBefore + 0.0001) { window.alert('قيمة الدفعة تتجاوز المستحق المتبقي.'); return false; }
              let bankEntry: BankLedgerEntry | null = null;
              if (requiresSpecificBankAccount(payment.paymentMethod)) {
                const posting = createBankMovementEntry({ id: `partner-exit-payment:${payment.id}`, batchId: payment.id, bankAccountId: payment.bankAccountId || '', direction: 'out', amount: payment.amount, date: payment.date, reference: payment.transferReference || payment.receiptNumber, description: `سداد مستحقات الشريك المتخارج ${settlement.partnerName}` }, bankAccounts, bankLedgerEntries);
                if (posting.error || !posting.entry) { window.alert('اختر حساباً بنكياً نشطاً للسداد.'); return false; }
                bankEntry = posting.entry;
              }
              const nextPayments = [payment, ...partnerSettlementPayments]; setPartnerSettlementPayments(nextPayments); persistChanges({ partnerSettlementPayments: nextPayments });
              const totalPaid = paidBefore + payment.amount;
              const nextSettlements = partnerExitSettlements.map(s => s.id === settlement.id ? { ...s, status: totalPaid + 0.0001 >= s.netPayable ? 'paid' as const : 'partially_paid' as const } : s);
              setPartnerExitSettlements(nextSettlements); persistChanges({ partnerExitSettlements: nextSettlements });
              if (!requiresSpecificBankAccount(payment.paymentMethod)) {
                const tx: TreasuryTransaction = { id: `TX-PX-${payment.id}`, txNumber: uniqueTransactionNumber('TX-PX'), date: payment.date, time: new Date().toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' }), type: 'صرف', category: 'سداد مستحقات شريك متخارج', amount: payment.amount, paymentMethod: 'نقدي', balanceAfter: treasuryBalance - payment.amount, referenceId: settlement.id, description: `سداد دفعة ${payment.receiptNumber} للشريك ${settlement.partnerName}`, recordedBy: currentUser?.employeeName || 'المحاسب' };
                const nextTreasury = [tx, ...treasury]; setTreasury(nextTreasury); persistChanges({ treasuryTransactions: nextTreasury });
              }
              if (bankEntry) { const nextEntries = [bankEntry, ...bankLedgerEntries]; setBankLedgerEntries(nextEntries); persistChanges({ bankLedgerEntries: nextEntries }); }
              logAudit('partner.settlement.payment', `سداد ${payment.amount} ج.م للشريك المتخارج ${settlement.partnerName} — إيصال ${payment.receiptNumber}`, payment.id, payment.amount);
              return true;
            }}
            onAddPartner={(newPartner: Partner, paymentMethod: string, notes: string, bankAccountId?: string) => {
              if (!canManageCapital) { window.alert('تعديل رأس المال والشركاء متاح للمالك والمحاسب المالي فقط.'); return false; }
              if (partners.some(partner => partner.id === newPartner.id || partner.phone === newPartner.phone)) {
                window.alert('هذا الشريك مسجل بالفعل أو رقم هاتفه مستخدم لشريك آخر.');
                return false;
              }
              let capitalBankEntry: BankLedgerEntry | null = null;
              if (requiresSpecificBankAccount(paymentMethod)) {
                const posting = createBankMovementEntry({
                  id: `partner-capital:${newPartner.id}`, batchId: newPartner.id, bankAccountId: bankAccountId || '',
                  direction: 'in', amount: newPartner.initialCapital, date: newPartner.joinDate,
                  reference: newPartner.id, description: `رأس مال تأسيسي للشريك ${newPartner.name}`,
                }, bankAccounts, bankLedgerEntries);
                if (posting.error || !posting.entry) { window.alert('اختر حساباً بنكياً نشطاً لاستلام رأس المال.'); return false; }
                capitalBankEntry = posting.entry;
              }
              const updatedPartnersRaw = [newPartner, ...partners];
              const capitalTotal = updatedPartnersRaw.reduce((sum, partner) => sum + (partner.totalCurrentCapital || partner.initialCapital || 0), 0);
              const updatedPartners = updatedPartnersRaw.map(partner => ({
                ...partner,
                sharePercentage: capitalTotal > 0 ? Number((((partner.totalCurrentCapital || partner.initialCapital || 0) / capitalTotal) * 100).toFixed(4)) : 0,
              }));
              setPartners(updatedPartners);
              persistChanges({ partners: updatedPartners });
              const capitalReceipt: TreasuryTransaction = {
                id: `TX-PARTNER-${newPartner.id}`,
                txNumber: uniqueTransactionNumber('TX-CAP'),
                date: newPartner.joinDate,
                time: new Date().toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' }),
                type: 'قبض',
                category: 'ضخ رأس مال من شريك',
                amount: newPartner.initialCapital,
                paymentMethod: paymentMethod as PaymentMethod,
                bankAccountId: requiresSpecificBankAccount(paymentMethod) ? bankAccountId : undefined,
                balanceAfter: treasuryBalance + newPartner.initialCapital,
                referenceId: newPartner.id,
                description: `رأس مال تأسيسي للشريك ${newPartner.name} — ${notes || ''}`,
                recordedBy: currentUser?.employeeName || 'المدير العام',
              };
              setTreasury(prev => {
                const updated = [capitalReceipt, ...prev];
                persistChanges({ treasuryTransactions: updated });
                return updated;
              });
              if (capitalBankEntry) {
                const nextBankEntries = [capitalBankEntry, ...bankLedgerEntries];
                setBankLedgerEntries(nextBankEntries); persistChanges({ bankLedgerEntries: nextBankEntries });
              }
              logAudit('partner.add', `إضافة الشريك ${newPartner.name} بحصة ${newPartner.sharePercentage}% ورأس مال ${newPartner.initialCapital} ج.م`, newPartner.id, newPartner.initialCapital);
              return true;
            }}
            onUpdatePartnerShare={(partnerId: string, newSharePercentage: number) => {
              if (!canManageCapital) { window.alert('تعديل نسب الشركاء متاح للمالك والمحاسب المالي فقط.'); return; }
              if (!Number.isFinite(newSharePercentage) || newSharePercentage < 0 || newSharePercentage > 100) {
                window.alert('نسبة الشريك يجب أن تكون بين 0 و100%.');
                return;
              }
              setPartners(prev => {
                const updated = prev.map(partner => partner.id === partnerId ? { ...partner, sharePercentage: newSharePercentage } : partner);
                persistChanges({ partners: updated });
                return updated;
              });
              logAudit('partner.share.update', `تعديل نسبة الشريك ${partnerId} إلى ${newSharePercentage}%`, partnerId, newSharePercentage);
            }}
            onInjectCapital={(partnerId: string, amount: number, paymentMethod: string, notes: string, recalculatePercentages: boolean, bankAccountId?: string) => {
              if (!canManageCapital) { window.alert('تعديل رأس المال متاح للمالك والمحاسب المالي فقط.'); return; }
              const target = partners.find(partner => partner.id === partnerId);
              if (!target || !Number.isFinite(amount) || amount <= 0) return;
              const capitalTxId = `TX-CAPITAL-${partnerId}-${Date.now()}`;
              let capitalBankEntry: BankLedgerEntry | null = null;
              if (requiresSpecificBankAccount(paymentMethod)) {
                const posting = createBankMovementEntry({
                  id: `partner-capital:${capitalTxId}`, batchId: capitalTxId, bankAccountId: bankAccountId || '',
                  direction: 'in', amount, date: todayISO(), reference: capitalTxId,
                  description: `ضخ رأس مال إضافي للشريك ${target.name}`,
                }, bankAccounts, bankLedgerEntries);
                if (posting.error || !posting.entry) { window.alert('اختر حساباً بنكياً نشطاً لاستلام ضخ رأس المال.'); return; }
                capitalBankEntry = posting.entry;
              }
              const updatedPartners = partners.map(partner => {
                if (partner.id !== partnerId) return partner;
                const addedCapital = (partner.addedCapital || 0) + amount;
                return { ...partner, addedCapital, totalCurrentCapital: (partner.totalCurrentCapital || partner.initialCapital + (partner.addedCapital || 0) + (partner.reinvestedProfits || 0)) + amount };
              });
              const capitalTotal = updatedPartners.reduce((sum, partner) => sum + (partner.totalCurrentCapital || 0), 0);
              const finalPartners = recalculatePercentages && capitalTotal > 0
                ? updatedPartners.map(partner => ({ ...partner, sharePercentage: Number((((partner.totalCurrentCapital || 0) / capitalTotal) * 100).toFixed(4)) }))
                : updatedPartners;
              setPartners(finalPartners);
              persistChanges({ partners: finalPartners });
              const tx: TreasuryTransaction = {
                id: capitalTxId,
                txNumber: uniqueTransactionNumber('TX-CAP'),
                date: todayISO(),
                time: new Date().toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' }),
                type: 'قبض',
                category: 'ضخ رأس مال من شريك',
                amount,
                paymentMethod: paymentMethod as PaymentMethod,
                bankAccountId: requiresSpecificBankAccount(paymentMethod) ? bankAccountId : undefined,
                balanceAfter: treasuryBalance + amount,
                referenceId: partnerId,
                description: `ضخ رأس مال إضافي للشريك ${target.name} — ${notes || ''}`,
                recordedBy: currentUser?.employeeName || 'المدير العام',
              };
              setTreasury(prev => { const updated = [tx, ...prev]; persistChanges({ treasuryTransactions: updated }); return updated; });
              if (capitalBankEntry) {
                const nextBankEntries = [capitalBankEntry, ...bankLedgerEntries];
                setBankLedgerEntries(nextBankEntries); persistChanges({ bankLedgerEntries: nextBankEntries });
              }
              logAudit('partner.capital.add', `ضخ ${amount} ج.م كرأس مال إضافي للشريك ${target.name}`, partnerId, amount);
            }}
            onReinvestProfit={(partnerId: string, amount: number, notes: string) => {
              if (!canManageCapital) { window.alert('تعديل رأس المال متاح للمالك والمحاسب المالي فقط.'); return; }
              const target = partners.find(partner => partner.id === partnerId);
              if (!target || !Number.isFinite(amount) || amount <= 0) return;
              setPartners(prev => {
                const updated = prev.map(partner => partner.id === partnerId ? {
                  ...partner,
                  reinvestedProfits: (partner.reinvestedProfits || 0) + amount,
                  totalCurrentCapital: (partner.totalCurrentCapital || partner.initialCapital + (partner.addedCapital || 0) + (partner.reinvestedProfits || 0)) + amount,
                } : partner);
                persistChanges({ partners: updated });
                return updated;
              });
              logAudit('partner.profit.reinvest', `رسملة ${amount} ج.م من أرباح الشريك ${target.name} — ${notes || ''}`, partnerId, amount);
            }}
            onAddDistribution={(record: ProfitDistributionRecord) => {
              const paymentMethod = record.paymentMethod || 'نقدي';
              const txId = `TX-DIST-${record.id}`;
              let distributionBankEntry: BankLedgerEntry | null = null;
              if (requiresSpecificBankAccount(paymentMethod)) {
                const posting = createBankMovementEntry({
                  id: `distribution:${txId}`, batchId: txId, bankAccountId: record.bankAccountId || '',
                  direction: 'out', amount: record.netProfit, date: record.date, reference: record.id,
                  description: `توزيع أرباح للشركاء — ${record.period}`,
                }, bankAccounts, bankLedgerEntries);
                if (posting.error || !posting.entry) { window.alert('اختر حساباً بنكياً نشطاً لصرف توزيعات الأرباح.'); return; }
                distributionBankEntry = posting.entry;
              }
              const tx: TreasuryTransaction = {
                id: txId,
                txNumber: uniqueTransactionNumber('TX-D'),
                date: record.date,
                time: new Date().toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' }),
                type: 'صرف',
                amount: record.netProfit,
                description: `توزيع أرباح: ${record.period}`,
                category: 'توزيع أرباح',
                paymentMethod: paymentMethod as PaymentMethod,
                bankAccountId: requiresSpecificBankAccount(paymentMethod) ? record.bankAccountId : undefined,
                balanceAfter: treasuryBalance - record.netProfit,
                recordedBy: currentUser?.employeeName || 'المدير المالي'
              };
              setTreasury(prev => {
                const updated = [tx, ...prev];
                persistChanges({ treasuryTransactions: updated });
                return updated;
              });
              if (distributionBankEntry) {
                const nextEntries = [distributionBankEntry, ...bankLedgerEntries];
                setBankLedgerEntries(nextEntries); persistChanges({ bankLedgerEntries: nextEntries });
              }
            }}
          />
        )}

        {viewTab === 'reports' && (
          <ReportsHub
            data={{
              invoices,
              salesReturns,
              purchaseInvoices,
              purchaseReturns,
              parts,
              customers,
              suppliers,
              expenses,
              treasury,
              cheques,
              batches: stockBatches,
              loyaltyLedger,
              loyaltyPointValue: resolveLoyalty(settings.loyalty).pointValueEgp,
              taxRegistered: Boolean(settings.taxRegistered),
            }}
            exportTab={
              <ReportsView
                invoices={invoices}
                purchaseInvoices={purchaseInvoices}
                salesReturns={salesReturns}
                purchaseReturns={purchaseReturns}
                parts={parts}
                suppliers={suppliers}
                customers={customers}
                treasuryTransactions={treasury}
                expenses={expenses}
                partners={partners}
                treasuryBalance={treasuryBalance}
              />
            }
          />
        )}

        {viewTab === 'settings' && (
          <SettingsView
            settings={settings}
            employees={employees}
            activeLicense={activeTenant}
            isGeneralManager={effectiveRole === 'مدير عام'}
            canAccessDataIntegrity={effectiveRole === 'مدير عام' || Boolean(effectivePermissions?.canPostAccountingJournal)}
            integrityData={{
              invoices, purchaseInvoices, salesReturns, purchaseReturns, treasury,
              bankAccounts, bankLedgerEntries, accountingJournalEntries, stockMovements,
              parts, supplierPayments, expenses, cheques, openingBalances,
              accountingAccounts, accountingPeriods,
              accountingContext: { tenantId: activeTenant?.tenantId || '', branchId: 'MAIN', currency: accountingCurrency },
            }}
            onUpdateSettings={(newSettings: ShopSettings) => {
              const merged = { ...newSettings, carBrands: settings.carBrands ?? newSettings.carBrands };
              setSettings(merged);
              persistChanges({ settings: merged });
            }}
            onAddEmployee={(newEmp: Employee) => {
              setEmployees(prev => {
                const updated = [...prev, newEmp];
                persistChanges({ employees: updated });
                return updated;
              });
            }}
            onUpdateEmployee={(updatedEmp: Employee) => {
              setEmployees(prev => {
                const updated = prev.map(e => e.id === updatedEmp.id ? updatedEmp : e);
                persistChanges({ employees: updated });
                return updated;
              });
            }}
            onDeleteEmployee={(employeeId: string) => {
              setEmployees(prev => {
                const updated = prev.filter(e => e.id !== employeeId);
                persistChanges({ employees: updated });
                return updated;
              });
            }}
            onSetActiveEmployee={(_employeeId: string) => {}}
            onClearDemoData={() => {
              const staff = clearTenantDemoData(activeTenant.tenantId);
              setEmployees(staff);
              reloadTenantData(activeTenant);
            }}
            onOpenDeploymentGuide={() => setShowDeploymentGuide(true)}
                onOpenExcelModal={() => setShowExcelModal(true)}
            onChangeOwnerPassword={(newPassword, ownerName) => {
              return updateOwnerPassword(activeTenant.tenantId, newPassword, ownerName);
            }}
          />
        )}
      </Navigation>

      {/* ===================== MODALS ===================== */}

      {/* 1. Inventory Errors & Discrepancies Modal */}
      {canUseInventoryFeature && showInventoryErrors && (
        <InventoryErrorsModal
          isOpen={showInventoryErrors}
          onClose={() => setShowInventoryErrors(false)}
          parts={parts}
          errors={inventoryErrors}
          stocktakeSessions={stocktakeSessions}
          currentEmployeeId={currentUser?.employeeId || ''}
          currentEmployeeName={currentUser?.employeeName || 'المستخدم الحالي'}
          onRecordRecount={handleRecordStocktakeRecount}
          onRecordThirdRecount={handleRecordThirdStocktakeCount}
          onResolveDifference={handleResolveStocktakeDifference}
          canManageStocktake={effectiveRole === 'مدير عام' || Boolean(effectivePermissions?.canManageInventory)}
          isGeneralManager={effectiveRole === 'مدير عام'}
          onAddError={handleAddInventoryError}
          onCorrectError={handleCorrectInventoryError}
          onReviewError={handleReviewInventoryError}
          onDeleteError={handleDeleteInventoryError}
        />
      )}

      {/* 1b. جرد بالباركود */}
      {canUseInventoryFeature && showBarcodeStocktake && (
        <BarcodeStocktakeModal
          isOpen={showBarcodeStocktake}
          onClose={() => setShowBarcodeStocktake(false)}
          parts={parts}
          warehouses={warehouses}
          stockLevels={stockLevels}
          auditorName={currentUser?.employeeName || 'مدير النظام'}
          auditorId={currentUser?.employeeId || 'owner'}
          onAddError={handleAddInventoryError}
          employees={employees}
          onCreateSession={(session) => { const next = [session, ...stocktakeSessions]; if (!persistChanges({ stocktakeSessions: next })) { window.alert('تعذر حفظ جلسة الجرد؛ لم يتم تأكيد إنشائها.'); return false; } setStocktakeSessions(next); return true; }}
        />
      )}

      {/* 2. Car Models Modal (Add, Edit, Delete Car Models) */}
      {showCarModels && (
        <CarModelsModal
          isOpen={showCarModels}
          onClose={() => setShowCarModels(false)}
          carModels={carModels}
          carBrands={carBrands}
          onAddCarModel={handleAddCarModel}
          onDeleteCarModel={handleDeleteCarModel}
          onUpdateCarModel={handleUpdateCarModel}
        />
      )}

      {/* 4. Photo Sharing & Camera Capture Modal */}
      {showPhotoSharing && (
        <PhotoSharingModal
          isOpen={showPhotoSharing}
          onClose={() => setShowPhotoSharing(false)}
          parts={parts}
          onUpdatePartImage={(partId: string, imageUrl: string) => {
            const part = parts.find(p => p.id === partId);
            if (part) {
              handleUpdatePart({ ...part, imageUrl });
            }
          }}
        />
      )}

      {/* 5. Excel Import & Export Modal */}
      {showExcelModal && (
        <ExcelImportExportModal
          isOpen={showExcelModal}
          onClose={() => setShowExcelModal(false)}
          parts={parts}
          carModels={carModels}
          invoices={invoices}
          customers={customers}
          suppliers={suppliers}
          onBrandsDetected={(names: string[]) => names.forEach(handleAddBrand)}
          onImportParts={(newParts: AutoPart[]) => {
            setParts(prev => {
              const today = todayISO();
              const updated = [...prev, ...newParts.map(p => ({ ...p, createdAt: p.createdAt || today, updatedAt: p.updatedAt || today }))];
              persistChanges({ parts: updated });
              return updated;
            });
          }}
          onImportCarModels={(newModels: CarModel[]) => {
            setCarModels(prev => {
              const updated = [...prev, ...newModels];
              persistChanges({ carModels: updated });
              return updated;
            });
          }}
        />
      )}

      {/* 8. Notifications Modal */}
      {showNotifications && (
        <NotificationsModal
          isOpen={showNotifications}
          onClose={() => setShowNotifications(false)}
          parts={parts}
          suppliers={suppliers}
          onCreatePurchaseRequisition={handleCreatePurchaseRequisition}
          onUpdateStock={handleUpdateStock}
          onQuickSalePart={(part: AutoPart) => {
            handleAddToCart(part);
            setCurrentTab('pos');
            setShowNotifications(false);
          }}
          onNavigateToInventory={() => {
            setCurrentTab('inventory');
            setShowNotifications(false);
          }}
          chequesAttention={canAccessTab('cheques') ? {
            count: attentionCount(cheques, todayISO(), 3),
            overdue: cheques.filter(c => dueState(c, todayISO(), 3) === 'overdue').length,
          } : undefined}
          onNavigateToCheques={() => {
            setCurrentTab('cheques');
            setShowNotifications(false);
          }}
          expiryAttention={canAccessTab('tracking') ? (() => { const bk = expiryBuckets(stockBatches, todayISO()); return { expired: bk.expired.length, soon: bk.within30.length }; })() : undefined}
          onNavigateToTracking={() => {
            setCurrentTab('tracking');
            setShowNotifications(false);
          }}
        />
      )}

      {/* 9. Voice Assistant Modal */}
      {showVoiceAssistant && (
        <VoiceAssistantModal
          currency={settings?.currency}
          isOpen={showVoiceAssistant}
          onClose={() => setShowVoiceAssistant(false)}
          parts={parts}
          customers={customers}
          allowedActions={{
            sale: effectiveRole === 'مدير عام' || Boolean(effectivePermissions?.canSellPos),
            inventory: effectiveRole === 'مدير عام' || Boolean(effectivePermissions?.canManageInventory),
            treasury: effectiveRole === 'مدير عام' || Boolean(effectivePermissions?.canManageTreasury),
            purchases: effectiveRole === 'مدير عام' || Boolean(effectivePermissions?.canManagePurchases),
          }}
          onDirectSale={(part: AutoPart, quantity: number, custName: string, payMethod: string) => {
            const total = part.salePrice * quantity;
            const aiTotals = computeTotals(
              [{ partId: part.id, qty: quantity, unitPrice: part.salePrice, unitCost: part.costPrice }],
              0,
              settings.vatRate,
              Boolean(settings.taxRegistered),
              Boolean(settings.pricesIncludeVat),
            );
            const newInv: Invoice = {
              id: `INV-V-${Date.now()}`,
              invoiceNumber: nextSalesInvoiceNumber(invoices),
              date: cairoDateKey(new Date()),
              time: new Date().toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo' }),
              customerName: custName,
              customerType: 'تجزئة',
              items: [{
                partId: part.id,
                partNumber: part.partNumber,
                partName: part.name,
                quantity,
                unitPrice: part.salePrice,
                costPrice: part.costPrice,
                total,
                taxAmount: aiTotals.tax / 100,
              }],
              subtotal: aiTotals.subtotal / 100,
              tax: aiTotals.tax / 100,
              discount: 0,
              grandTotal: aiTotals.grandTotal / 100,
              paymentMethod: payMethod as PaymentMethod,
              status: 'مسددة',
              cashierName: currentUser?.employeeName || 'الكاشير'
            };
            return handleCreateInvoice(newInv);
          }}
          onOpenAudit={(part: AutoPart) => {
            setSelectedAuditPart(part);
            setShowInventoryAudit(true);
          }}
          onRestock={(partId: string, quantity: number) => {
            if (!parts.some(p => p.id === partId) || quantity <= 0) return false;
            handleUpdateStock(partId, quantity);
            return true;
          }}
          onAddExpense={(title: string, amount: number) => {
            const newExp: Expense = {
              id: `EXP-${Date.now()}`,
              title,
              amount,
              category: 'صيانة ونثريات وضيافة',
              date: new Date().toISOString().split('T')[0],
              paymentMethod: 'نقدي',
              notes: 'أمر صوتي ذكي',
              recordedBy: currentUser?.employeeName || 'الكاشير'
            };
            if (!Number.isFinite(amount) || amount <= 0) return false;
            handleAddExpense(newExp);
            return true;
          }}
          onOpenNotifications={() => {
            setShowVoiceAssistant(false);
            setShowNotifications(true);
          }}
          onNavigateTab={(tab: ActiveTab) => {
            setShowVoiceAssistant(false);
            setCurrentTab(tab);
          }}
          currentSession={currentUser!}
          invoices={invoices}
          suppliers={suppliers}
          supplierPaymentSchedules={supplierPaymentSchedules}
          onCreateSupplierPaymentSchedules={(rows) => {
            if (!(effectiveRole === 'مدير عام' || effectivePermissions?.canManagePurchases) || !Array.isArray(rows) || !rows.length) return false;
            const existingIds = new Set(supplierPaymentSchedules.map(x => x.id));
            if (rows.some(x => !x.id || existingIds.has(x.id) || !suppliers.some(s => s.id === x.supplierId) || !Number.isFinite(x.amount) || x.amount <= 0 || x.amountPaid !== 0 || x.status !== 'scheduled')) return false;
            const updated = [...supplierPaymentSchedules, ...rows];
            setSupplierPaymentSchedules(updated);
            persistChanges({ supplierPaymentSchedules: updated });
            return true;
          }}
          shopName={activeTenant.companyName}
        />
      )}

      {/* 10. Inventory Audit Modal */}
      {canUseInventoryFeature && showInventoryAudit && (
        <InventoryAuditModal
          part={selectedAuditPart}
          isOpen={showInventoryAudit}
          onClose={() => setShowInventoryAudit(false)}
          onQuickRestock={(partId: string, amount: number) => {
            handleUpdateStock(partId, amount);
          }}
          onQuickSale={(part: AutoPart) => {
            handleAddToCart(part);
            setCurrentTab('pos');
            setShowInventoryAudit(false);
          }}
        />
      )}

      {/* 11. System Deployment Guide Modal */}
      {showDeploymentGuide && (
        <SystemDeploymentGuideModal
          isOpen={showDeploymentGuide}
          onClose={() => setShowDeploymentGuide(false)}
          onOpenActivation={() => {
            setShowDeploymentGuide(false);
            setShowActivationGateway(true);
          }}
        />
      )}

      {/* 12. Invoice Detail & Print Modal */}
      {selectedInvoiceForDetail && (
        <InvoiceDetailModal
          isOpen={Boolean(selectedInvoiceForDetail)}
          onClose={() => setSelectedInvoiceForDetail(null)}
          invoice={invoices.find(i => i.id === selectedInvoiceForDetail.id) ?? selectedInvoiceForDetail}
          settings={settings}
        />
      )}

    </div>
  );
}
