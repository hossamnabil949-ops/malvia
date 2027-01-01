import React, { useState, useMemo, useEffect, useRef } from 'react';
import { 
  Search, 
  Plus, 
  Minus, 
  Trash2, 
  User, 
  Check, 
  Receipt, 
  CreditCard, 
  DollarSign, 
  Layers, 
  RotateCcw,
  Sparkles,
  Barcode,
  Zap,
  Smartphone,
  Banknote,
  Clock,
  Mic,
  Edit3,
  Percent,
  CheckCircle2,
  Tag,
  CarFront,
  Lock,
  Unlock,
  ShieldCheck,
  X,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { nextSalesInvoiceNumber } from '../utils/invoiceNumber';
import { SaleError, computeTotals, validateSale, validateDiscountPolicy, toEgp, isCreditPayment } from '../utils/saleLogic';
import { cairoDateKey } from '../utils/reportsLogic';
import { AutoPart, CartItem, Customer, Invoice, SalesDraft, CarBrand, CarModel, PartCategory, PaymentMethod, Employee, Warehouse, StockLevel } from '../types/autoParts';
import { MAIN_WAREHOUSE_ID, MAIN_WAREHOUSE_NAME, availableIn } from '../utils/warehouseLogic';
import { SerialUnit, StockBatch, inStockUnits, expiryState, daysToExpiry } from '../utils/trackingLogic';
import { LoyaltySettings, resolveLoyalty, earnedPoints, pointsValue, maxRedeemablePoints } from '../utils/loyaltyLogic';
import { verifyOwnerPassword } from '../services/approvalService';
import type { BankAccount } from '../utils/bankLedger';
import { requiresDirectBankAccount } from '../utils/paymentMethods';
import { CAR_BRANDS, PART_CATEGORIES } from '../data/autoPartsData';
import { BrandBar } from './BrandBar';
import { BarcodeScanButton, useBarcodeWedge } from './BarcodeScanner';
import { beep, findPartByBarcode } from '../utils/barcodeLookup';

interface QuickPosViewProps {
  parts: AutoPart[];
  customers: Customer[];
  cart: CartItem[];
  onAddToCart: (part: AutoPart) => void;
  onUpdateCartQuantity: (partId: string, quantity: number) => void;
  onUpdateCartPrice: (partId: string, price: number) => void;
  onRemoveFromCart: (partId: string) => void;
  onClearCart: () => void;
  onCheckoutComplete: (invoice: Invoice) => boolean | void;
  bankAccounts?: BankAccount[];
  vatRate?: number;            // نسبة الضريبة من إعدادات المحل (%)
  taxRegistered?: boolean;
  pricesIncludeVat?: boolean;
  canSellBelowCost?: boolean;  // (غير مستخدم) البيع بأقل من التكلفة ممنوع للجميع حسب سياسة الخصم
  employees?: Employee[];      // للتحقق من باسورد المالك عند فتح تعديل السعر
  warehouses?: Warehouse[];    // المخازن/الفروع (لو فيه أكثر من مخزن يظهر اختيار مخزن البيع)
  stockLevels?: StockLevel[];
  loyalty?: LoyaltySettings;   // برنامج الولاء (غير ممرَّر أو مغلق = لا يظهر)
  onAddCustomer?: (customer: Customer) => void; // إضافة عميل جديد من داخل الكاشير
  serialUnits?: SerialUnit[];   // وحدات السيريال (لاختيار الأرقام عند بيع صنف سيريال)
  stockBatches?: StockBatch[];  // الدفعات (لعرض أقرب صلاحية والتحذير)
  maxDiscountPercent?: number; // الحد الأقصى للخصم % (افتراضي 10)
  cashierName?: string;
  cashierId?: string;
  onOpenVoiceAssistant?: () => void;
  onOpenReturns?: () => void;
  shiftOpen?: boolean;         // هل توجد وردية مفتوحة؟
  shiftRequired?: boolean;     // هل فتح الوردية إلزامي قبل البيع؟
  onOpenShifts?: () => void;
  carBrands?: string[];
  carModels?: CarModel[];
  invoices?: Invoice[];
  salesDrafts?: SalesDraft[];
  resumeSalesDraft?: SalesDraft | null;
  onSaveSalesDraft?: (draft: SalesDraft) => void;
  onResumeSalesDraft?: (draft: SalesDraft) => void;
  onResumeSalesDraftApplied?: () => void;
  onDeleteSalesDraft?: (draftId: string) => void;
  onAddBrand?: (brand: string) => void;
  onRemoveBrand?: (brand: string) => void;
}

export const QuickPosView: React.FC<QuickPosViewProps> = ({
  parts,
  customers,
  cart,
  onAddToCart,
  onUpdateCartQuantity,
  onUpdateCartPrice,
  onRemoveFromCart,
  onClearCart,
  onCheckoutComplete,
  bankAccounts = [],
  vatRate = 14,
  taxRegistered = false,
  pricesIncludeVat = false,
  canSellBelowCost = false,
  employees = [],
  warehouses = [],
  stockLevels = [],
  loyalty,
  onAddCustomer,
  serialUnits = [],
  stockBatches = [],
  maxDiscountPercent = 10,
  cashierName,
  cashierId,
  onOpenVoiceAssistant,
  onOpenReturns,
  shiftOpen = true,
  shiftRequired = false,
  onOpenShifts,
  carBrands = CAR_BRANDS,
  carModels = [],
  invoices = [],
  salesDrafts = [],
  resumeSalesDraft = null,
  onSaveSalesDraft,
  onResumeSalesDraft,
  onResumeSalesDraftApplied,
  onDeleteSalesDraft,
  onAddBrand,
  onRemoveBrand,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [selectedBrand, setSelectedBrand] = useState<CarBrand>('شامل');
  const [selectedCategory, setSelectedCategory] = useState<string>('الكل');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('cash');

  // مخزن البيع: يُحفظ على هذا الجهاز (كاشير كل فرع يبيع من مخزنه)
  const activeWarehouses = useMemo(() => warehouses.filter((w) => w.active), [warehouses]);
  const [warehouseChoice, setWarehouseChoice] = useState<string>(() => {
    try { return localStorage.getItem('malvia.pos.warehouse') || MAIN_WAREHOUSE_ID; } catch { return MAIN_WAREHOUSE_ID; }
  });
  const saleWarehouseId =
    warehouseChoice === MAIN_WAREHOUSE_ID || activeWarehouses.some((w) => w.id === warehouseChoice) ? warehouseChoice : MAIN_WAREHOUSE_ID;
  const chooseWarehouse = (id: string) => {
    setWarehouseChoice(id);
    try { localStorage.setItem('malvia.pos.warehouse', id); } catch { /* ignore */ }
  };
  const stockHere = (p: AutoPart): number => availableIn(p.stockQuantity, stockLevels, p.id, saleWarehouseId);
  const selectedCustomer = customers.find((c) => c.id === selectedCustomerId);
  const [redeemPoints, setRedeemPoints] = useState(0);

  // اختيار الأرقام التسلسلية لأصناف السيريال (لكل صنف قائمة المختار)
  const [serialSel, setSerialSel] = useState<Record<string, string[]>>({});
  const [serialInput, setSerialInput] = useState<Record<string, string>>({});
  useEffect(() => {
    // عند تقليل الكمية أو حذف الصنف نقصّ الاختيار الزائد
    setSerialSel((prev) => {
      let changed = false;
      const next: Record<string, string[]> = {};
      for (const [pid, list] of Object.entries(prev)) {
        const item = cart.find((c) => c.part.id === pid);
        if (!item) { changed = true; continue; }
        const trimmed = list.slice(0, item.quantity);
        if (trimmed.length !== list.length) changed = true;
        next[pid] = trimmed;
      }
      return changed ? next : prev;
    });
  }, [cart]);
  const toggleSerial = (pid: string, serial: string, max: number) =>
    setSerialSel((prev) => {
      const cur = prev[pid] ?? [];
      const has = cur.some((s) => s.toLowerCase() === serial.toLowerCase());
      if (has) return { ...prev, [pid]: cur.filter((s) => s.toLowerCase() !== serial.toLowerCase()) };
      return cur.length >= max ? prev : { ...prev, [pid]: [...cur, serial] };
    });
  const addTypedSerial = (item: CartItem) => {
    const typed = (serialInput[item.part.id] ?? '').trim();
    if (!typed) return;
    const unit = inStockUnits(serialUnits, item.part.id).find((u) => u.serial.toLowerCase() === typed.toLowerCase());
    if (!unit) { setSaleError(`الرقم التسلسلي «${typed}» غير متاح بالمخزن لهذا الصنف`); return; }
    setSaleError('');
    toggleSerial(item.part.id, unit.serial, item.quantity);
    setSerialInput((prev) => ({ ...prev, [item.part.id]: '' }));
  };

  // إضافة عميل جديد من الكاشير
  const [showNewCustomer, setShowNewCustomer] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustType, setNewCustType] = useState<Customer['type']>('عميل تجزئة');
  const [newCustNote, setNewCustNote] = useState('');

  const normText = (v: string) => v.replace(/[\s\u064B-\u065F]+/g, '').toLowerCase();
  const normPhone = (v: string) => v.replace(/[^0-9]/g, '');

  const handleQuickAddCustomer = () => {
    const name = newCustName.trim();
    if (!name || !onAddCustomer) return;
    const phone = normPhone(newCustPhone);
    if (phone.length < 7) { setNewCustNote('أدخل رقم هاتف صحيحاً لا يقل عن 7 أرقام قبل حفظ العميل.'); return; }
    // منع التكرار: نفس الموبايل أو نفس الاسم => نختار العميل الموجود بدل إنشاء نسخة ثانية
    const existing = customers.find(
      (c) => (phone.length >= 7 && normPhone(c.phone) === phone) || normText(c.name) === normText(name)
    );
    if (existing) {
      setSelectedCustomerId(existing.id);
      setCustomerPhoneInput(existing.phone || '');
      setNewCustNote(`العميل «${existing.name}» موجود بالفعل — تم اختياره`);
      return;
    }
    const created: Customer = {
      id: `cust-${Date.now()}`,
      name,
      type: newCustType,
      phone: newCustPhone.trim(),
      balance: 0,
      totalPurchases: 0,
      monthlyPurchases: 0,
      invoicesCount: 0,
      lastVisit: new Date().toISOString().split('T')[0],
      creditLimit: 5000,
    };
    onAddCustomer(created);
    setSelectedCustomerId(created.id);
    setCustomerPhoneInput(created.phone);
    setNewCustName('');
    setNewCustPhone('');
    setNewCustNote('');
    setShowNewCustomer(false);
  };
  const loyaltyCfg = resolveLoyalty(loyalty);
  useEffect(() => { setRedeemPoints(0); }, [selectedCustomerId, cart.length]);
  const [customerNameInput, setCustomerNameInput] = useState('زبون نقدي (قطاعي)');
  const [carDetailsInput, setCarDetailsInput] = useState('');
  const [customerPhoneInput, setCustomerPhoneInput] = useState('');
  const [carBrandInput, setCarBrandInput] = useState('');
  const [carModelInput, setCarModelInput] = useState('');
  const [carYearInput, setCarYearInput] = useState('');

  // موديلات الماركة المختارة (من قائمة موديلات السيارات المسجلة بالمخزن)
  const modelsForBrand = useMemo(
    () => carModels.filter((m) => m.brand === carBrandInput),
    [carModels, carBrandInput]
  );
  const yearsForModel = useMemo(() => {
    const m = modelsForBrand.find((x) => x.modelName === carModelInput);
    if (!m || !m.yearFrom || !m.yearTo) return [] as number[];
    const list: number[] = [];
    for (let y = m.yearTo; y >= m.yearFrom && list.length < 60; y--) list.push(y);
    return list;
  }, [modelsForBrand, carModelInput]);
  const [discountAmount, setDiscountAmount] = useState<number>(0);
  const [saleInvoiceDate, setSaleInvoiceDate] = useState<string>(() => cairoDateKey(new Date()));
  const todayInvoiceDate = cairoDateKey(new Date());

  // قفل تعديل السعر: يُفتح بباسورد المالك لفاتورة واحدة فقط ثم يُقفل تلقائياً
  const [priceUnlocked, setPriceUnlocked] = useState(false);
  const [showUnlockModal, setShowUnlockModal] = useState(false);
  const [ownerPass, setOwnerPass] = useState('');
  const [unlockError, setUnlockError] = useState('');
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [showLossWarning, setShowLossWarning] = useState(false);

  useEffect(() => {
    if (cart.length === 0) setPriceUnlocked(false);
  }, [cart.length]);

  const closeUnlockModal = () => {
    setShowUnlockModal(false);
    setOwnerPass('');
    setUnlockError('');
  };

  const handleUnlockPrices = async () => {
    setUnlockBusy(true);
    setUnlockError('');
    try {
      const owner = await verifyOwnerPassword(employees, ownerPass);
      if (!owner) { setUnlockError('باسورد المالك غير صحيح'); return; }
      setPriceUnlocked(true);
      closeUnlockModal();
    } finally {
      setUnlockBusy(false);
    }
  };

  // الحد الأدنى للمستخدم العادي فقط؛ المدير يتجاوز النسبة بعد التحقق من كلمة المرور.
  const minAllowedPrice = (part: AutoPart): number =>
    Math.max(part.costPrice, Math.ceil(part.salePrice * (100 - maxDiscountPercent)) / 100);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('كاش (نقدي)');
  const [cashGiven, setCashGiven] = useState<string>('');
  const [splitEnabled, setSplitEnabled] = useState<boolean>(false);
  const [splitMethod, setSplitMethod] = useState<string>('فيزا / بطاقة بنكية');
  const [splitAmount, setSplitAmount] = useState<string>('');
  const [paymentBankAccountId, setPaymentBankAccountId] = useState('');
  const [splitBankAccountId, setSplitBankAccountId] = useState('');
  const [showDrafts, setShowDrafts] = useState(false);
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  const [saleError, setSaleError] = useState<string>('');

  useEffect(() => {
    if (!resumeSalesDraft) return;
    const draft = resumeSalesDraft;
    setSelectedCustomerId(draft.customerId || 'cash');
    setCustomerNameInput(draft.customerName || 'زبون نقدي (قطاعي)');
    setCustomerPhoneInput(draft.customerPhone || '');
    setCarBrandInput(draft.carBrand || '');
    setCarModelInput(draft.carModel || '');
    setCarYearInput(draft.carYear || '');
    setCarDetailsInput(draft.carDetails || '');
    setDiscountAmount(draft.discountAmount || 0);
    setRedeemPoints(draft.redeemPoints || 0);
    setPaymentMethod((draft.paymentMethod || 'كاش (نقدي)') as PaymentMethod);
    setCashGiven(draft.cashGiven || '');
    setSplitEnabled(Boolean(draft.splitEnabled));
    setSplitMethod(draft.splitMethod || 'فيزا / بطاقة بنكية');
    setSplitAmount(draft.splitAmount || '');
    setPaymentBankAccountId(draft.paymentBankAccountId || '');
    setSplitBankAccountId(draft.splitBankAccountId || '');
    setWarehouseChoice(draft.warehouseId || MAIN_WAREHOUSE_ID);
    setSerialSel(draft.serialSelections || {});
    setActiveDraftId(draft.id);
    setShowDrafts(false);
    onResumeSalesDraftApplied?.();
  }, [resumeSalesDraft?.id]);
  // لا يُضاف الصنف إلا بعد تأكيده من نافذة الكاميرا؛ كل تأكيد يمثل قطعة واحدة.
  const [scanStatus, setScanStatus] = useState('');
  const handleBarcodeScan = (code: string) => {
    const part = findPartByBarcode(parts, code);
    if (!part) { beep(false); setScanStatus(`❌ الكود ${code} غير مسجّل`); setSaleError(`الباركود ${code} غير مسجّل لأي قطعة`); return; }
    const cartCount = cart.find(item => item.part.id === part.id)?.quantity || 0;
    if (stockHere(part) <= cartCount) { beep(false); setScanStatus(`⚠️ ${part.name} — الكمية غير متاحة`); setSaleError(`الكمية المطلوبة من «${part.name}» تتجاوز الرصيد المتاح`); return; }
    beep(true); setSaleError(''); onAddToCart(part); setScanStatus(`تمت إضافة ${part.name} إلى الفاتورة`);
  };
  useBarcodeWedge(handleBarcodeScan, true);

  const applyVat = taxRegistered;

  const brandCounts = useMemo(() => {
    const m: Record<string, number> = {};
    parts.forEach((p) => { m[p.brand] = (m[p.brand] || 0) + 1; });
    return m;
  }, [parts]);

  const filteredParts = useMemo(() => {
    return parts.filter((part) => {
      if (selectedBrand !== 'شامل' && part.brand !== selectedBrand) return false;
      if (selectedCategory !== 'الكل' && part.category !== selectedCategory) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        return (
          part.partNumber.toLowerCase().includes(q) ||
          (part.barcode || '').toLowerCase().includes(q) ||
          part.name.includes(q) ||
          part.compatibleModels.includes(q) ||
          part.shelfLocation.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [parts, selectedBrand, selectedCategory, searchQuery]);

  const subtotal = useMemo(() => {
    return cart.reduce((acc, item) => {
      const effectivePrice = item.customPrice !== undefined ? item.customPrice : item.part.salePrice;
      return acc + (effectivePrice * item.quantity);
    }, 0);
  }, [cart]);

  // أقصى خصم للفاتورة: ضمن حد الخصم الكلي (شامل أي تخفيض في أسعار الأصناف) ولا يهبط بالصافي تحت إجمالي التكلفة
  const maxInvoiceDiscount = useMemo(() => {
    const listTotal = cart.reduce((a, i) => a + i.part.salePrice * i.quantity, 0);
    const costTotal = cart.reduce((a, i) => a + i.part.costPrice * i.quantity, 0);
    const byPercent = listTotal * (maxDiscountPercent / 100) - (listTotal - subtotal);
    const byCost = subtotal - costTotal;
    return Math.max(0, Math.floor(Math.min(byPercent, byCost) * 100) / 100);
  }, [cart, subtotal, maxDiscountPercent]);

  const discount = Math.min(subtotal, Math.max(0, discountAmount));

  // استبدال نقاط الولاء: جزء من إجمالي الخصم، فيخضع لنفس سقف الخصم وحد التكلفة
  const customerPoints = Math.max(0, selectedCustomer?.loyaltyPoints ?? 0);
  const loyaltyActive = loyaltyCfg.enabled && Boolean(selectedCustomer);
  const maxPts = loyaltyActive
    ? maxRedeemablePoints({ balance: customerPoints, pointValueEgp: loyaltyCfg.pointValueEgp, minRedeemPoints: loyaltyCfg.minRedeemPoints, capEgp: Math.max(0, maxInvoiceDiscount - discount) })
    : 0;
  const redeemUsed = loyaltyActive && redeemPoints >= loyaltyCfg.minRedeemPoints ? Math.min(Math.floor(redeemPoints), maxPts) : 0;
  const loyaltyDiscount = pointsValue(redeemUsed, loyaltyCfg.pointValueEgp);
  const discountAll = Math.min(subtotal, Math.round((discount + loyaltyDiscount) * 100) / 100);

  const taxableAmount = Math.max(0, subtotal - discountAll);
  const tax = applyVat
    ? Math.round((pricesIncludeVat ? (taxableAmount * vatRate) / (100 + vatRate) : (taxableAmount * vatRate) / 100) * 100) / 100
    : 0;
  const grandTotal = Math.round((applyVat && pricesIncludeVat ? taxableAmount : taxableAmount + tax) * 100) / 100;

  // الدفع المقسّم: الطريقة الأساسية تغطي الباقي بعد المبلغ الثاني
  const splitValue = splitEnabled ? Math.min(grandTotal, Math.max(0, Number(splitAmount) || 0)) : 0;
  const primaryValue = Math.round((grandTotal - splitValue) * 100) / 100;

  const changeDue = paymentMethod === 'كاش (نقدي)' && Number(cashGiven) > primaryValue
    ? Number(cashGiven) - primaryValue
    : 0;

  const handleSaveSalesDraft = () => {
    if (!cart.length || !onSaveSalesDraft) return;
    const customer = customers.find(c => c.id === selectedCustomerId);
    const draft: SalesDraft = {
      id: activeDraftId || `draft-${Date.now()}`,
      createdAt: salesDrafts.find(d => d.id === activeDraftId)?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      items: cart.map(item => ({ ...item, part: { ...item.part } })),
      customerId: selectedCustomerId !== 'cash' ? selectedCustomerId : undefined,
      customerName: selectedCustomerId === 'cash' ? customerNameInput : (customer?.name || customerNameInput),
      customerPhone: customerPhoneInput || customer?.phone || '',
      customerType: customer?.type === 'ورشة فنية' ? 'ورشة' : 'تجزئة',
      carBrand: carBrandInput || undefined,
      carModel: carModelInput || undefined,
      carYear: carYearInput || undefined,
      carDetails: carDetailsInput || undefined,
      warehouseId: saleWarehouseId === MAIN_WAREHOUSE_ID ? undefined : saleWarehouseId,
      subtotal,
      discountAmount,
      redeemPoints,
      serialSelections: serialSel,
      paymentMethod,
      cashGiven,
      splitEnabled,
      splitMethod,
      splitAmount,
      paymentBankAccountId,
      splitBankAccountId,
      cashierId,
      cashierName: cashierName || 'كاشير المحل',
    };
    onSaveSalesDraft(draft);
    setActiveDraftId(draft.id);
    onClearCart();
    setSerialSel({});
    setSaleError('');
    setPriceUnlocked(false);
    setSplitEnabled(false);
    setSplitAmount('');
    setCashGiven('');
    setDiscountAmount(0);
    setSaleInvoiceDate(todayInvoiceDate);
    setRedeemPoints(0);
    setSelectedCustomerId('cash');
    setCustomerNameInput('زبون نقدي (قطاعي)');
    setCustomerPhoneInput('');
    setCarBrandInput('');
    setCarModelInput('');
    setCarYearInput('');
    setCarDetailsInput('');
    setActiveDraftId(null);
  };

  const handleCompleteSale = (lossConfirmed = false) => {
    if (cart.length === 0) return;
    setSaleError('');

    for (const item of cart) {
      if (item.part.tracking !== 'serial') continue;
      const picked = serialSel[item.part.id] ?? [];
      if (picked.length !== item.quantity) {
        setSaleError(`«${item.part.name}»: اختر ${item.quantity} رقم تسلسلي (المختار ${picked.length})`);
        return;
      }
    }

    const rawPayments = splitEnabled && splitValue > 0
      ? [{ method: paymentMethod as string, amount: primaryValue, bankAccountId: paymentBankAccountId }, { method: splitMethod, amount: splitValue, bankAccountId: splitBankAccountId }]
      : [{ method: paymentMethod as string, amount: grandTotal, bankAccountId: paymentBankAccountId }];
    if (rawPayments.some(payment => requiresDirectBankAccount(payment.method) && !bankAccounts.some(account => account.id === payment.bankAccountId && account.active))) {
      setSaleError('اختر حساباً بنكياً نشطاً لكل دفعة InstaPay أو تحويل بنكي قبل اعتماد الفاتورة.');
      return;
    }
    const payments = rawPayments.map(({ method, amount, bankAccountId }) => ({ method, amount, ...(requiresDirectBankAccount(method) ? { bankAccountId } : {}) }));

    // تحذير المدير عند وجود بيع بأقل من التكلفة، ولا يظهر إلا بعد تأكيده.
    const belowCostItems = cart.filter(item =>
      (item.customPrice !== undefined ? item.customPrice : item.part.salePrice) < item.part.costPrice
    );
    const netBeforeTax = subtotal - discountAll;
    const totalCost = cart.reduce((sum, item) => sum + item.part.costPrice * item.quantity, 0);
    const belowCostInvoice = belowCostItems.length > 0 || netBeforeTax < totalCost;
    if (belowCostInvoice && !lossConfirmed) {
      setShowLossWarning(true);
      return;
    }

    // تحقق قبل أي تأثير: رصيد، أسعار، خصم، دفع، آجل
    try {
      const lines = cart.map((item) => ({
        partId: item.part.id,
        qty: item.quantity,
        unitPrice: item.customPrice !== undefined ? item.customPrice : item.part.salePrice,
        unitCost: item.part.costPrice,
      }));
      if (!priceUnlocked) validateDiscountPolicy(
        cart.map((item) => ({
          qty: item.quantity,
          listPrice: item.part.salePrice,
          unitPrice: item.customPrice !== undefined ? item.customPrice : item.part.salePrice,
          unitCost: item.part.costPrice,
        })),
        discountAll,
        maxDiscountPercent
      );
      const totals = computeTotals(lines, discountAll, vatRate, applyVat, pricesIncludeVat);
      const hasCredit = payments.some((p) => isCreditPayment(p.method));
      const hasNewName = selectedCustomerId === 'cash' && customerNameInput.trim().length > 0;
      validateSale(
        lines,
        parts.map((p) => ({ id: p.id, stockQuantity: stockHere(p) })),
        totals,
        payments,
        {
          allowBelowCost: lossConfirmed, // لا يُسمح بأقل من التكلفة إلا بعد موافقة المدير الصريحة
          customerId: hasCredit ? (selectedCustomerId !== 'cash' ? selectedCustomerId : hasNewName ? 'new' : undefined) : undefined,
          customerBalance: (selectedCustomer?.balance ?? 0) + (selectedCustomer?.chequesPending ?? 0),
          customerCreditLimit: selectedCustomer?.creditLimit ?? 0,
        }
      );
    } catch (e) {
      const code = e instanceof SaleError ? e.code : 'UNKNOWN';
      const messages: Record<string, string> = {
        OUT_OF_STOCK: activeWarehouses.length > 0 ? 'الكمية المطلوبة أكبر من الرصيد المتاح في هذا المخزن لأحد الأصناف' : 'الكمية المطلوبة أكبر من الرصيد المتاح لأحد الأصناف',
        PRICE_BELOW_COST: 'لا يمكن البيع بأقل من سعر التكلفة',
        DISCOUNT_OVER_LIMIT: `الخصم أكبر من الحد المسموح (${maxDiscountPercent}%)`,
        INVALID_QTY: 'كمية غير صالحة في الفاتورة',
        INVALID_PRICE: 'سعر غير صالح في الفاتورة',
        DISCOUNT_EXCEEDS_SUBTOTAL: 'الخصم أكبر من قيمة الفاتورة',
        PAYMENT_MISMATCH: 'مجموع المدفوعات لا يساوي إجمالي الفاتورة',
        CREDIT_REQUIRES_CUSTOMER: 'البيع الآجل يتطلب اختيار عميل أو كتابة اسمه',
        CREDIT_LIMIT_EXCEEDED: `البيع الآجل يتجاوز حد ائتمان العميل (الحد ${(selectedCustomer?.creditLimit ?? 0).toLocaleString('en-US')} ج.م، مديونيته الحالية ${Math.max(0, selectedCustomer?.balance ?? 0).toLocaleString('en-US')} ج.م)`,
        EMPTY_CART: 'السلة فارغة',
      };
      setSaleError(messages[code] || 'تعذّر إتمام الفاتورة');
      return;
    }

    const customerObj = customers.find((c) => c.id === selectedCustomerId);
    const finalCustomerName = selectedCustomerId === 'cash' ? customerNameInput : customerObj?.name || customerNameInput;
    const finalCustomerType = customerObj?.type === 'ورشة فنية' ? 'ورشة' : 'تجزئة';

    const phone = customerPhoneInput.trim() || customerObj?.phone || '';
    const carDetailsFull = [carBrandInput, carModelInput.trim(), carYearInput.trim(), carDetailsInput.trim()]
      .filter(Boolean)
      .join(' ');

    const newInvoice: Invoice = {
      id: `inv-${Date.now()}`,
      invoiceNumber: nextSalesInvoiceNumber(invoices),
      warehouseId: saleWarehouseId === MAIN_WAREHOUSE_ID ? undefined : saleWarehouseId,
      date: saleInvoiceDate,
      time: new Date().toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo' }),
      customerName: finalCustomerName,
      customerPhone: phone,
      customerId: selectedCustomerId !== 'cash' ? selectedCustomerId : undefined,
      customerType: finalCustomerType,
      carDetails: carDetailsFull || undefined,
      carBrand: carBrandInput || undefined,
      carModel: carModelInput.trim() || undefined,
      carYear: carYearInput.trim() || undefined,
      items: cart.map((item) => {
        const effectivePrice = item.customPrice !== undefined ? item.customPrice : item.part.salePrice;
        return {
          partId: item.part.id,
          partNumber: item.part.partNumber,
          partName: item.part.name,
          quantity: item.quantity,
          unitPrice: effectivePrice,
          originalPrice: item.part.salePrice,
          costPrice: item.part.costPrice,
          total: effectivePrice * item.quantity,
          taxAmount: subtotal > 0 ? Number((tax * (effectivePrice * item.quantity / subtotal)).toFixed(2)) : 0,
          ...(item.part.tracking === 'serial' ? { serials: serialSel[item.part.id] ?? [] } : {}),
        };
      }),
      subtotal,
      discount: discountAll,
      loyaltyRedeemedPoints: redeemUsed > 0 ? redeemUsed : undefined,
      loyaltyDiscount: loyaltyDiscount > 0 ? loyaltyDiscount : undefined,
      tax: Number(tax.toFixed(2)),
      grandTotal: Number(grandTotal.toFixed(2)),
      paymentMethod: payments.length > 1 ? 'مختلط (دفع مقسّم)' : paymentMethod,
      payments: payments.map((p) => ({ method: p.method, amount: p.amount, ...(p.bankAccountId ? { bankAccountId: p.bankAccountId } : {}) })),
      creditAmount: payments.filter(payment => isCreditPayment(payment.method)).reduce((total, payment) => total + payment.amount, 0),
      settlementPayments: [],
      cashierId,
      cashierName: cashierName || 'كاشير المحل',
      status: payments.some(payment => isCreditPayment(payment.method))
        ? (payments.every(payment => isCreditPayment(payment.method)) ? 'آجلة' : 'مسددة جزئياً')
        : 'مسددة',
      paymentStatus: payments.some(payment => isCreditPayment(payment.method))
        ? (payments.every(payment => isCreditPayment(payment.method)) ? 'آجلة' : 'مسددة جزئياً')
        : 'مسددة',
    };

    const accepted = onCheckoutComplete(newInvoice);
    if (accepted === false) return; // رُفضت الفاتورة (مثلاً رصيد تغيّر): لا نمسح السلة
    if (activeDraftId) onDeleteSalesDraft?.(activeDraftId);
    setActiveDraftId(null);

    confetti({ particleCount: 50, spread: 60, origin: { y: 0.7 } });
    onClearCart();
    setSerialSel({});
    setPriceUnlocked(false);
    setSplitEnabled(false);
    setSplitAmount('');
    setPaymentBankAccountId('');
    setSplitBankAccountId('');
    setDiscountAmount(0);
    setCashGiven('');
    setCarDetailsInput('');
    setCustomerPhoneInput('');
    setCarBrandInput('');
    setCarModelInput('');
    setCarYearInput('');
  };

  const buildLabel = typeof __APP_BUILD__ !== 'undefined' ? __APP_BUILD__ : 'dev';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-5 pb-28 lg:pb-12" data-mobile-pos="true">
      {activeWarehouses.length > 0 && (
        <div className="lg:col-span-12 flex items-center gap-2 text-xs">
          <span className="font-bold text-neutral-400">البيع من:</span>
          <select
            value={saleWarehouseId}
            onChange={(e) => chooseWarehouse(e.target.value)}
            className="h-8 px-3 rounded-xl bg-surface-1 border border-amber-500/40 text-xs font-bold text-amber-300 focus:outline-none focus:border-amber-400"
          >
            <option value={MAIN_WAREHOUSE_ID}>{MAIN_WAREHOUSE_NAME}</option>
            {activeWarehouses.map((w) => (<option key={w.id} value={w.id}>{w.name}</option>))}
          </select>
        </div>
      )}
      <div className="lg:col-span-12 -mb-3 text-[10px] text-neutral-600 flex items-center gap-1.5">
        <Lock className="w-3 h-3" />
        <span>قفل الأسعار مفعّل · حد الخصم {maxDiscountPercent}% · إصدار {buildLabel}</span>
      </div>
      <div className="malvia-pos-catalog lg:col-span-7 space-y-3 sm:space-y-4 min-w-0">
        {!shiftOpen && onOpenShifts && (
          <button
            onClick={onOpenShifts}
            className={`w-full p-3 rounded-2xl border text-xs font-bold flex items-center justify-between gap-2 text-right transition-all ${
              shiftRequired
                ? 'bg-rose-500/15 border-rose-500/40 text-rose-200 hover:bg-rose-500/25'
                : 'bg-amber-500/10 border-amber-500/30 text-amber-200 hover:bg-amber-500/20'
            }`}
          >
            <span>
              {shiftRequired
                ? 'مفيش وردية مفتوحة — لازم تفتح وردية وتعدّ كاش الدرج قبل البيع'
                : 'مفيش وردية مفتوحة — المبيعات مش هتتحسب على درج وردية. افتح وردية'}
            </span>
            <span className="shrink-0 underline">فتح وردية ›</span>
          </button>
        )}
        <div className="malvia-pos-searchbar p-3.5 rounded-2xl bg-surface-2 border border-neutral-800 shadow-md flex items-center gap-3">
          <div className="relative flex-grow">
            <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث باسم القطعة أو رقم OEM أو موقع الرف..."
              className="w-full h-11 pr-10 pl-4 rounded-xl bg-surface-1 border border-neutral-700 text-white placeholder-neutral-500 text-xs focus:outline-none focus:border-amber-400"
            />
          </div>

          <BarcodeScanButton onScan={handleBarcodeScan} label="مسح" status={scanStatus} />

          {onOpenVoiceAssistant && (
            <button
              onClick={onOpenVoiceAssistant}
              className="px-3.5 h-11 rounded-xl bg-gradient-to-r from-amber-600 to-amber-600 hover:from-amber-500 hover:to-amber-500 text-[#ffffff] flex items-center gap-2 text-xs font-bold shadow-md transition-all shrink-0 active:scale-95"
              title="تسجيل وتنفيذ عمليات البيع والجرد بصوتك بالذكاء الاصطناعي"
            >
              <Mic className="w-4 h-4 text-amber-300 animate-pulse" />
              <span className="hidden sm:inline">أمر صوتي AI</span>
            </button>
          )}



          {onOpenReturns && (
            <button
              onClick={onOpenReturns}
              className="px-3 h-11 rounded-xl bg-rose-500/15 border border-rose-500/30 hover:bg-rose-500/25 text-rose-300 flex items-center gap-1.5 text-xs font-bold transition-all shrink-0"
              title="إجراء مرتجع مبيعات لزبون وصرف النقدية من الخزنة"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">مرتجع مبيعات</span>
            </button>
          )}
        </div>

        <BrandBar
          brands={carBrands}
          selected={selectedBrand}
          onSelect={setSelectedBrand}
          onAddBrand={onAddBrand}
          onRemoveBrand={onRemoveBrand}
          countByBrand={brandCounts}
          inactiveClass="bg-surface-2 text-neutral-400 hover:text-white border border-neutral-800"
        />

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
          <button
            onClick={() => setSelectedCategory('الكل')}
            className={`px-3 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap ${
              selectedCategory === 'الكل'
                ? 'bg-neutral-200 text-neutral-900 font-bold'
                : 'bg-neutral-800 text-neutral-400 hover:text-white'
            }`}
          >
            كافة الأصناف
          </button>
          {PART_CATEGORIES.map((cat) => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap ${
                selectedCategory === cat
                  ? 'bg-neutral-200 text-neutral-900 font-bold'
                  : 'bg-neutral-800 text-neutral-400 hover:text-white'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="malvia-pos-products grid grid-cols-2 sm:grid-cols-2 gap-2 sm:gap-3 max-h-[34dvh] sm:max-h-[440px] lg:max-h-[580px] overflow-y-auto overscroll-contain no-scrollbar p-0.5">
          {filteredParts.length === 0 ? (
            <div className="col-span-full py-12 text-center text-xs text-neutral-500 bg-surface-2 rounded-2xl border border-neutral-800">
              لا توجد قطع غيار مطابقة للبحث أو الماركة المحددة
            </div>
          ) : (
            filteredParts.map((part) => {
              const inCartItem = cart.find((item) => item.part.id === part.id);
              return (
                <div
                  key={part.id}
                  onClick={() => onAddToCart(part)}
                  className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between select-none ${
                    inCartItem
                      ? 'bg-amber-950/20 border-amber-500/50 shadow-md shadow-amber-500/5'
                      : 'bg-surface-2 border-neutral-800 hover:border-neutral-700 hover:bg-surface-3'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-mono text-[11px] text-amber-400 font-bold bg-amber-500/10 px-1.5 py-0.5 rounded">
                        {part.partNumber}
                      </span>
                      <div className="flex items-center gap-1">
                        {part.isScreenOrDisplay && (
                          <span className="text-[9px] px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 font-bold">
                          </span>
                        )}
                        <span className="text-[10px] text-neutral-400 bg-neutral-800/80 px-2 py-0.5 rounded-full font-medium">
                          {part.brand}
                        </span>
                      </div>
                    </div>

                    <h4 className="text-xs sm:text-sm font-bold text-white mt-1.5 line-clamp-2 leading-5">
                      {part.name}
                    </h4>

                    <p className="text-[10px] text-neutral-400 mt-0.5 line-clamp-2 leading-4">
                      {part.compatibleModels}
                    </p>
                  </div>

                  <div className="mt-3 pt-2.5 border-t border-neutral-800/80 flex items-center justify-between">
                    <div>
                      <div className="text-sm font-black text-white font-mono flex items-baseline gap-1">
                        {part.salePrice.toLocaleString('en-US')} <span className="text-[10px] font-bold text-amber-400">ج.م</span>
                      </div>
                      <span className="text-[10px] text-neutral-400">
                        {part.origin} · {part.shelfLocation}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                          stockHere(part) <= part.minAlertStock
                            ? 'bg-rose-500/20 text-rose-400'
                            : 'bg-emerald-500/20 text-emerald-400'
                        }`}
                      >
                        {stockHere(part)} {part.unit}
                      </span>

                      <button
                        type="button"
                        className={`w-7 h-7 rounded-lg flex items-center justify-center font-bold text-xs ${
                          inCartItem
                            ? 'bg-amber-500 text-neutral-950 font-black'
                            : 'bg-surface-3 text-neutral-200 hover:bg-amber-500 hover:text-neutral-950'
                        }`}
                      >
                        {inCartItem ? inCartItem.quantity : '+'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      <div className={`malvia-pos-cart-sheet ${mobileCartOpen ? "fixed inset-x-0 bottom-0 z-[60] h-[88dvh] max-h-[88dvh] rounded-t-3xl shadow-2xl overflow-hidden flex flex-col overscroll-y-contain touch-pan-y" : "hidden"} lg:col-span-5 lg:flex lg:static lg:z-auto lg:max-h-none lg:rounded-3xl lg:shadow-xl`}><div className="w-full min-h-0 h-full bg-surface-2 rounded-t-3xl lg:rounded-3xl border border-amber-500/25 p-3 sm:p-5 flex flex-col justify-start shadow-xl space-y-3 sm:space-y-4 max-h-full overflow-y-auto overscroll-contain lg:max-h-none lg:overflow-y-auto">
        <div>
          <div className="flex items-center justify-between pb-3 border-b border-neutral-800">
            <div className="flex items-center gap-2">
              <Receipt className="w-5 h-5 text-amber-400" />
              <div>
                <h3 className="text-sm font-bold text-white">فاتورة البيع الحالية (الكاشير)</h3>
                <button type="button" onClick={() => setMobileCartOpen(false)} className="lg:hidden p-2 rounded-xl bg-neutral-800 text-neutral-200" aria-label="إغلاق الفاتورة"><X className="w-4 h-4" /></button>
                <span className="text-[10px] text-emerald-400 font-bold block">
                  ★ متاح تعديل سعر البيع مباشرة لكل صنف
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs px-2 py-0.5 rounded-full bg-neutral-800 text-neutral-300 font-bold">
                {cart.reduce((sum, item) => sum + item.quantity, 0)} قطعة
              </span>

              {cart.length > 0 && (
                <button
                  onClick={onClearCart}
                  className="text-xs text-rose-400 hover:underline flex items-center gap-1 font-semibold"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>إلغاء</span>
                </button>
              )}
            </div>
          </div>

          <div className="py-3 space-y-2 border-b border-neutral-800/80">
            <div className="flex items-center justify-between text-xs">
              <span className="text-neutral-400 font-bold flex items-center gap-2">
                الزبون / الورشة:
                {onAddCustomer && (
                  <button
                    type="button"
                    onClick={() => { setShowNewCustomer((v) => !v); setNewCustNote(''); }}
                    className="text-[11px] font-bold text-amber-400 hover:text-amber-300"
                  >
                    {showNewCustomer ? 'إلغاء' : '+ عميل جديد'}
                  </button>
                )}
              </span>
              <select
                value={selectedCustomerId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedCustomerId(id);
                  const c = customers.find((x) => x.id === id);
                  setCustomerPhoneInput(c?.phone || '');
                }}
                className="bg-surface-1 border border-neutral-700 text-neutral-200 text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-amber-400"
              >
                <option value="cash">زبون نقدي / قطاعي</option>
                {customers.filter((c) => !c.isArchived).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.type})
                  </option>
                ))}
              </select>
            </div>

            {showNewCustomer && onAddCustomer && (
              <div className="p-2.5 rounded-xl bg-surface-1 border border-amber-500/40 space-y-2">
                <input
                  type="text"
                  value={newCustName}
                  onChange={(e) => { setNewCustName(e.target.value); setNewCustNote(''); }}
                  placeholder="اسم العميل / الورشة *"
                  className="w-full h-8 px-3 rounded-lg bg-surface-2 border border-neutral-700 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-amber-400"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="tel"
                    inputMode="tel"
                    value={newCustPhone}
                    onChange={(e) => { setNewCustPhone(e.target.value); setNewCustNote(''); }}
                    placeholder="التليفون"
                    className="h-8 px-3 rounded-lg bg-surface-2 border border-neutral-700 text-xs text-white placeholder-neutral-500 font-mono focus:outline-none focus:border-amber-400"
                  />
                  <select
                    value={newCustType}
                    onChange={(e) => setNewCustType(e.target.value as Customer['type'])}
                    className="h-8 px-2 rounded-lg bg-surface-2 border border-neutral-700 text-xs text-white focus:outline-none focus:border-amber-400"
                  >
                    <option value="عميل تجزئة">عميل تجزئة</option>
                    <option value="ورشة فنية">ورشة فنية</option>
                    <option value="أسطول شركات">أسطول شركات</option>
                  </select>
                </div>
                {newCustNote && <div className="text-[11px] font-bold text-sky-300">{newCustNote}</div>}
                <button
                  type="button"
                  onClick={handleQuickAddCustomer}
                  disabled={!newCustName.trim()}
                  className="w-full h-8 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed text-black text-xs font-black"
                >
                  حفظ واختيار العميل
                </button>
              </div>
            )}

            {selectedCustomerId === 'cash' ? (
              <input
                type="text"
                value={customerNameInput}
                onChange={(e) => setCustomerNameInput(e.target.value)}
                placeholder="اسم الزبون (اختياري)..."
                className="w-full h-8 px-3 rounded-lg bg-surface-1 border border-neutral-700 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-amber-400"
              />
            ) : (
              <div className="p-2 rounded-lg bg-surface-1 text-[11px] text-amber-300 flex justify-between">
                <span>رصيد الحساب الآجل (شكك):</span>
                <span className="font-bold">
                  {customers.find((c) => c.id === selectedCustomerId)?.balance.toLocaleString('en-US')} ج.م
                </span>
              </div>
            )}
            {selectedCustomer && (
              <div className="p-2 rounded-lg bg-surface-1 text-[11px] text-sky-300 flex justify-between">
                <span>حد الائتمان / المتاح:</span>
                <span className="font-bold font-mono">
                  {((selectedCustomer.creditLimit ?? 0) > 0 ? selectedCustomer.creditLimit as number : 5000).toLocaleString('en-US')} / {Math.max(0, ((selectedCustomer.creditLimit ?? 0) > 0 ? selectedCustomer.creditLimit as number : 5000) - Math.max(0, selectedCustomer.balance) - (selectedCustomer.chequesPending ?? 0)).toLocaleString('en-US')} ج.م
                </span>
              </div>
            )}

            <input
              type="tel"
              inputMode="tel"
              value={customerPhoneInput}
              onChange={(e) => setCustomerPhoneInput(e.target.value)}
              placeholder="رقم تليفون العميل (اختياري)"
              className="w-full h-8 px-3 rounded-lg bg-surface-1 border border-neutral-700 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-amber-400 font-mono"
            />

            <div className="grid grid-cols-3 gap-2">
              <select
                value={carBrandInput}
                onChange={(e) => { setCarBrandInput(e.target.value); setCarModelInput(''); setCarYearInput(''); }}
                className="h-8 px-2 rounded-lg bg-surface-1 border border-neutral-700 text-xs text-white focus:outline-none focus:border-amber-400"
              >
                <option value="">ماركة السيارة</option>
                {carBrands.filter((b) => b !== 'شامل').map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>

              <input
                type="text"
                list="pos-car-models"
                value={carModelInput}
                onChange={(e) => { setCarModelInput(e.target.value); setCarYearInput(''); }}
                placeholder={carBrandInput ? 'الموديل' : 'اختر الماركة أولاً'}
                className="h-8 px-2 rounded-lg bg-surface-1 border border-neutral-700 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-amber-400"
              />
              <datalist id="pos-car-models">
                {modelsForBrand.map((m) => (
                  <option key={m.id} value={m.modelName} />
                ))}
              </datalist>

              <input
                type="text"
                inputMode="numeric"
                list="pos-car-years"
                value={carYearInput}
                onChange={(e) => setCarYearInput(e.target.value.replace(/[^0-9]/g, '').slice(0, 4))}
                placeholder="السنة"
                className="h-8 px-2 rounded-lg bg-surface-1 border border-neutral-700 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-amber-400 font-mono"
              />
              <datalist id="pos-car-years">
                {yearsForModel.map((y) => (
                  <option key={y} value={String(y)} />
                ))}
              </datalist>
            </div>

            <input
              type="text"
              value={carDetailsInput}
              onChange={(e) => setCarDetailsInput(e.target.value)}
              placeholder="ملاحظات السيارة / رقم اللوحة (اختياري)"
              className="w-full h-8 px-3 rounded-lg bg-surface-1 border border-neutral-700 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-amber-400"
            />
          </div>

          <div className="divide-y divide-neutral-800/80 min-h-[160px] max-h-[38dvh] sm:max-h-[50vh] overflow-y-auto overscroll-contain no-scrollbar py-2">
            {cart.length === 0 ? (
              <div className="py-10 text-center text-xs text-neutral-500">
                لم تقم بإضافة أي قطعة إلى الفاتورة بعد. اضغط على أي صنف من القائمة لإضافته.
              </div>
            ) : (
              cart.map((item) => {
                const effectivePrice = item.customPrice !== undefined ? item.customPrice : item.part.salePrice;
                const rowTotal = effectivePrice * item.quantity;

                return (
                  <div key={item.part.id} className="py-2.5 flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <div className="flex-grow min-w-0 pr-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-xs font-bold text-amber-400">
                            {item.part.partNumber}
                          </span>
                          <span className="text-xs font-semibold text-white truncate">
                            {item.part.name}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <div className="flex items-center gap-1 bg-surface-1 border border-neutral-700 rounded-lg p-0.5">
                          <button
                            onClick={() => onUpdateCartQuantity(item.part.id, item.quantity - 1)}
                            className="w-5 h-5 rounded flex items-center justify-center text-neutral-400 hover:text-white"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="font-mono text-xs font-bold text-white min-w-4 text-center">
                            {item.quantity}
                          </span>
                          <button
                            onClick={() => onUpdateCartQuantity(item.part.id, item.quantity + 1)}
                            className="w-5 h-5 rounded flex items-center justify-center text-neutral-400 hover:text-white"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>

                        <button
                          onClick={() => onRemoveFromCart(item.part.id)}
                          className="text-neutral-500 hover:text-rose-400 p-1"
                          title="حذف من الفاتورة"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="malvia-price-control-row bg-surface-1 p-2.5 rounded-xl border border-neutral-800">
                      <div className="malvia-price-main">
                        <span className="text-[11px] text-neutral-400 font-bold whitespace-nowrap">سعر البيع للقطعة:</span>
                        <div className="malvia-price-editor">
                          <input
                            type="number"
                            min="0"
                            step="1"
                            inputMode="decimal"
                            aria-label={`سعر بيع ${item.part.name}`}
                            value={effectivePrice}
                            readOnly={!priceUnlocked}
                            onChange={(e) => {
                              if (!priceUnlocked) return;
                              const val = parseFloat(e.target.value);
                              onUpdateCartPrice(item.part.id, isNaN(val) ? 0 : val);
                            }}
                            onBlur={() => {
                              // المدير يملك صلاحية إدخال أي سعر؛ التحذير عند إتمام البيع إذا كان أقل من التكلفة.
                            }}
                            className={`malvia-price-input text-center text-xs font-mono font-bold rounded focus:outline-none ${
                              priceUnlocked
                                ? 'text-amber-300 bg-surface-2 border border-amber-500/50 focus:border-amber-400 focus:bg-surface-3'
                                : 'text-neutral-300 bg-surface-1 border border-neutral-700 cursor-not-allowed'
                            }`}
                            title={priceUnlocked ? 'تعديل سعر البيع بحرية بصلاحية المدير' : 'السعر مقفول — يحتاج باسورد المدير'}
                          />
                          <span className="text-[10px] text-neutral-400 font-bold">ج.م</span>
                          {priceUnlocked ? (
                            <button type="button" onClick={() => setPriceUnlocked(false)}
                              className="malvia-price-lock-button text-emerald-400 border-emerald-500/30"
                              title="إعادة قفل تعديل الأسعار" aria-label="إعادة قفل تعديل الأسعار">
                              <Unlock className="w-4 h-4" /><span>قفل السعر</span>
                            </button>
                          ) : (
                            <button type="button" onClick={() => setShowUnlockModal(true)}
                              className="malvia-price-lock-button text-amber-400 border-amber-500/30"
                              title="فتح تعديل السعر بباسورد المالك" aria-label="فتح تعديل السعر بباسورد المالك">
                              <Lock className="w-4 h-4" /><span>فتح القفل</span>
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="malvia-price-actions">
                        <button type="button" disabled={!priceUnlocked}
                          onClick={() => onUpdateCartPrice(item.part.id, minAllowedPrice(item.part))}
                          className="px-2.5 py-2 rounded-lg bg-neutral-800 hover:bg-neutral-700 disabled:opacity-40 disabled:cursor-not-allowed text-[10px] text-neutral-300 font-medium"
                          title={priceUnlocked ? 'أقصى خصم مسموح' : 'مقفول — يحتاج باسورد المالك'}>
                          -{maxDiscountPercent}% ورش
                        </button>
                        <button type="button" disabled={!priceUnlocked}
                          onClick={() => onUpdateCartPrice(item.part.id, item.part.salePrice)}
                          className="px-2.5 py-2 rounded-lg bg-neutral-800 hover:bg-neutral-700 disabled:opacity-40 disabled:cursor-not-allowed text-[10px] text-neutral-300 font-medium"
                          title="استعادة السعر الأصلي">الأصلي</button>
                      </div>
                      <div className="malvia-price-total">
                        <span className="text-xs font-mono font-bold text-white">
                          {rowTotal.toFixed(2)} <span className="text-[10px] text-neutral-400">ج.م</span>
                        </span>
                      </div>
                    </div>

                    {item.part.tracking === 'batch' && (() => {
                      const today = new Date().toISOString().slice(0, 10);
                      const mine = stockBatches.filter((b) => b.partId === item.part.id && b.quantity > 0);
                      const valid = mine.filter((b) => expiryState(b, today) !== 'expired');
                      const expired = mine.filter((b) => expiryState(b, today) === 'expired').reduce((s, b) => s + b.quantity, 0);
                      const nearest = valid.filter((b) => b.expiryDate).sort((a, b) => (a.expiryDate as string).localeCompare(b.expiryDate as string))[0];
                      const d = nearest ? daysToExpiry(nearest, today) : null;
                      return (
                        <div className="text-[10px] flex flex-wrap gap-x-3 gap-y-0.5">
                          {nearest && <span className={d !== null && d <= 30 ? 'text-amber-300 font-bold' : 'text-neutral-400'}>أقرب انتهاء: {nearest.expiryDate} (دفعة {nearest.batchNo})</span>}
                          <span className="text-neutral-500">يُباع الأقرب انتهاءً أولاً</span>
                          {expired > 0 && <span className="text-rose-400 font-bold">{expired} منتهية الصلاحية لا تُباع</span>}
                        </div>
                      );
                    })()}

                    {item.part.tracking === 'serial' && (() => {
                      const picked = serialSel[item.part.id] ?? [];
                      const available = inStockUnits(serialUnits, item.part.id);
                      return (
                        <div className="p-2 rounded-lg bg-surface-1 border border-neutral-700/80 space-y-1.5">
                          <div className="flex items-center justify-between text-[10px]">
                            <span className="font-bold text-neutral-300">الأرقام التسلسلية (المتاح {available.length})</span>
                            <span className={`font-bold ${picked.length === item.quantity ? 'text-emerald-400' : 'text-amber-300'}`}>
                              المختار {picked.length} / {item.quantity}
                            </span>
                          </div>
                          <div className="flex gap-1.5">
                            <input
                              value={serialInput[item.part.id] ?? ''}
                              onChange={(e) => setSerialInput((prev) => ({ ...prev, [item.part.id]: e.target.value }))}
                              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTypedSerial(item); } }}
                              placeholder="اكتب أو امسح الرقم ثم Enter"
                              className="flex-1 h-7 px-2 rounded bg-surface-2 border border-neutral-700 text-[11px] text-white font-mono focus:outline-none focus:border-amber-400"
                            />
                            <button type="button" onClick={() => addTypedSerial(item)} className="px-2 h-7 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold">إضافة</button>
                          </div>
                          <div className="flex flex-wrap gap-1 max-h-20 overflow-auto">
                            {available.slice(0, 60).map((u) => {
                              const on = picked.some((s) => s.toLowerCase() === u.serial.toLowerCase());
                              return (
                                <button
                                  key={u.id}
                                  type="button"
                                  onClick={() => toggleSerial(item.part.id, u.serial, item.quantity)}
                                  className={`px-1.5 h-6 rounded font-mono text-[10px] border ${on ? 'bg-emerald-500/25 border-emerald-500 text-emerald-200' : 'bg-surface-2 border-neutral-700 text-neutral-300 hover:border-neutral-500'}`}
                                >
                                  {u.serial}
                                </button>
                              );
                            })}
                            {available.length === 0 && <span className="text-[10px] text-rose-400">لا توجد وحدات بأرقام تسلسلية بالمخزن — سجّلها من شاشة «الدفعات والسيريال»</span>}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="space-y-3 pt-3 border-t border-neutral-800">
          <div className="flex items-center justify-between text-xs">
            <span className="text-neutral-400 font-bold">خصم كلي / فصال من الفاتورة:</span>
            <div className="flex items-center gap-1">
              <input
                type="number"
                min="0"
                max={Math.max(0, maxInvoiceDiscount - loyaltyDiscount)}
                value={discountAmount || ''}
                onChange={(e) => setDiscountAmount(Math.min(Math.max(0, Number(e.target.value) || 0), Math.max(0, maxInvoiceDiscount - loyaltyDiscount)))}
                placeholder="0"
                className="w-20 h-7 px-2 text-left rtl:text-right rounded bg-surface-1 border border-neutral-700 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
              />
              <span className="text-[10px] text-neutral-400">ج.م</span>
            </div>
          </div>
          {cart.length > 0 && (
            <div className="text-[10px] text-neutral-500 -mt-1">
              الحد الأقصى المسموح للخصم: {maxInvoiceDiscount.toLocaleString('en-US')} ج.م ({maxDiscountPercent}% كحد أقصى، ولا يقل عن التكلفة)
            </div>
          )}

          {loyaltyCfg.enabled && selectedCustomer && cart.length > 0 && (
            <div className="p-2.5 rounded-xl bg-sky-500/10 border border-sky-500/30 space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-sky-300">نقاط الولاء: {customerPoints.toLocaleString('en-US')} نقطة</span>
                <span className="text-[10px] text-neutral-400">≈ {pointsValue(customerPoints, loyaltyCfg.pointValueEgp).toLocaleString('en-US')} ج.م</span>
              </div>
              {maxPts > 0 ? (
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="0"
                    max={maxPts}
                    step="1"
                    value={redeemPoints || ''}
                    onChange={(e) => setRedeemPoints(Math.min(Math.max(0, Math.floor(Number(e.target.value) || 0)), maxPts))}
                    placeholder="نقاط للاستبدال"
                    className="flex-1 h-7 px-2 rounded bg-surface-1 border border-neutral-700 text-white text-xs font-mono focus:outline-none focus:border-sky-400"
                  />
                  <button
                    type="button"
                    onClick={() => setRedeemPoints(maxPts)}
                    className="px-2 h-7 rounded bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 text-[10px] font-bold whitespace-nowrap"
                  >
                    الحد الأقصى ({maxPts})
                  </button>
                </div>
              ) : (
                customerPoints > 0 && (
                  <div className="text-[10px] text-neutral-500">
                    الاستبدال يحتاج {loyaltyCfg.minRedeemPoints} نقطة على الأقل، وفي حدود سقف الخصم المتاح للفاتورة.
                  </div>
                )
              )}
              <div className="text-[10px] text-emerald-400">
                سيكسب العميل {earnedPoints(grandTotal, loyaltyCfg.egpPerPoint)} نقطة من هذه الفاتورة
              </div>
            </div>
          )}

          <div className="flex items-center justify-between p-2 rounded-xl bg-surface-1 border border-neutral-700/80 text-xs">
            <div className="flex items-center gap-1.5">
              <Percent className="w-3.5 h-3.5 text-amber-400" />
              <span className="text-neutral-300 font-bold">ضريبة القيمة المضافة ({vatRate}%):</span>
            </div>
            <span className={`px-3 py-1 rounded-lg text-xs font-black border ${applyVat
              ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
              : 'bg-neutral-800 text-neutral-400 border-neutral-700'}`}>
              {applyVat
                ? (pricesIncludeVat ? `مستخرجة من السعر (${vatRate}%) ✓` : `تضاف تلقائياً (${vatRate}%) ✓`)
                : 'المنشأة غير خاضعة للضريبة'}
            </span>
          </div>

          <div className="space-y-1 text-xs text-neutral-400 border-t border-neutral-800/60 pt-2">
            <div className="flex justify-between">
              <span>المجموع قبل الضريبة:</span>
              <span className="text-white font-mono">{subtotal.toFixed(2)} ج.م</span>
            </div>
            {discount > 0 && (
              <div className="flex justify-between text-rose-400">
                <span>الخصم / التخفيض:</span>
                <span className="font-mono">-{discount.toFixed(2)} ج.م</span>
              </div>
            )}
            {loyaltyDiscount > 0 && (
              <div className="flex justify-between text-sky-300">
                <span>خصم نقاط الولاء ({redeemUsed} نقطة):</span>
                <span className="font-mono">-{loyaltyDiscount.toFixed(2)} ج.م</span>
              </div>
            )}
            <div className="flex justify-between">
              <span>ضريبة القيمة المضافة:</span>
              <span className={`font-mono ${applyVat ? 'text-amber-400 font-bold' : 'text-neutral-500'}`}>
                {applyVat ? `${tax.toFixed(2)} ج.م (${vatRate}%)` : 'معفى / 0.00 ج.م'}
              </span>
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl bg-surface-1 border border-amber-500/30 px-3 py-2.5">
              <label htmlFor="malvia-sale-invoice-date" className="text-xs font-bold text-neutral-300">تاريخ إصدار الفاتورة</label>
              <input
                id="malvia-sale-invoice-date"
                type="date"
                value={saleInvoiceDate}
                max={todayInvoiceDate}
                onChange={(e) => setSaleInvoiceDate(e.target.value || todayInvoiceDate)}
                className="h-9 rounded-lg bg-surface-2 border border-neutral-700 px-3 text-sm font-bold text-amber-300 focus:outline-none focus:border-amber-400"
                aria-label="تاريخ إصدار فاتورة البيع"
              />
            </div>
            <div className="flex justify-between text-base font-black text-white pt-1.5 border-t border-neutral-800">
              <span>الإجمالي النهائي المستحق:</span>
              <span className="text-amber-400 font-mono text-lg">{grandTotal.toFixed(2)} ج.م</span>
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="text-xs text-neutral-400 font-bold block">طريقة الدفع والتوريد للخزنة:</span>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {[
                { id: 'كاش (نقدي)', label: 'كاش (نقدي)', icon: Banknote },
                { id: 'InstaPay - حساب بنكي', label: 'InstaPay - حساب بنكي', icon: Zap },
                { id: 'InstaPay - محفظة', label: 'InstaPay - محفظة', icon: Smartphone },
                { id: 'فودافون كاش ومحافظ إلكترونية', label: 'فودافون كاش ومحافظ', icon: Smartphone },
                { id: 'فيزا / بطاقة بنكية', label: 'فيزا / بنك', icon: CreditCard },
                { id: 'آجل (شكك / حساب ورشة)', label: 'شكك / آجل ورشة', icon: Clock },
              ].map((m) => {
                const Icon = m.icon;
                const isSelected = paymentMethod === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => { setPaymentMethod(m.id as any); setPaymentBankAccountId(''); }}
                    className={`p-2 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 transition-all ${
                      isSelected
                        ? 'bg-amber-500 text-neutral-950 border-amber-400 shadow-sm'
                        : 'bg-surface-1 text-neutral-300 border-neutral-700 hover:border-neutral-600'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {requiresDirectBankAccount(paymentMethod) && (
            <div className="p-2.5 rounded-xl bg-surface-1 border border-amber-500/40 space-y-1.5 text-xs">
              <label className="text-amber-300 font-bold block">الحساب البنكي المستلم لدفعة InstaPay *</label>
              <select value={paymentBankAccountId} onChange={e => setPaymentBankAccountId(e.target.value)} className="w-full h-9 px-3 rounded-lg bg-surface-2 border border-amber-500/40 text-white" required>
                <option value="">اختر الحساب البنكي</option>
                {bankAccounts.filter(account => account.active).map(account => <option key={account.id} value={account.id}>{account.bankName} — {account.name}</option>)}
              </select>
            </div>
          )}

          <div className="p-2.5 rounded-xl bg-surface-1 border border-neutral-700 space-y-2 text-xs">
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-neutral-300 font-bold">دفع مقسّم (جزء بطريقة وجزء بأخرى)</span>
              <input type="checkbox" checked={splitEnabled} onChange={(e) => setSplitEnabled(e.target.checked)} className="w-4 h-4 accent-amber-400" />
            </label>
            {splitEnabled && (
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={splitMethod}
                  onChange={(e) => { setSplitMethod(e.target.value); setSplitBankAccountId(''); }}
                  className="h-8 px-2 rounded-lg bg-surface-2 border border-neutral-600 text-white text-xs"
                >
                  <option value="كاش (نقدي)">كاش (نقدي)</option>
                  <option value="InstaPay - حساب بنكي">InstaPay إلى حساب بنكي</option>
                  <option value="InstaPay - محفظة">InstaPay إلى محفظة</option>
                  <option value="فودافون كاش ومحافظ إلكترونية">محفظة إلكترونية</option>
                  <option value="فيزا / بطاقة بنكية">فيزا / بنك</option>
                  <option value="آجل (شكك / حساب ورشة)">آجل (حساب ورشة)</option>
                </select>
                {requiresDirectBankAccount(splitMethod) && (
                  <select value={splitBankAccountId} onChange={e => setSplitBankAccountId(e.target.value)} className="col-span-2 h-8 px-2 rounded-lg bg-surface-2 border border-amber-500/40 text-white text-xs" required>
                    <option value="">اختر الحساب البنكي للدفعة الثانية</option>
                    {bankAccounts.filter(account => account.active).map(account => <option key={account.id} value={account.id}>{account.bankName} — {account.name}</option>)}
                  </select>
                )}
                <input
                  type="number"
                  min="0"
                  value={splitAmount}
                  onChange={(e) => setSplitAmount(e.target.value)}
                  placeholder="المبلغ بالطريقة الثانية"
                  className="h-8 px-2 rounded-lg bg-surface-2 border border-neutral-600 text-white text-xs font-mono"
                />
                <p className="col-span-2 text-[11px] text-neutral-400">
                  الطريقة الأولى المختارة أعلاه: <b className="text-amber-400 font-mono">{primaryValue.toFixed(2)}</b> ج.م
                  {' · '}الثانية: <b className="text-amber-400 font-mono">{splitValue.toFixed(2)}</b> ج.م
                </p>
              </div>
            )}
          </div>

          {paymentMethod === 'كاش (نقدي)' && (
            <div className="p-2.5 rounded-xl bg-surface-1 border border-neutral-700 space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-neutral-400">المبلغ المستلم من الزبون:</span>
                <input
                  type="number"
                  value={cashGiven}
                  onChange={(e) => setCashGiven(e.target.value)}
                  placeholder="المبلغ المدفوع كاش..."
                  className="w-24 h-7 px-2 rounded bg-surface-2 border border-neutral-600 text-white text-xs font-mono text-left rtl:text-right"
                />
              </div>
              {changeDue > 0 && (
                <div className="flex justify-between font-bold text-emerald-400">
                  <span>باقي الزبون (يرد من درج الكاش):</span>
                  <span className="font-mono">{changeDue.toFixed(2)} ج.م</span>
                </div>
              )}
            </div>
          )}

          {saleError && (
            <div role="alert" className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs font-bold">
              {saleError}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={handleSaveSalesDraft} disabled={cart.length === 0 || !onSaveSalesDraft} className="min-h-11 rounded-xl border border-sky-500/40 bg-sky-500/10 text-sky-200 text-xs font-bold disabled:opacity-40">
              حفظ مؤقت / تعليق
            </button>
            <button type="button" onClick={() => setShowDrafts(true)} className="min-h-11 rounded-xl border border-neutral-600 bg-neutral-800 text-neutral-200 text-xs font-bold">
              الفواتير المعلقة ({salesDrafts.length})
            </button>
          </div>
          <button
            onClick={() => handleCompleteSale()}
            disabled={cart.length === 0}
            className="w-full py-3.5 rounded-2xl bg-amber-500 hover:bg-amber-400 text-neutral-950 font-black text-sm shadow-lg shadow-amber-500/20 transition-all flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed active:scale-98"
          >
            <Check className="w-5 h-5 stroke-[2.5]" />
            <span>إصدار بون البيع وإيداع الكاش بالخزنة ({grandTotal.toFixed(2)} ج.م)</span>
          </button>
        </div>
      </div></div>
      {showDrafts && (
        <div className="fixed inset-0 z-[70] bg-black/80 flex items-center justify-center p-3" dir="rtl">
          <div className="w-full max-w-xl max-h-[85vh] overflow-hidden rounded-2xl border border-neutral-700 bg-surface-1 flex flex-col">
            <div className="p-4 border-b border-neutral-700 flex items-center justify-between">
              <div className="font-black text-white">الفواتير المعلقة</div>
              <button type="button" onClick={() => setShowDrafts(false)} className="p-2 rounded-lg bg-neutral-800"><X className="w-4 h-4"/></button>
            </div>
            <div className="p-3 overflow-y-auto space-y-2">
              {salesDrafts.length === 0 ? <p className="text-sm text-neutral-400 text-center py-8">لا توجد فواتير معلقة.</p> : salesDrafts.map(draft => (
                <div key={draft.id} className="rounded-xl border border-neutral-700 bg-surface-2 p-3 space-y-2">
                  <div className="flex justify-between gap-2">
                    <div><div className="font-bold text-sm text-white">{draft.customerName}</div><div className="text-[11px] text-neutral-400">{draft.items.length} صنف · آخر حفظ {new Date(draft.updatedAt).toLocaleString('en-US')}</div></div>
                    <div className="font-black text-amber-300 text-sm">{draft.items.reduce((sum,item)=>sum+(item.customPrice ?? item.part.salePrice)*item.quantity,0).toLocaleString('en-US')} ج.م</div>
                  </div>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => onResumeSalesDraft?.(draft)} className="flex-1 min-h-10 rounded-lg bg-sky-600 text-white text-xs font-bold">استكمال الفاتورة</button>
                    <button type="button" onClick={() => onDeleteSalesDraft?.(draft.id)} className="min-h-10 px-3 rounded-lg bg-rose-500/10 text-rose-300 text-xs font-bold">حذف المسودة</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
      {mobileCartOpen && <button type="button" aria-label="إغلاق الفاتورة" onClick={() => setMobileCartOpen(false)} className="lg:hidden fixed inset-0 z-50 bg-black/60" />}<div className="lg:hidden fixed bottom-[4.5rem] inset-x-0 z-40 p-2.5 bg-surface-1/95 backdrop-blur border-t border-neutral-700 shadow-2xl"><button type="button" onClick={() => setMobileCartOpen(true)} className="w-full min-h-14 rounded-2xl bg-amber-500 text-neutral-950 px-4 flex items-center justify-between shadow-xl"><span className="flex items-center gap-2 font-black"><Receipt className="w-5 h-5" /> الفاتورة · {cart.reduce((sum, item) => sum + item.quantity, 0)} قطعة</span><span className="font-black">{grandTotal.toLocaleString('en-US')} ج.م · عرض وإتمام</span></button></div>
      {showLossWarning && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4" dir="rtl">
          <div role="alertdialog" aria-modal="true" className="w-full max-w-md rounded-2xl bg-surface-1 border border-rose-500/50 p-5 space-y-4">
            <div className="flex items-center gap-2 text-rose-400 font-black"><ShieldCheck className="w-5 h-5" /> تحذير: البيع بأقل من التكلفة</div>
            <p className="text-sm text-neutral-200">يوجد صنف أو أكثر بسعر بيع أقل من تكلفة الشراء، أو أن صافي الفاتورة أقل من إجمالي التكلفة. هل تؤكد إتمام البيع بهذه الخسارة؟</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => { setShowLossWarning(false); handleCompleteSale(true); }} className="flex-1 h-10 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black">تأكيد البيع رغم الخسارة</button>
              <button type="button" onClick={() => setShowLossWarning(false)} className="px-4 h-10 rounded-xl bg-neutral-800 text-neutral-200 text-xs font-bold">رفض ومراجعة السعر</button>
            </div>
          </div>
        </div>
      )}
      {showUnlockModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={closeUnlockModal}>
          <div
            className="w-full max-w-sm rounded-2xl bg-surface-1 border border-amber-500/40 p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
            dir="rtl"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-amber-400 font-black text-sm">
                <ShieldCheck className="w-5 h-5" />
                <span>تعديل السعر — باسورد المالك</span>
              </div>
              <button type="button" onClick={closeUnlockModal} className="text-neutral-500 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[11px] text-neutral-400">
              أدخل باسورد المالك لفتح تعديل السعر لهذه الفاتورة. بعد إتمام الفاتورة يُقفل التعديل تلقائياً.
            </p>
            <input
              type="password"
              autoFocus
              value={ownerPass}
              onChange={(e) => { setOwnerPass(e.target.value); setUnlockError(''); }}
              onKeyDown={(e) => { if (e.key === 'Enter' && ownerPass.trim() && !unlockBusy) handleUnlockPrices(); }}
              placeholder="باسورد المالك"
              className="w-full h-10 px-3 rounded-xl bg-surface-2 border border-neutral-700 text-sm text-white focus:outline-none focus:border-amber-400"
            />
            {unlockError && <div className="text-[11px] font-bold text-rose-400">{unlockError}</div>}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleUnlockPrices}
                disabled={!ownerPass.trim() || unlockBusy}
                className="flex-1 h-9 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed text-black text-xs font-black"
              >
                {unlockBusy ? 'جارٍ التحقق...' : 'فتح التعديل'}
              </button>
              <button
                type="button"
                onClick={closeUnlockModal}
                className="px-4 h-9 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-300 text-xs font-bold"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
