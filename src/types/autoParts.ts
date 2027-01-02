// ماركات السيارات قابلة للإضافة والحذف من قبل المستخدم، لذلك هي نص حر وليست قائمة ثابتة
export type CarBrand = string;

export type PartCategory = 
  | 'فلاتر وزيوت' 
  | 'فرامل ومكابح' 
  | 'محرك وكهرباء' 
  | 'عضلات ومساعدات' 
  | 'تبريد وتكييف' 
  | 'كهرباء وإلكترونيات'
  | 'إنارة وبودي';

export interface CarModel {
  id: string;
  brand: CarBrand;
  modelName: string;
  yearFrom: number;
  yearTo: number;
  engineSpecs?: string;
  generation?: string;
  notes?: string;
}

export interface PartAlternative {
  id: string;
  partId: string;
  alternativePartNumber: string;
  alternativeName: string;
  brand: string;
  origin: string;
  salePrice: number;
  stockQuantity: number;
  compatibilityScore?: number; // e.g. 100%
  isScreenOrDisplay?: boolean;
}

export interface PartReservation {
  id: string;
  reservationNumber: string;
  partId: string;
  partNumber: string;
  partName: string;
  isAlternative?: boolean;
  isScreen?: boolean;
  quantity: number;
  customerName: string;
  customerPhone: string;
  carDetails: string;
  reservedAt: string;
  expiresAt: string;
  status: 'نشط' | 'تم التحويل لفاتورة' | 'ملغي' | 'منتهي';
  unitPrice: number;
  depositAmount: number; // عربون الحجز
  notes?: string;
}

export interface StocktakeSession { id:string; warehouseId:string; warehouseName:string; status:'assigned'|'in_progress'|'submitted'|'recount_submitted'|'reviewed'|'approved'|'cancelled'; countMode:'barcode'|'manual'|'mixed'; blindCount:boolean; createdAt:string; createdById:string; createdByName:string; assignedEmployeeIds:string[]; assignedEmployeeNames:string[]; recountOverrideById?:string; recountOverrideByName?:string; recountOverrideForEmployeeIds?:string[]; itemCount:number; discrepancyCount:number; items?:{partId:string;partNumber:string;partName:string;systemQuantity:number;countedQuantity:number;recountQuantity?:number;recountedById?:string;recountedByName?:string;recountedAt?:string;thirdRecountQuantity?:number;thirdRecountedById?:string;thirdRecountedByName?:string;thirdRecountedAt?:string; resolutionQuantity?:number; resolutionReason?:string; resolvedById?:string; resolvedByName?:string; resolvedAt?:string}[]; submittedAt?:string; recountSubmittedAt?:string; reviewedById?:string; reviewedByName?:string; approvedById?:string; approvedByName?:string; recounts?:{partId:string;employeeId:string;employeeName:string;quantity:number;countedAt:string}[]; notes?:string; }

export interface InventoryDiscrepancyError {
  id: string;
  errorNumber: string;
  partId: string;
  partNumber: string;
  partName: string;
  shelfLocation: string;
  systemStock: number;
  actualPhysicalStock: number;
  differenceQty: number; // positive = surplus, negative = deficit
  errorType: 'عجز / نقص مخزني' | 'فائض غير مسجل' | 'تلف / كسر في المخزن' | 'خطأ في التوريد' | 'صنف منتهي الصلاحية';
  estimatedFinancialImpact: number;
  recordedDate: string;
  correctedDate?: string;
  isCorrected: boolean;
  correctionAction?: 'تعديل رصيد المخزن' | 'خصم من أمين المخزن' | 'تسوية جردية أرباح وخسائر' | 'قيد انتظار';
  imageUrl?: string;
  notes: string;
  auditorName: string;
  /** Warehouse-specific stocktake snapshot; missing on legacy discrepancies means main warehouse. */
  warehouseId?: string;
  warehouseName?: string;
  stocktakeSessionId?: string;
  snapshotWarehouseStock?: number;
  correctedBy?: string;
  stocktakeReviewedBy?: string;
  stocktakeApprovedBy?: string;
}

export interface AutoPart {
  id: string;
  partNumber: string; // OEM or SKU
  name: string;
  brand: CarBrand;
  compatibleModels: string; // e.g. "كامري 2018-2024 / أفلون"
  category: PartCategory;
  origin: 'أصلي وكالة OEM' | 'ياباني Denso' | 'كوري Mobis' | 'ألماني Bosch' | 'تجاري درجة 1' | 'ياباني KYB' | 'ألماني Brembo' | 'ألماني Gates' | 'كوري Valeo PHC' | string;
  shelfLocation: string; // e.g. "رف A-14"
  costPrice: number;
  salePrice: number;
  stockQuantity: number;
  reservedQuantity?: number; // محجوز
  minAlertStock: number;
  unit: string; // حبة، طقم، لتر
  barcode?: string; // الباركود الداخلي/الأساسي للصنف
  internalBarcode?: string; // باركود MALVIA الداخلي
  supplierBarcode?: string; // باركود المورد (اختياري)
  extraBarcodes?: { value: string; kind: 'internal' | 'supplier'; label?: string }[]; // أكواد إضافية للصنف
  imageUrl?: string; // صورة القطعة للمعاينة والمشاركة
  isScreenOrDisplay?: boolean; // هل القطعة شاشة أو تابلوه
  alternatives?: PartAlternative[]; // البدائل المتطابقة
  createdAt?: string; // تاريخ إضافة الصنف للمخزن (YYYY-MM-DD)
  updatedAt?: string; // تاريخ آخر حركة على رصيد الصنف (YYYY-MM-DD)
  tracking?: import('../utils/trackingLogic').TrackingMode; // تتبع الدفعات/السيريال (غير موجود = بدون تتبع)
}

export interface CartItem {
  part: AutoPart;
  quantity: number;
  customPrice?: number; // متاح تعديل سعر البيع من خلال الفاتورة
}

export interface SalesDraft {
  id: string;
  createdAt: string;
  updatedAt: string;
  items: CartItem[];
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  customerType: 'تجزئة' | 'ورشة' | 'شركة نقليات';
  carBrand?: string;
  carModel?: string;
  carYear?: string;
  carDetails?: string;
  warehouseId?: string;
  subtotal: number;
  discountAmount: number;
  redeemPoints: number;
  paymentMethod: PaymentMethod | string;
  cashGiven?: string;
  splitEnabled: boolean;
  splitMethod: string;
  splitAmount?: string;
  paymentBankAccountId?: string;
  splitBankAccountId?: string;
  cashierId?: string;
  cashierName: string;
  serialSelections?: Record<string, string[]>;
}

export type PaymentMethod = 
  | 'كاش (نقدي)' 
  | 'نقدي'
  | 'آجل (شكك / حساب ورشة)' 
  | 'آجل / حساب ورشة'
  | 'إنستاباي / InstaPay' 
  | 'انستاباي / InstaPay'
  | 'فودافون كاش ومحافظ إلكترونية' 
  | 'محفظة إلكترونية'
  | 'فيزا / بطاقة بنكية'
  | 'فيزا / بطاقة'
  | 'شبكة / مدى'
  | string;

export interface InvoiceItem {
  lineId?: string; // معرف ثابت لسطر الفاتورة حتى مع تكرار الصنف أو اختلاف السعر
  partId?: string; // معرّف الصنف (المطابقة به أدق من الاسم/الرقم)
  partNumber: string;
  partName: string;
  quantity: number;
  unitPrice: number; // سعر البيع (معدل أو افتراضي)
  originalPrice?: number;
  costPrice?: number; // تكلفة الوحدة وقت البيع (لحساب تكلفة البضاعة المباعة بدقة)
  total: number;
  taxAmount?: number; // حصة الضريبة المحسوبة على هذا السطر
  returnedQuantity?: number;
  batchAllocations?: import('../utils/trackingLogic').BatchAllocation[]; // الدفعات المسحوبة (للأصناف ذات الدفعات)
  serials?: string[];          // الأرقام التسلسلية المباعة
  returnedSerials?: string[];  // التي رجعت بمرتجع
}

export interface InvoicePayment {
  method: PaymentMethod | string;
  amount: number;
  bankAccountId?: string;
}

export interface InvoiceSettlement {
  amount: number;
  date: string;
  time: string;
  paymentMethod: PaymentMethod | string;
  receiptNumber: string;
}

export type AuditAction =
  | 'invoice.create' | 'invoice.price_override' | 'invoice.discount' | 'invoice.void'
  | 'sales_return.create' | 'sales_return.delete'
  | 'purchase.create' | 'purchase_return.create' | 'purchase_return.delete' | 'purchase_return.settle'
  | 'stock.adjust' | 'part.restock' | 'customer.collect' | 'customer.credit_limit' | 'loyalty.adjust' | 'cheque.create' | 'cheque.action' | 'batch.create' | 'batch.writeoff' | 'serial.register' | 'serial.scrap' | 'stock.transfer' | 'supplier.payment'
  | 'shift.open' | 'shift.close' | 'shift.variance' | 'shift.handover.accept' | 'part.delete' | 'part.update'
  | 'partner.add' | 'partner.share.update' | 'partner.capital.add' | 'partner.profit.reinvest' | 'partner.profile.update' | 'partner.withdrawal' | 'partner.advance' | 'partner.exit' | 'partner.settlement.payment' | 'partner.current_account' | 'bank.settlement' | 'bank.transfer' | 'capital.opening.create'
  | 'treasury.income' | 'expense.update' | 'expense.delete' | 'customer.update' | 'customer.archive' | 'stocktake.resolve';

export interface AuditEntry {
  id: string;
  at: string;          // ISO
  userId?: string;
  userName: string;
  userRole?: string;
  action: AuditAction;
  entityId?: string;   // رقم المستند
  summary: string;
  amount?: number;
}

export type StockMovementType =
  | 'sale' | 'sale_void' | 'sales_return' | 'purchase' | 'purchase_return' | 'adjustment' | 'import' | 'sales_return_delete' | 'purchase_return_delete';

export interface StockMovement {
  id: string;
  at: string;          // ISO
  partId: string;
  partNumber: string;
  partName: string;
  type: StockMovementType;
  qtyDelta: number;    // موجب وارد / سالب صادر
  balanceAfter: number;
  refId?: string;
  refNumber?: string;
  userName: string;
}

export interface Invoice {
  id: string;
  invoiceNumber: string;
  date: string;
  time: string;
  customerName: string;
  customerPhone?: string;
  customerType: 'تجزئة' | 'ورشة' | 'شركة نقليات';
  carDetails?: string;
  carBrand?: string; // ماركة السيارة المختارة وقت البيع
  carModel?: string; // موديل السيارة
  carYear?: string; // سنة الصنع (اختياري)
  items: InvoiceItem[];
  subtotal: number;
  tax: number; // ضريبة القيمة المضافة
  discount: number;
  grandTotal: number;
  paymentMethod: PaymentMethod | string;
  payments?: InvoicePayment[]; // الدفع المقسّم (كاش + فيزا ...). غيابه = دفعة واحدة بـ paymentMethod
  creditAmount?: number; // الجزء الآجل من إجمالي الفاتورة
  settlementPayments?: InvoiceSettlement[]; // التحصيلات المخصصة لهذه الفاتورة بالترتيب
  customerId?: string; // ربط الفاتورة بالعميل (بدل المطابقة بالاسم)
  cashierId?: string;
  cashierName: string;
  warehouseId?: string; // المخزن/الفرع الذي خرجت منه البضاعة (غير موجود = المخزن الرئيسي)
  loyaltyEarned?: number;         // نقاط ولاء اكتسبها العميل من هذه الفاتورة
  loyaltyRedeemedPoints?: number; // نقاط استبدلها العميل كخصم في هذه الفاتورة
  loyaltyDiscount?: number;       // قيمة الخصم الناتج عن النقاط (ج.م) وهو جزء من discount
  status?: 'آجلة' | 'مسددة جزئياً' | 'مسددة' | 'مرتجع جزئي' | 'مرتجع كلي' | 'ملغاة';
  paymentStatus?: 'آجلة' | 'مسددة جزئياً' | 'مسددة';
  returnedAmount?: number;
  voidedAt?: string;        // ISO — وقت الإلغاء
  voidedBy?: string;        // من نفّذ الإلغاء
  voidApprovedBy?: string;  // المدير الذي وافق
  voidReason?: string;
  notes?: string;
}

export interface Customer {
  id: string;
  name: string;
  type: 'ورشة فنية' | 'عميل تجزئة' | 'أسطول شركات';
  phone: string;
  balance: number; // الآجل المستحق
  totalPurchases: number;
  monthlyPurchases: number; // مشتريات الشهر الحالي
  invoicesCount?: number;
  lastVisit: string;
  creditLimit?: number; // حد الائتمان (ج.م) — القيمة الافتراضية 5,000 ج.م عند عدم التحديد
  loyaltyPoints?: number; // رصيد نقاط الولاء (يُدمج بالفرق على السحابة)
  chequesPending?: number; // (محسوب وغير محفوظ) شيكات واردة مفتوحة تُحتسب ضمن مخاطر الائتمان
  isArchived?: boolean; // حساب مؤرشف؛ يحتفظ بالفواتير والسجل ولا يظهر للبيع الجديد
}

export type ExpenseCategory = 
  | 'إيجار المحل والمستودع' 
  | 'رواتب وأجور' 
  | 'فواتير ومرافق (كهرباء/إنترنت)' 
  | 'شحن وتوصيل بضائع' 
  | 'صيانة ونثريات وضيافة' 
  | 'تسويات وعجز جردي'
  | 'رسوم وتراخيص حكومية'
  | 'عمولات ورسوم بنكية';

/**
 * سجل اعتماد مستند مالي (مصروف أو سند). الحقول كلها اختيارية على المستند نفسه
 * عشان المستندات القديمة تفضل صالحة من غير أي ترحيل.
 */
export interface DocumentApproval {
  status: 'pending' | 'approved' | 'rejected';
  requestedBy: string;
  requestedAt: string;
  decidedBy?: string;
  decidedAt?: string;
  note?: string;
}

export interface Expense {
  id: string;
  title: string;
  category: ExpenseCategory;
  amount: number;
  date: string;
  notes?: string;
  paymentMethod: PaymentMethod | string;
  bankAccountId?: string;
  bankLedgerEntryId?: string; // القيد البنكي الحالي المرتبط بالمصروف لتسهيل عكسه دون حذف التاريخ
  recordedBy: string;
  branchId?: string; // الفرع اللي اتصرف منه (غير موجود = الافتراضي)
  approval?: DocumentApproval;
}

export type CapitalTransactionType = 
  | 'تأسيس رأس مال' 
  | 'ضخ رأس مال إضافي' 
  | 'رسملة أرباح (إدخال أرباح في رأس المال)' 
  | 'تخفيض رأس مال / سحب';

export interface CapitalTransaction {
  id: string;
  partnerId: string;
  partnerName: string;
  type: CapitalTransactionType;
  amount: number;
  date: string;
  paymentMethod?: PaymentMethod | string;
  notes: string;
  recordedBy: string;
  sharePercentageBefore: number;
  sharePercentageAfter: number;
  capitalBefore: number;
  capitalAfter: number;
}

export interface Partner {
  id: string;
  name: string;
  role: string;
  phone: string;
  sharePercentage: number;
  initialCapital: number;
  addedCapital: number;
  reinvestedProfits: number;
  totalCurrentCapital: number;
  totalWithdrawn: number;
  joinDate: string;
  status?: 'ACTIVE' | 'EXIT_PENDING' | 'EXITED';
  exitDate?: string;
  exitReason?: string;
  exitSettlementId?: string;
}

export type PartnerWithdrawalKind = 'withdrawal' | 'advance';
export interface PartnerWithdrawal {
  id: string;
  partnerId: string;
  partnerName: string;
  kind: PartnerWithdrawalKind;
  amount: number;
  date: string;
  paymentMethod: PaymentMethod | string;
  bankAccountId?: string;
  reference?: string;
  notes?: string;
  recordedBy: string;
}

export type PartnerSettlementStatus = 'draft' | 'approved' | 'partially_paid' | 'paid' | 'cancelled';
export interface PartnerExitSettlement {
  id: string;
  partnerId: string;
  partnerName: string;
  exitDate: string;
  capitalEntitlement: number;
  profitEntitlement: number;
  otherEntitlements: number;
  withdrawalsDeducted: number;
  advancesDeducted: number;
  otherDeductions: number;
  netPayable: number;
  status: PartnerSettlementStatus;
  notes?: string;
  createdAt: string;
  createdBy: string;
  approvedAt?: string;
  approvedBy?: string;
  dueDate?: string;
}

export interface PartnerSettlementPayment {
  id: string;
  settlementId: string;
  partnerId: string;
  amount: number;
  date: string;
  paymentMethod: PaymentMethod | string;
  bankAccountId?: string;
  transferReference?: string;
  receiptNumber: string;
  notes?: string;
  recordedBy: string;
}

export type PartnerCurrentAccountMovementType =
  | 'partner_deposit'
  | 'partner_withdrawal'
  | 'partner_repayment'
  | 'company_repayment';

export interface PartnerCurrentAccountTransaction {
  id: string;
  partnerId: string;
  partnerName: string;
  type: PartnerCurrentAccountMovementType;
  amount: number;
  date: string;
  paymentMethod: PaymentMethod | string;
  bankAccountId?: string;
  relatedTransactionId?: string;
  treasuryTransactionId: string;
  reference?: string;
  notes?: string;
  recordedBy: string;
  createdAt: string;
}

export interface ProfitDistributionRecord {
  id: string;
  period: string;
  date: string;
  totalSales: number;
  costOfGoodsSold: number;
  grossProfit: number;
  totalExpenses: number;
  netProfit: number;
  paymentMethod?: PaymentMethod | string;
  bankAccountId?: string;
  partnerShares: {
    partnerId: string;
    partnerName: string;
    percentage: number;
    shareAmount: number;
  }[];
}

export interface Supplier {
  id: string;
  code: string;
  name: string;
  category: string;
  contactPerson: string;
  phone: string;
  address: string;
  taxNumber?: string;
  balance: number; // مستحقات المورد الإجمالية
  deferredDebt?: number; // فواتير مؤجلة مستحقة للمورد
  storeCredit?: number; // رصيد دائن لصالح المحل لدى المورد عند زيادة المرتجع
  totalSupplied: number;
  totalPaid: number;
  totalReturned?: number;
  lastPaymentDate?: string;
  notes?: string;
}

export type SupplierPaymentScheduleStatus = 'scheduled' | 'paid' | 'cancelled';
export type SupplierPaymentRecurrence = 'once' | 'weekly' | 'monthly' | 'every_n_days' | 'custom';

export interface SupplierPaymentSchedule {
  id: string; supplierId: string; supplierName: string; purchaseInvoiceId?: string; purchaseInvoiceNumber?: string;
  amount: number; amountPaid: number; dueDate: string; status: SupplierPaymentScheduleStatus;
  paymentId?: string; paymentIds?: string[]; treasuryTransactionId?: string; treasuryTransactionIds?: string[];
  notes?: string; createdAt: string; updatedAt: string;
  planId?: string; sequenceNumber?: number; recurrence?: SupplierPaymentRecurrence;
  recurrenceInterval?: number; recurrenceWeekdays?: number[]; recurrenceDayOfMonth?: number;
  planEndDate?: string; planTotalInstallments?: number;
}

export interface SupplierPayment {
  id: string;
  paymentNumber: string;
  supplierId: string;
  supplierName: string;
  amount: number;
  payableApplied?: number; // الجزء المسدد من مديونية المورد؛ والباقي دفعة مقدمة
  paymentDate: string;
  paymentMethod: PaymentMethod | string;
  bankAccountId?: string;
  treasurySource: string;
  notes?: string;
  recordedBy: string;
  scheduleId?: string;
}

export interface CustomerPayment {
  id: string;
  receiptNumber: string;
  customerId: string;
  customerName: string;
  amount: number;
  paymentDate: string;
  paymentMethod: PaymentMethod | string;
  treasuryTarget: string;
  notes?: string;
  recordedBy: string;
}

export interface PurchaseInvoiceItem {
  partId?: string;
  partNumber: string;
  partName: string;
  category: PartCategory;
  brand?: string; // ماركة السيارة (تُستخدم عند إضافة صنف جديد للمخزن تلقائياً)
  compatibleModels?: string; // موديلات السيارات المتوافقة كما وردت في فاتورة الشراء
  quantity: number;
  costPrice: number;
  salePrice: number;
  total: number;
  taxAmount?: number; // حصة ضريبة المدخلات لهذا السطر
  returnedQuantity?: number;
  tracking?: import('../utils/trackingLogic').TrackingMode; // للصنف الجديد عند أول توريد
  batchNo?: string;
  expiryDate?: string;         // YYYY-MM-DD
  serials?: string[];
}

export interface PurchaseInvoice {
  id: string;
  warehouseId?: string; // المخزن/الفرع المستلِم للبضاعة (غير موجود = المخزن الرئيسي)
  invoiceNumber: string;
  supplierInvoiceNumber?: string;
  date: string;
  time: string;
  supplierId: string;
  supplierName: string;
  items: PurchaseInvoiceItem[];
  subtotal: number;
  tax: number;
  discount: number;
  grandTotal: number;
  originalGrandTotal?: number;
  paymentStatus: 'مدفوعة نقداً' | 'آجل' | 'مسددة جزئياً' | 'مرتجع جزئي' | 'مرتجع كلي';
  amountPaid: number;
  supplierCreditApplied?: number; // رصيد دائن سابق استُخدم لتسوية هذه الفاتورة
  remainingBalance?: number;
  paymentMethod: PaymentMethod | string;
  bankAccountId?: string;
  notes?: string;
  receivedBy: string;
  returnedAmount?: number;
  /** Explicit goods-receipt lifecycle. Missing on legacy records is treated as received for compatibility. */
  receiptStatus?: 'pending' | 'received' | 'cancelled';
  receivedAt?: string;
  receivedById?: string;
  cancelledAt?: string;
  cancelledBy?: string;
  cancellationReason?: string;
  cancellationApprovedBy?: string;
}

export type PurchaseRequisitionStatus = 'DRAFT' | 'APPROVED' | 'SENT' | 'PARTIALLY_RECEIVED' | 'RECEIVED' | 'CANCELLED';

export interface PurchaseRequisitionItem {
  partId: string;
  partNumber: string;
  partName: string;
  brand?: string;
  compatibleModels?: string;
  unit: string;
  stockQuantity: number;
  minAlertStock: number;
  quantity: number;
  estimatedUnitCost: number;
  estimatedTotal: number;
}

export interface PurchaseRequisition {
  id: string;
  requisitionNumber: string;
  date: string;
  createdAt: string;
  updatedAt: string;
  supplierId?: string;
  supplierName?: string;
  status: PurchaseRequisitionStatus;
  items: PurchaseRequisitionItem[];
  estimatedTotal: number;
  notes?: string;
  createdBy: string;
}

export interface SalesReturnItem {
  lineId?: string; // يربط المرتجع بسطر الفاتورة الأصلي
  partId?: string; // يربط حركة المخزون بمعرّف الصنف
  partNumber: string;
  partName: string;
  quantity: number;
  unitPrice: number;
  total: number;
  reason?: string;
  serials?: string[]; // الأرقام التسلسلية المرتجعة فعلاً
}

export interface SalesReturn {
  id: string;
  returnNumber: string;
  invoiceId: string;
  invoiceNumber: string;
  date: string;
  time: string;
  customerName: string;
  customerId?: string;
  items: SalesReturnItem[];
  totalRefundAmount: number;
  refundMethod: 'نقدي (خصم من الخزنة)' | 'خصم من رصيد العميل الآجل' | 'إنستاباي / محفظة';
  treasuryDeducted: boolean;
  notes?: string;
  recordedBy: string;
  isCorrected?: boolean; // هل تم تصحيحه
}

export interface PurchaseReturnItem {
  partNumber: string;
  partName: string;
  quantity: number;
  unitCost: number;
  total: number;
  reason?: string;
}

export interface PurchaseReturn {
  id: string;
  returnNumber: string;
  purchaseInvoiceId: string;
  purchaseInvoiceNumber: string;
  supplierId: string;
  supplierName: string;
  date: string;
  time: string;
  items: PurchaseReturnItem[];
  totalReturnAmount: number;
  unpaidDebtBeforeReturn?: number;
  unpaidDebtAfterReturn?: number;
  rescheduledDebtReduction?: number;
  deductedFromDeferredDebt?: number; // تخفيض الفواتير المؤجلة
  creditedToStoreBalance?: number; // رصيد دائن للمحل
  cashRefundToTreasury: number;
  bankRefundToAccount?: number; // مبلغ مسترد إلى حساب بنكي محدد
  bankAccountId?: string; // الحساب البنكي المستلم لقيمة المرتجع
  notes?: string;
  recordedBy: string;
  isCorrected?: boolean;
  isSettled?: boolean; // تمت تسوية أثر المرتجع على رصيد المورد والفاتورة
}

export type TreasuryTransactionType = 'قبض' | 'صرف';

export interface TreasuryTransaction {
  id: string;
  txNumber: string;
  date: string;
  time: string;
  type: TreasuryTransactionType;
  category: 
    | 'مبيعات كاشير (فواتير بيع)'
    | 'تحصيل من عميل / ورشة'
    | 'سداد دفعة لمورد'
    | 'فاتورة مشتريات نقدية'
    | 'مرتجع مبيعات نقدي (صرف من الخزنة)'
    | 'مرتجع مشتريات نقدي (توريد للخزنة)'
    | 'إلغاء مرتجع مبيعات (رد للخزنة)'
    | 'إلغاء فاتورة بيع (رد للخزنة)'
    | 'إلغاء مرتجع مشتريات (عكس الاسترداد)'
    | 'استرداد إلغاء مرتجع مبيعات'
    | 'تسوية خطأ مخزني'
    | 'عربون حجز شاشة أو قطعة'
    | 'مصروفات تشغيلية'
    | 'ضخ رأس مال من شريك'
    | 'مسحوبات شريك'
    | 'سداد مستحقات شريك متخارج'
    | 'جاري شركاء - إيداع من شريك'
    | 'جاري شركاء - سحب شريك'
    | 'جاري شركاء - رد الشريك للمبلغ المسحوب'
    | 'جاري شركاء - سداد المنشأة للشريك'
    | 'توزيع أرباح'
    | 'إيداع نقدي إضافي'
    | 'سحب نقدي'
    | 'عجز درج (تسوية وردية)'
    | 'زيادة درج (تسوية وردية)'
    | 'ارتداد شيك وارد'
    | 'ارتداد شيك صادر'
    | 'تسوية مستحقات الفيزا'
    | 'إيداع صافي تسوية الفيزا بالبنك'
    | 'إيرادات أخرى'
    | 'عكس مصروفات تشغيلية'
    | 'تحويل بين الحسابات المالية';
  amount: number;
  paymentMethod: PaymentMethod | string;
  balanceAfter: number;
  referenceId?: string;
  bankAccountId?: string; // الحساب البنكي المحدد للحركات البنكية الجديدة
  description: string;
  recordedBy: string;
  at?: string;       // وقت التسجيل الفعلي (ISO) — يُختم تلقائياً للحركات الجديدة
  shiftId?: string;  // الوردية المفتوحة وقت الحركة (إن وجدت)
  branchId?: string; // الفرع اللي الحركة تخصه (غير موجود = الافتراضي)
  approval?: DocumentApproval; // اعتماد المدير للسندات اللي فوق الحد
}

// ---------- الورديات وجرد الدرج ----------
export interface ShiftCashLine { label: string; amount: number; }

export interface Shift {
  id: string;
  shiftNumber: string;            // مثال: SH-0007
  status: 'مفتوحة' | 'مغلقة';
  openedAt: string;               // ISO
  openedBy: string;
  openedById?: string;
  openingCash: number;            // الكاش الذي بدأت به الوردية (معدود)
  openingDenominations?: Record<string, number>;
  carryOverDiff?: number;         // فرق بين عدّ الافتتاح وكاش إقفال الوردية السابقة (+ زيادة / - عجز)
  openingNote?: string;
  // ---- تُملأ عند الإقفال ----
  closedAt?: string;
  closedBy?: string;
  closedById?: string;
  expectedCash?: number;          // الكاش المتوقع في الدرج وقت الإقفال
  countedCash?: number;           // الكاش الفعلي المعدود
  closingDenominations?: Record<string, number>;
  variance?: number;              // الفعلي - المتوقع: سالب = عجز، موجب = زيادة
  varianceNote?: string;
  variancePosted?: boolean;       // هل سُجلت التسوية في الخزنة
  cashIn?: number;                // إجمالي القبض النقدي خلال الوردية
  cashOut?: number;               // إجمالي الصرف النقدي خلال الوردية
  cashSales?: number;
  nonCash?: { instapay: number; visa: number; wallet: number; bank?: number };
  invoiceCount?: number;
  breakdown?: ShiftCashLine[];    // تفصيل الحركات النقدية حسب البند
  // ---- اعتماد استلام الوردية التالية ----
  handoverRequired?: boolean;
  handoverAcceptedAt?: string;
  handoverAcceptedBy?: string;
  handoverAcceptedById?: string;
  handoverReceivedCash?: number;
  handoverReceivedDenominations?: Record<string, number>;
  handoverVariance?: number;     // المستلم فعلياً - مبلغ إقفال الوردية السابقة
  handoverNote?: string;
}

export interface EmployeePermissions {
  canSellPos: boolean;
  canManageInventory: boolean;
  canManagePurchases: boolean;
  canManageTreasury: boolean;
  canViewReports: boolean;
  canManageSettings: boolean;
  canManagePartners: boolean;
  canManageExpenses?: boolean;
  canReceivePurchases?: boolean;
  /** Read-only visibility of operational cash drawer balances; does not grant treasury administration. */
  canViewCashBalances?: boolean;
  /** Allows registering incoming/outgoing cheques without access to full treasury administration. */
  canRegisterCheques?: boolean;
  /** Allows changing cheque lifecycle (deposit, clear, bounce, cancel). */
  canManageChequeLifecycle?: boolean;
  /** Allows posting/synchronizing accounting journal entries; separate from treasury administration. */
  canPostAccountingJournal?: boolean;
  simpleCashierMode?: boolean; // وضع الكاشير المبسط: شاشة بيع فقط بدون قوائم وأدوات متقدمة
}

export interface Employee {
  id: string;
  name: string;
  role: 'مدير عام' | 'كاشير مبيعات' | 'أمين مستودع' | 'محاسب مالي' | 'مسؤول مشتريات' | 'مشرف ورشة';
  phone: string;
  username?: string;
  password?: string;      // قديم (نص): يُحوَّل تلقائياً إلى passwordHash عند أول دخول
  passwordHash?: string;  // PBKDF2 (انظر services/passwordService.ts)
  email?: string;
  shift: 'صباحي' | 'مسائي' | 'شامل';
  salary: number;
  joinDate: string;
  status: 'نشط' | 'في إجازة' | 'معلق';
  permissions: EmployeePermissions;
}

export interface UserSession {
  tenantId: string;
  licenseKey: string;
  companyName: string;
  employeeId: string;
  employeeName: string;
  role: Employee['role'];
  permissions: EmployeePermissions;
  loginTime: string;
  /** Server-issued employee session token for cloud sync and privileged server operations; absent in offline-only sessions. */
  serverSessionToken?: string;
  serverSessionExpiresAt?: string;
}

export interface ShopSettings {
  systemName: string;
  shopName: string;
  shopSubtitle: string;
  logoUrl: string;
  phone: string;
  email?: string;
  address: string;
  commercialRegister: string;
  taxId: string;
  currency: string;
  vatRate: number;
  taxRegistered?: boolean; // المنشأة مسجلة/خاضعة لضريبة القيمة المضافة
  pricesIncludeVat?: boolean; // سعر البيع المدخل شامل الضريبة
  defaultMinAlertStock?: number; // حد التنبيه الافتراضي للأصناف الجديدة
  invoiceFooterNotes: string;
  activeEmployeeId: string;
  requireShiftForSales?: boolean; // إلزام فتح وردية قبل أي بيع في الكاشير
  carBrands?: string[]; // قائمة ماركات السيارات التي يتعامل معها المحل (بدون «شامل»)
  loyalty?: import('../utils/loyaltyLogic').LoyaltySettings; // برنامج الولاء (مغلق افتراضياً)
}

export type TenantPlan = 
  | 'تجريبي مجاني (14 يوم)' 
  | 'اشتراك شهري' 
  | 'باقة سنوية PRO' 
  | 'باقة VIP شاملة الفروع' 
  | 'ترخيص دائم مدى الحياة';

export type TenantStatus = 'نشط' | 'معلق مؤقتاً' | 'منتهي الصلاحية' | 'في انتظار التفعيل' | 'ملغي';

export interface TenantLicense {
  id: string;
  licenseKey: string;
  tenantId: string;
  companyName: string;
  ownerName: string;
  phone: string;
  city: string;
  plan: TenantPlan;
  subscriptionPrice?: number;
  startDate: string;
  expiryDate: string;
  maxEmployees: number;
  /** حد الفروع في الترخيص (الفروع وحدات عمل، غير المخازن). غيابه = فرع واحد. */
  branchLimit?: number;
  /** حد المستخدمين في الترخيص. غيابه = maxEmployees. */
  userLimit?: number;
  status: TenantStatus;
  allowedFeatures: {
    canUsePos: boolean;
    canUseInventory: boolean;
    canUsePurchases: boolean;
    canUseSuppliers: boolean;
    canUseCustomers: boolean;
    canUseTreasury: boolean;
    canUseReports: boolean;
    canUseVoiceAI: boolean;
  };
  notes?: string;
  devicesCount?: number;
  lastActiveDate?: string;
}

// ---------- المخازن والفروع ----------
// المخزن الرئيسي (id = 'main') ضمني دائماً ورصيده = إجمالي رصيد الصنف ناقص أرصدة باقي المخازن،
// فلا تتأثر أي شاشة قديمة: stockQuantity يظل «إجمالي الرصيد في كل المخازن».
export interface Warehouse {
  id: string;
  name: string;      // مثال: مخزن فرع مدينة نصر
  branchId?: string; // الفرع التابع له المخزن (غير موجود = مركزي/الافتراضي)
  branch?: string;   // وصف/عنوان اختياري
  active: boolean;
  createdAt: string;
}

/** رصيد صنف في مخزن غير رئيسي (يُدمج بالفرق على السحابة مثل stockQuantity). */
export interface StockLevel {
  id: string;        // `${partId}|${warehouseId}`
  partId: string;
  warehouseId: string;
  quantity: number;
}

export interface StockTransferLine { partId: string; partNumber: string; partName: string; quantity: number }
export interface StockTransfer {
  id: string;
  transferNumber: string;
  date: string;
  time: string;
  fromWarehouseId: string;
  toWarehouseId: string;
  items: StockTransferLine[];
  note?: string;
  createdBy: string;
}
