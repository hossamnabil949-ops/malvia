import React, { useState, useMemo, useEffect } from 'react';
import { 
  FileText, 
  Plus, 
  Search, 
  Truck, 
  Calendar, 
  DollarSign, 
  CreditCard, 
  Banknote, 
  Clock, 
  CheckCircle2, 
  AlertCircle, 
  Trash2, 
  X, 
  Printer, 
  FileSpreadsheet, 
  Eye, 
  Sparkles,
  Boxes,
  ArrowRight,
  RotateCcw,
  Edit3,
  Undo2,
  ArrowUpRight,
  ArrowDownLeft,
  Check
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { 
  PurchaseInvoice, 
  PurchaseInvoiceItem, 
  PurchaseReturn,
  PurchaseReturnItem,
  PurchaseRequisition,
  Supplier, 
  AutoPart, 
  PaymentMethod, 
  PartCategory 
} from '../types/autoParts';
import { parseSerialList, validateSerialIntake, TRACKING_LABEL, TrackingMode, SerialUnit } from '../utils/trackingLogic';
import { PART_CATEGORIES } from '../data/autoPartsData';
import { DateRangeFilter } from './DateRangeFilter';
import { BarcodeScanButton, useBarcodeWedge } from './BarcodeScanner';
import { beep, findPartByBarcode } from '../utils/barcodeLookup';
import { nextPurchaseInvoiceNumber } from '../utils/invoiceNumber';
import type { BankAccount } from '../utils/bankLedger';
import { requiresSpecificBankAccount } from '../utils/paymentMethods';
import { DateRange, EMPTY_DATE_RANGE, inDateRange } from '../utils/dateRange';

interface PurchasesViewProps {
  purchaseInvoices: PurchaseInvoice[];
  purchaseReturns: PurchaseReturn[];
  purchaseRequisitions: PurchaseRequisition[];
  onUpdatePurchaseRequisition: (requisition: PurchaseRequisition) => void;
  suppliers: Supplier[];
  parts: AutoPart[];
  treasuryBalance: number;
  onAddPurchaseInvoice: (invoice: PurchaseInvoice) => void;
  onReceivePurchaseInvoice?: (invoiceId: string) => boolean;
  onCancelPendingPurchaseInvoice?: (invoiceId: string) => boolean;
  serialUnits?: SerialUnit[]; // لمنع تكرار الأرقام التسلسلية عند التوريد
  warehouses?: import('../types/autoParts').Warehouse[]; // لو فيه مخازن/فروع يظهر اختيار «استلام في مخزن»
  onEditPurchaseInvoice?: (invoice: PurchaseInvoice) => void;
  onPurchaseReturn: (returnData: PurchaseReturn) => void;
  onDeletePurchaseReturn?: (returnId: string) => void;
  onAddNewPart?: (part: AutoPart) => void;
  onAddSupplier?: (supplier: Supplier) => void;
  carBrands?: string[];
  defaultTaxEnabled?: boolean;
  defaultTaxRate?: number;
  canReceiveOnly?: boolean;
  bankAccounts?: BankAccount[];
}

export const PurchasesView: React.FC<PurchasesViewProps> = ({
  purchaseInvoices = [],
  purchaseReturns = [],
  purchaseRequisitions = [],
  onUpdatePurchaseRequisition = () => {},
  suppliers = [],
  parts = [],
  treasuryBalance,
  onAddPurchaseInvoice,
  onReceivePurchaseInvoice,
  onCancelPendingPurchaseInvoice,
  warehouses = [],
  serialUnits = [],
  onEditPurchaseInvoice,
  onPurchaseReturn,
  onDeletePurchaseReturn,
  onAddNewPart,
  onAddSupplier,
  carBrands = [],
  defaultTaxEnabled = false,
  defaultTaxRate = 14,
  canReceiveOnly = false,
  bankAccounts = [],
}) => {
  const [currentTab, setCurrentTab] = useState<'invoices' | 'returns' | 'requisitions'>('invoices');
  useEffect(() => { if (canReceiveOnly) setCurrentTab('invoices'); }, [canReceiveOnly]);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [dateRange, setDateRange] = useState<DateRange>(EMPTY_DATE_RANGE);
  const [selectedInvoiceForModal, setSelectedInvoiceForModal] = useState<PurchaseInvoice | null>(null);
  // النسخة الحالية من الفاتورة (تتحدث تلقائياً بعد أي مرتجع)
  const modalInvoice = selectedInvoiceForModal
    ? (purchaseInvoices.find(i => i.id === selectedInvoiceForModal.id) ?? selectedInvoiceForModal)
    : null;
  const [showCreateModal, setShowCreateModal] = useState(false);

  // Return modal state
  const [returnPurchaseInvoice, setReturnPurchaseInvoice] = useState<PurchaseInvoice | null>(null);
  const [returnItems, setReturnItems] = useState<{ [key: string]: number }>({});
  const [returnReason, setReturnReason] = useState('بضاعة معيبة / غير مطابقة للمواصفات');
  type ReturnSettlementDraft = { supplierDebt: number; cash: number; bank: number; storeCredit: number };
  const [returnSettlementDraft, setReturnSettlementDraft] = useState<ReturnSettlementDraft | null>(null);
  const [returnBankAccountId, setReturnBankAccountId] = useState('');
  const [returnNotes, setReturnNotes] = useState('');

  // New Invoice Form State
  const [selectedSupplierId, setSelectedSupplierId] = useState<string>(suppliers[0]?.id || '');
  const [supplierInvoiceNumber, setSupplierInvoiceNumber] = useState('');
  const [receiveWarehouseId, setReceiveWarehouseId] = useState<string>('main');
  const [serialTexts, setSerialTexts] = useState<Record<number, string>>({});
  const partFor = (it: { partNumber: string; partName: string }) =>
    parts.find((p) => (it.partNumber.trim() && p.partNumber === it.partNumber.trim()) || p.name.trim() === it.partName.trim());
  const modeOf = (it: { partNumber: string; partName: string; tracking?: TrackingMode }): TrackingMode =>
    partFor(it)?.tracking ?? it.tracking ?? 'none';
  const activeWarehouses = warehouses.filter((w) => w.active);
  const [invoiceDate, setInvoiceDate] = useState(new Date().toISOString().split('T')[0]);
  const [paymentStatus, setPaymentStatus] = useState<'مدفوعة نقداً' | 'آجل' | 'مسددة جزئياً'>('مدفوعة نقداً');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | string>('كاش (نقدي)');
  const [bankAccountId, setBankAccountId] = useState('');
  const [amountPaid, setAmountPaid] = useState<number>(0);
  const [discount, setDiscount] = useState<number>(0);
  const [applyTax, setApplyTax] = useState<boolean>(defaultTaxEnabled);
  const [taxPercent, setTaxPercent] = useState<number>(defaultTaxRate);
  useEffect(() => { setApplyTax(defaultTaxEnabled); setTaxPercent(defaultTaxRate); }, [defaultTaxEnabled, defaultTaxRate]);
  const [notes, setNotes] = useState<string>('');
  const [receivedBy, setReceivedBy] = useState<string>('أمين المخزن');

  // إضافة مورد/تاجر جديد من داخل الفاتورة
  const [showQuickSupplier, setShowQuickSupplier] = useState(false);
  const [quickSupName, setQuickSupName] = useState('');
  const [quickSupPhone, setQuickSupPhone] = useState('');
  const [quickSupContact, setQuickSupContact] = useState('');

  const handleQuickAddSupplier = () => {
    const name = quickSupName.trim();
    if (!name || !onAddSupplier) return;
    const created: Supplier = {
      id: `sup-${Date.now()}`,
      code: `SUP-${String(suppliers.length + 1).padStart(3, '0')}`,
      name,
      category: 'قطع غيار ياباني وكوري',
      contactPerson: quickSupContact.trim(),
      phone: quickSupPhone.trim(),
      address: 'القاهرة',
      balance: 0,
      deferredDebt: 0,
      storeCredit: 0,
      totalSupplied: 0,
      totalPaid: 0,
      totalReturned: 0,
      lastPaymentDate: new Date().toISOString().split('T')[0],
      notes: '',
    };
    onAddSupplier(created);
    setSelectedSupplierId(created.id);
    setQuickSupName('');
    setQuickSupPhone('');
    setQuickSupContact('');
    setShowQuickSupplier(false);
  };

  const [invoiceItems, setInvoiceItems] = useState<PurchaseInvoiceItem[]>([
    {
      partNumber: '',
      partName: '',
      category: 'فرامل ومكابح',
      quantity: 10,
      costPrice: 250,
      salePrice: 380,
      total: 2500
    }
  ]);

  // بحث سريع عن الصنف بالاسم أو الكود أو ماركة/موديل السيارة المتوافقة.
  const [partSearchQueries, setPartSearchQueries] = useState<Record<number, string>>({});
  const [activePartSearchIndex, setActivePartSearchIndex] = useState<number | null>(null);

  const selectedSupplier = useMemo(() => {
    return suppliers.find(s => s.id === selectedSupplierId) || suppliers[0];
  }, [suppliers, selectedSupplierId]);

  const subtotal = useMemo(() => {
    return invoiceItems.reduce((acc, it) => acc + (it.quantity * it.costPrice), 0);
  }, [invoiceItems]);

  const taxAmount = useMemo(() => {
    if (!applyTax) return 0;
    return Math.round(Math.max(0, subtotal - discount) * (Math.min(100, Math.max(0, taxPercent)) / 100) * 100) / 100;
  }, [subtotal, discount, taxPercent, applyTax]);

  const grandTotal = useMemo(() => {
    return Math.max(0, subtotal - discount + taxAmount);
  }, [subtotal, discount, taxAmount]);

  const handlePaymentStatusChange = (status: 'مدفوعة نقداً' | 'آجل' | 'مسددة جزئياً') => {
    setPaymentStatus(status);
    if (status === 'مدفوعة نقداً') {
      setAmountPaid(grandTotal);
    } else if (status === 'آجل') {
      setAmountPaid(0);
    } else {
      setAmountPaid(Math.round(grandTotal / 2));
    }
  };

  const handleItemChange = (index: number, field: keyof PurchaseInvoiceItem, value: any) => {
    setInvoiceItems(prev => {
      const updated = [...prev];
      const item = { ...updated[index], [field]: value };
      if (field === 'quantity' || field === 'costPrice') {
        const qty = field === 'quantity' ? Number(value) : item.quantity;
        const cost = field === 'costPrice' ? Number(value) : item.costPrice;
        item.total = Math.round(qty * cost);
      }
      updated[index] = item;
      return updated;
    });
  };

  const handleSelectExistingPart = (index: number, partNumber: string) => {
    const existing = parts.find(p => p.partNumber === partNumber || p.id === partNumber);
    if (!existing) return;

    setInvoiceItems(prev => {
      const updated = [...prev];
      updated[index] = {
        ...updated[index],
        partId: existing.id,
        partNumber: existing.partNumber,
        partName: existing.name,
        category: existing.category,
        brand: existing.brand,
        compatibleModels: existing.compatibleModels || '',
        costPrice: existing.costPrice,
        salePrice: existing.salePrice,
        total: Math.round(updated[index].quantity * existing.costPrice)
      };
      return updated;
    });
    setPartSearchQueries(prev => ({ ...prev, [index]: '' }));
    setActivePartSearchIndex(null);
  };

  // مسح الباركود داخل فاتورة الشراء: القطعة موجودة بالفاتورة → +1، وإلا تُملأ أول سطر فاضي أو سطر جديد
  const [scanStatus, setScanStatus] = useState('');
  const handleBarcodeScan = (code: string) => {
    const part = findPartByBarcode(parts, code);
    if (!part) { beep(false); setScanStatus(`❌ الكود ${code} غير مسجّل — سجّله على القطعة من المخزون أولاً`); return; }
    beep(true);
    setScanStatus(`✅ ${part.name}`);
    setInvoiceItems((prev) => {
      const idx = prev.findIndex((it) => it.partId === part.id || (it.partNumber && it.partNumber === part.partNumber));
      if (idx >= 0) {
        return prev.map((it, i) => i === idx ? { ...it, quantity: Number(it.quantity) + 1, total: Math.round((Number(it.quantity) + 1) * it.costPrice) } : it);
      }
      const row: PurchaseInvoiceItem = {
        partId: part.id, partNumber: part.partNumber, partName: part.name, category: part.category, brand: part.brand,
        quantity: 1, costPrice: part.costPrice, salePrice: part.salePrice, total: Math.round(part.costPrice),
      } as PurchaseInvoiceItem;
      const emptyIdx = prev.findIndex((it) => !it.partName.trim());
      if (emptyIdx >= 0) return prev.map((it, i) => (i === emptyIdx ? { ...it, ...row } : it));
      return [...prev, row];
    });
  };
  useBarcodeWedge(handleBarcodeScan, showCreateModal);

  const handleAddItemRow = () => {
    setInvoiceItems(prev => [
      ...prev,
      {
        partNumber: '',
        partName: '',
        category: 'فرامل ومكابح',
        quantity: 5,
        costPrice: 200,
        salePrice: 320,
        total: 1000
      }
    ]);
  };

  const handleRemoveItemRow = (index: number) => {
    setSerialTexts((prev) => {
      const next: Record<number, string> = {};
      Object.entries(prev).forEach(([k, v]) => { const i = Number(k); if (i < index) next[i] = v; else if (i > index) next[i - 1] = v; });
      return next;
    });
    if (invoiceItems.length === 1) return;
    setInvoiceItems(prev => prev.filter((_, i) => i !== index));
  };

  const handleSubmitInvoice = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSupplier || invoiceItems.length === 0) return;

    const stamp = Date.now().toString().slice(-6);
    const validRows = invoiceItems.map((it, i) => ({ it, i })).filter(({ it }) => it.partName.trim() && Number(it.quantity) > 0);
    for (const { it, i } of validRows) {
      if (modeOf(it) !== 'serial') continue;
      const v = validateSerialIntake(parseSerialList(serialTexts[i] || ''), Number(it.quantity), partFor(it)?.id, serialUnits);
      if (v.error) {
        const why = v.error === 'COUNT_MISMATCH' ? `عدد الأرقام التسلسلية (${v.detail}) لا يساوي الكمية`
          : v.error === 'DUPLICATE_IN_LIST' ? `الرقم ${v.detail} مكرر في القائمة`
          : `الرقم ${v.detail} مسجّل بالفعل لهذا الصنف`;
        window.alert(`«${it.partName}»: ${why}.`);
        return;
      }
    }
    const validItems = validRows
      .map(({ it, i }, idx) => {
        const name = it.partName.trim();
        let partNumber = it.partNumber.trim();
        if (!partNumber) {
          // نفس الاسم موجود بالمخزن؟ استخدم رقمه، وإلا ولّد رقماً للصنف الجديد
          const sameName = parts.find(p => p.name.trim() === name);
          partNumber = sameName ? sameName.partNumber : `NEW-${stamp}-${idx + 1}`;
        }
        const mode = modeOf(it);
        const isNewPart = !partFor(it);
        return {
          ...it,
          partName: name,
          partNumber,
          quantity: Number(it.quantity),
          costPrice: Number(it.costPrice),
          salePrice: Number(it.salePrice),
          tracking: isNewPart && mode !== 'none' ? mode : undefined,
          batchNo: mode === 'batch' ? it.batchNo?.trim() || undefined : undefined,
          expiryDate: mode === 'batch' ? it.expiryDate || undefined : undefined,
          serials: mode === 'serial' ? parseSerialList(serialTexts[i] || '') : undefined,
        };
      });
    if (validItems.length === 0) return;

    const finalAmountPaid = canReceiveOnly ? 0 : paymentStatus === 'مدفوعة نقداً' ? grandTotal : (paymentStatus === 'آجل' ? 0 : amountPaid);

    const newInvoice: PurchaseInvoice = {
      id: `pur-${Date.now()}`,
      invoiceNumber: nextPurchaseInvoiceNumber(purchaseInvoices),
      warehouseId: receiveWarehouseId !== 'main' && activeWarehouses.some((w) => w.id === receiveWarehouseId) ? receiveWarehouseId : undefined,
      supplierInvoiceNumber: supplierInvoiceNumber.trim() || undefined,
      date: invoiceDate,
      time: new Date().toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' }),
      supplierId: selectedSupplier.id,
      supplierName: selectedSupplier.name,
      items: validItems,
      subtotal,
      tax: taxAmount,
      discount,
      grandTotal,
      originalGrandTotal: grandTotal,
      paymentStatus: canReceiveOnly ? 'آجل' : paymentStatus,
      amountPaid: finalAmountPaid,
      remainingBalance: Math.max(0, grandTotal - finalAmountPaid),
      paymentMethod: canReceiveOnly ? 'آجل / حساب ورشة' : paymentMethod,
      bankAccountId: !canReceiveOnly && finalAmountPaid > 0 && requiresSpecificBankAccount(paymentMethod) ? bankAccountId : undefined,
      notes: notes.trim() || undefined,
      receivedBy,
    };

    onAddPurchaseInvoice(newInvoice);
    setShowCreateModal(false);

    setSupplierInvoiceNumber('');
    setReceiveWarehouseId('main');
    setSerialTexts({});
    setApplyTax(false);
    setDiscount(0);
    setInvoiceItems([
      {
        partNumber: '',
        partName: '',
        category: 'فرامل ومكابح',
        quantity: 10,
        costPrice: 250,
        salePrice: 380,
        total: 2500
      }
    ]);
    setNotes('');
  };

  const handleOpenReturnModal = (inv: PurchaseInvoice) => {
    setReturnPurchaseInvoice(inv);
    const initialQtys: { [key: string]: number } = {};
    inv.items.forEach((_, idx) => {
      initialQtys[String(idx)] = 0;
    });
    setReturnItems(initialQtys);
    setReturnSettlementDraft(null);
    setReturnBankAccountId(bankAccounts.find(account => account.active)?.id || '');
    setReturnNotes('');
  };

  const returnCalculation = useMemo(() => {
    if (!returnPurchaseInvoice) {
      return { totalReturnAmount: 0, unpaidBefore: 0, debtReduction: 0, unpaidAfter: 0, excessCash: 0, newGrandTotal: 0 };
    }

    const totalReturnAmount = returnPurchaseInvoice.items.reduce((acc, it, idx) => {
      const qty = returnItems[String(idx)] || 0;
      return acc + (qty * it.costPrice);
    }, 0);

    const unpaidBefore = Math.max(0, returnPurchaseInvoice.grandTotal - returnPurchaseInvoice.amountPaid);
    const debtReduction = Math.min(unpaidBefore, totalReturnAmount);
    const unpaidAfter = unpaidBefore - debtReduction;
    const excessCash = totalReturnAmount > unpaidBefore ? totalReturnAmount - unpaidBefore : 0;
    const newGrandTotal = Math.max(0, returnPurchaseInvoice.grandTotal - totalReturnAmount);

    return { totalReturnAmount, unpaidBefore, debtReduction, unpaidAfter, excessCash, newGrandTotal };
  }, [returnPurchaseInvoice, returnItems]);

  const returnSupplier = returnPurchaseInvoice
    ? suppliers.find(s => s.id === returnPurchaseInvoice.supplierId)
    : undefined;
  const maxReturnDebtOffset = Math.min(returnCalculation.totalReturnAmount, returnCalculation.unpaidBefore, Math.max(0, returnSupplier?.deferredDebt ?? returnSupplier?.balance ?? returnCalculation.unpaidBefore));
  const returnSettlement = returnSettlementDraft ?? {
    supplierDebt: maxReturnDebtOffset,
    cash: 0,
    bank: 0,
    storeCredit: Math.max(0, returnCalculation.totalReturnAmount - maxReturnDebtOffset),
  };
  const returnSettlementTotal = returnSettlement.supplierDebt + returnSettlement.cash + returnSettlement.bank + returnSettlement.storeCredit;
  const activeReturnBankAccounts = bankAccounts.filter(account => account.active);
  const returnSettlementValid =
    [returnSettlement.supplierDebt, returnSettlement.cash, returnSettlement.bank, returnSettlement.storeCredit].every(value => Number.isFinite(value) && value >= 0) &&
    Math.abs(returnSettlementTotal - returnCalculation.totalReturnAmount) < 0.01 &&
    returnSettlement.supplierDebt <= maxReturnDebtOffset + 0.01 &&
    (returnSettlement.bank <= 0 || Boolean(activeReturnBankAccounts.find(account => account.id === returnBankAccountId)));

  const updateReturnSettlement = (field: keyof ReturnSettlementDraft, rawValue: number) => {
    const value = Number.isFinite(rawValue) ? Math.max(0, rawValue) : 0;
    setReturnSettlementDraft({ ...returnSettlement, [field]: value });
  };

  const handleConfirmPurchaseReturn = (e: React.FormEvent) => {
    e.preventDefault();
    if (!returnPurchaseInvoice || returnCalculation.totalReturnAmount <= 0) return;
    if (!returnSettlementValid) {
      window.alert('راجع توزيع قيمة المرتجع: يجب أن يساوي مجموع طرق التسوية إجمالي المرتجع، واختر حساباً بنكياً نشطاً عند الاسترداد البنكي.');
      return;
    }

    const returnedItemsList: PurchaseReturnItem[] = returnPurchaseInvoice.items
      .map((it, idx) => ({ it, qty: returnItems[String(idx)] || 0 }))
      .filter(({ qty }) => qty > 0)
      .map(({ it, qty }) => ({
        partNumber: it.partNumber,
        partName: it.partName,
        quantity: qty,
        unitCost: it.costPrice,
        total: qty * it.costPrice,
        reason: returnReason,
      }));

    if (returnedItemsList.length === 0) return;

    const returnRecord: PurchaseReturn = {
      id: `pret-${Date.now()}`,
      returnNumber: `RET-PUR-${Math.floor(1000 + Math.random() * 9000)}`,
      purchaseInvoiceId: returnPurchaseInvoice.id,
      purchaseInvoiceNumber: returnPurchaseInvoice.invoiceNumber,
      supplierId: returnPurchaseInvoice.supplierId,
      supplierName: returnPurchaseInvoice.supplierName,
      date: new Date().toISOString().split('T')[0],
      time: new Date().toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' }),
      items: returnedItemsList,
      totalReturnAmount: returnCalculation.totalReturnAmount,
      unpaidDebtBeforeReturn: returnCalculation.unpaidBefore,
      unpaidDebtAfterReturn: returnCalculation.unpaidAfter,
      rescheduledDebtReduction: returnSettlement.supplierDebt,
      deductedFromDeferredDebt: returnSettlement.supplierDebt,
      cashRefundToTreasury: returnSettlement.cash,
      bankRefundToAccount: returnSettlement.bank,
      bankAccountId: returnSettlement.bank > 0 ? returnBankAccountId : undefined,
      creditedToStoreBalance: returnSettlement.storeCredit,
      notes: `${returnReason} ${returnNotes ? ` - ${returnNotes}` : ''}`,
      recordedBy: 'مسؤول المشتريات',
    };

    onPurchaseReturn(returnRecord);
    setReturnPurchaseInvoice(null);
  };

  const filteredInvoices = useMemo(() => {
    return purchaseInvoices.filter(inv => {
      const q = searchQuery.trim().toLocaleLowerCase();
      const matchesSearch = !q ||
        inv.invoiceNumber.toLocaleLowerCase().includes(q) ||
        inv.supplierName.toLocaleLowerCase().includes(q) ||
        (inv.supplierInvoiceNumber && inv.supplierInvoiceNumber.toLocaleLowerCase().includes(q)) ||
        inv.items.some(item => {
          const linkedPart = item.partId ? parts.find(part => part.id === item.partId) : undefined;
          return [item.partName, item.partNumber, item.brand, item.compatibleModels,
            linkedPart?.compatibleModels, linkedPart?.brand, linkedPart?.partNumber, linkedPart?.name]
            .some(value => String(value ?? '').toLocaleLowerCase().includes(q));
        });
      
      const matchesStatus = filterStatus === 'all' || inv.paymentStatus === filterStatus;
      return matchesSearch && matchesStatus && inDateRange(inv.date, dateRange);
    });
  }, [purchaseInvoices, parts, searchQuery, filterStatus, dateRange]);

  const filteredReturns = useMemo(() => {
    return purchaseReturns.filter(ret => {
      if (!inDateRange(ret.date, dateRange)) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        return (
          ret.returnNumber.toLowerCase().includes(q) ||
          ret.purchaseInvoiceNumber.toLowerCase().includes(q) ||
          ret.supplierName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [purchaseReturns, searchQuery, dateRange]);

  const filteredRequisitions = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase();
    if (!q) return purchaseRequisitions;
    return purchaseRequisitions.filter(req =>
      [req.requisitionNumber, req.supplierName, req.createdBy, req.status,
       ...(req.items || []).flatMap(item => [item.partName, item.partNumber, item.brand])]
        .some(value => String(value ?? '').toLocaleLowerCase().includes(q))
    );
  }, [purchaseRequisitions, searchQuery]);

  const totalPurchasesAmount = useMemo(() => {
    return purchaseInvoices.reduce((acc, i) => acc + i.grandTotal, 0);
  }, [purchaseInvoices]);

  const totalCashPaidFromTreasury = useMemo(() => {
    return purchaseInvoices.reduce((acc, i) => acc + i.amountPaid, 0);
  }, [purchaseInvoices]);

  const totalCreditRemaining = useMemo(() => {
    return purchaseInvoices.reduce((acc, i) => acc + Math.max(0, i.grandTotal - i.amountPaid), 0);
  }, [purchaseInvoices]);

  const totalPurchaseReturnsAmount = useMemo(() => {
    return purchaseReturns.reduce((acc, r) => acc + r.totalReturnAmount, 0);
  }, [purchaseReturns]);

  const handleExportPurchasesExcel = () => {
    const data = purchaseInvoices.map((inv, idx) => ({
      'م': idx + 1,
      'رقم فاتورة المشتريات': inv.invoiceNumber,
      'رقم فاتورة المورد': inv.supplierInvoiceNumber || '-',
      'تاريخ الفاتورة': inv.date,
      'اسم المورد / التاجر': inv.supplierName,
      'عدد الأصناف': inv.items.length,
      'المجموع الفرعي (ج.م)': inv.subtotal,
      'ضريبة القيمة المضافة': inv.tax,
      'الخصم': inv.discount,
      'إجمالي الفاتورة الحالي': inv.grandTotal,
      'القيمة الأصلية قبل المرتجع': inv.originalGrandTotal || inv.grandTotal,
      'إجمالي المرتجع للتاجر (بالسالب)': -(inv.returnedAmount || 0),
      'حالة السداد': inv.paymentStatus,
      'المسدد نقداً من الخزينة': inv.amountPaid,
      'المتبقي آجل (المجدول للتاجر)': Math.max(0, inv.grandTotal - inv.amountPaid),
      'طريقة الدفع': inv.paymentMethod,
      'المستلم': inv.receivedBy
    }));

    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'فواتير المشتريات والتوريد');
    XLSX.writeFile(wb, `MALVIA_Purchases_Invoices_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  return (
    <div className="space-y-3 sm:space-y-6 max-w-7xl mx-auto pb-12 min-w-0">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4 bg-gradient-to-r from-surface-2 via-surface-2 to-surface-2 p-3 sm:p-5 rounded-2xl sm:rounded-3xl border border-neutral-800 shadow-xl">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shadow-inner">
            <FileText className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base sm:text-xl font-black text-white leading-6">فواتير المشتريات والتوريد والمرتجعات</h1>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                تعديل أسعار الشراء وجدولة الدفعات
              </span>
            </div>
            <p className="text-xs text-neutral-400 mt-0.5">
              تسجيل بضائع التجار، تعديل أسعار الشراء، إجراء مرتجع مشتريات مع إعادة جدولة المتبقي وحذف المرتجعات
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 min-w-0">
          <div className="p-1 rounded-2xl bg-surface-1 border border-neutral-700 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-1 w-full sm:w-auto max-w-full">
            <button
              onClick={() => setCurrentTab('invoices')}
              className={`w-full sm:w-auto text-center px-3 py-2.5 rounded-xl text-xs font-bold leading-tight whitespace-nowrap transition-all ${
                currentTab === 'invoices'
                  ? 'bg-amber-500 text-neutral-950 font-black shadow-sm'
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              فواتير المشتريات ({purchaseInvoices.length})
            </button>
            {!canReceiveOnly && <button
              onClick={() => setCurrentTab('returns')}
              className={`w-full sm:w-auto justify-center px-3 py-2.5 rounded-xl text-xs font-bold leading-tight whitespace-nowrap transition-all flex items-center gap-1.5 ${
                currentTab === 'returns'
                  ? 'bg-rose-500 text-[#ffffff] font-black shadow-sm'
                  : 'text-rose-400 hover:text-rose-300'
              }`}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>مرتجعات الموردين ({purchaseReturns.length})</span>
            </button>}
            {!canReceiveOnly && <button
              onClick={() => setCurrentTab('requisitions')}
              className={`w-full sm:w-auto text-center px-3 py-2.5 rounded-xl text-xs font-bold leading-tight whitespace-nowrap transition-all ${currentTab === 'requisitions' ? 'bg-emerald-500 text-neutral-950' : 'text-emerald-400 hover:text-emerald-300'}`}
            >
              <span>طلبات التوريد ({purchaseRequisitions.length})</span>
            </button>}
          </div>

          <button
            onClick={handleExportPurchasesExcel}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-700 hover:border-emerald-500 text-neutral-200 hover:text-emerald-400 text-xs font-bold transition-all"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
            <span className="hidden sm:inline">Excel</span>
          </button>

          <button
            onClick={() => {
              setShowCreateModal(true);
              setAmountPaid(grandTotal);
            }}
            className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-neutral-950 text-xs font-black shadow-lg shadow-amber-500/20 transition-all active:scale-95"
          >
            <Plus className="w-4 h-4" />
            <span>فاتورة مشتريات جديدة</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-surface-2 border border-neutral-800 hover:border-amber-500/40 p-4 rounded-2xl shadow-sm transition-all group">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-neutral-400">إجمالي المشتريات الصافية</span>
            <div className="p-2 rounded-xl bg-amber-500/10 text-amber-400 group-hover:scale-110 transition-transform">
              <FileText className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-1.5">
            <span className="text-2xl font-black text-amber-400 font-mono">
              {totalPurchasesAmount.toLocaleString('en-US')}
            </span>
            <span className="text-xs font-bold text-neutral-400">ج.م</span>
          </div>
          <p className="text-[11px] text-neutral-400 mt-1">إجمالي التوريدات بعد خصم المرتجعات</p>
        </div>

        <div className="bg-surface-2 border border-neutral-800 hover:border-emerald-500/40 p-4 rounded-2xl shadow-sm transition-all group">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-neutral-400">مسدد نقداً من الخزينة</span>
            <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400 group-hover:scale-110 transition-transform">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-1.5">
            <span className="text-2xl font-black text-emerald-400 font-mono">
              {totalCashPaidFromTreasury.toLocaleString('en-US')}
            </span>
            <span className="text-xs font-bold text-neutral-400">ج.م</span>
          </div>
          <p className="text-[11px] text-neutral-400 mt-1">مبالغ خرجت من الخزينة للموردين</p>
        </div>

        <div className="bg-surface-2 border border-neutral-800 hover:border-amber-500/40 p-4 rounded-2xl shadow-sm transition-all group">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-neutral-400">دفعات آجلة متبقية (المجدولة)</span>
            <div className="p-2 rounded-xl bg-amber-500/10 text-amber-400 group-hover:scale-110 transition-transform">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-1.5">
            <span className="text-2xl font-black text-amber-400 font-mono">
              {totalCreditRemaining.toLocaleString('en-US')}
            </span>
            <span className="text-xs font-bold text-neutral-400">ج.م</span>
          </div>
          <p className="text-[11px] text-neutral-400 mt-1">مبالغ مستحقة قيد السداد للموردين</p>
        </div>

        <div className="bg-surface-2 border border-neutral-800 hover:border-rose-500/40 p-4 rounded-2xl shadow-sm transition-all group">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-neutral-400">إجمالي مرتجعات المشتريات</span>
            <div className="p-2 rounded-xl bg-rose-500/10 text-rose-400 group-hover:scale-110 transition-transform">
              <RotateCcw className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-1.5">
            <span className="text-2xl font-black text-rose-400 font-mono">
              {totalPurchaseReturnsAmount.toLocaleString('en-US')}
            </span>
            <span className="text-xs font-bold text-neutral-400">ج.م</span>
          </div>
          <p className="text-[11px] text-neutral-400 mt-1">بضائع معادة خفضت الدفعات أو ردت كاش</p>
        </div>
      </div>

      <div className="p-3 sm:p-4 rounded-2xl bg-surface-2 border border-neutral-800 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        <div className="relative flex-grow w-full">
          <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={currentTab === 'invoices'
              ? "ابحث برقم الفاتورة، اسم المورد/التاجر، أو رقم فاتورة المورد..."
              : currentTab === 'returns'
                ? "ابحث برقم إذن المرتجع، المورد، أو الفاتورة الأصلية..."
                : "ابحث برقم طلب التوريد، المورد، أو اسم/كود الصنف..."}
            className="w-full h-11 pr-10 pl-4 rounded-xl bg-surface-1 border border-neutral-700 text-white placeholder-neutral-500 text-xs focus:outline-none focus:border-amber-400"
          />
        </div>

        {currentTab !== 'requisitions' && <DateRangeFilter value={dateRange} onChange={setDateRange} />}



      {currentTab === 'invoices' && (
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="bg-surface-1 border border-neutral-700 text-neutral-200 text-xs rounded-xl px-3 h-11 focus:outline-none focus:border-amber-400 w-full sm:w-auto"
          >
            <option value="all">كافة حالات السداد</option>
            <option value="مدفوعة نقداً">مدفوعة نقداً</option>
            <option value="مسددة جزئياً">مسددة جزئياً</option>
            <option value="آجل">آجل (قيد السداد)</option>
            <option value="مرتجع جزئي">مرتجع جزئي</option>
            <option value="مرتجع كلي">مرتجع كلي</option>
          </select>
        )}
      </div>

        {currentTab === 'requisitions' && !canReceiveOnly && (
        <div className="bg-surface-2 border border-neutral-800 rounded-3xl overflow-hidden shadow-xl">
          <div className="p-4 border-b border-neutral-800 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-black text-white">طلبات التوريد المحفوظة</h3>
              <p className="text-xs text-neutral-400 mt-1">طلبات مستقلة حسب المورد — لا تؤثر على المخزون أو الخزينة أو فواتير الشراء</p>
            </div>
            <span className="text-xs text-emerald-300">{filteredRequisitions.length} طلب</span>
          </div>
          {filteredRequisitions.length === 0 ? (
            <div className="p-10 text-center text-neutral-400">لا توجد طلبات توريد محفوظة حتى الآن. أنشئ طلباً من إشعارات النواقص.</div>
          ) : (
            <div className="divide-y divide-neutral-800">
              {filteredRequisitions.map(req => (
                <div key={req.id} className="p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-mono font-black text-white">{req.requisitionNumber}</div>
                      <div className="text-[11px] text-neutral-400">{req.date} · {req.createdBy}</div>
                    </div>
                    <div className="font-mono font-bold text-emerald-300">{req.estimatedTotal.toLocaleString('en-US')} ج.م تقديري</div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <label className="text-xs text-neutral-400">المورد
                      <select value={req.supplierId || ''} onChange={e => {
                        const supplier = suppliers.find(item => item.id === e.target.value);
                        onUpdatePurchaseRequisition({...req, supplierId: supplier?.id, supplierName: supplier?.name});
                      }} className="mt-1 w-full h-9 px-2 rounded-lg bg-surface-1 border border-neutral-700 text-white">
                        <option value="">لم يحدد بعد</option>
                        {suppliers.map(supplier => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
                      </select>
                    </label>
                    <label className="text-xs text-neutral-400">حالة الطلب
                      <select value={req.status} onChange={e => onUpdatePurchaseRequisition({...req, status: e.target.value as PurchaseRequisition['status']})}
                        className="mt-1 w-full h-9 px-2 rounded-lg bg-surface-1 border border-neutral-700 text-white">
                        <option value="DRAFT">مسودة</option>
                        <option value="APPROVED">معتمد</option>
                        <option value="SENT">تم الإرسال للمورد</option>
                        <option value="PARTIALLY_RECEIVED">استلام جزئي</option>
                        <option value="RECEIVED">تم الاستلام بالكامل</option>
                        <option value="CANCELLED">ملغي</option>
                      </select>
                    </label>
                  </div>
                  <div className="overflow-x-auto overscroll-x-contain">
                    <table className="w-full min-w-[520px] text-right text-xs">
                      <thead className="text-neutral-500"><tr><th className="p-2">الصنف</th><th className="p-2">المتاح</th><th className="p-2">الكمية المطلوبة</th><th className="p-2">التكلفة التقديرية</th></tr></thead>
                      <tbody className="divide-y divide-neutral-800">
                        {req.items.map((item, index) => <tr key={item.partId + index}>
                          <td className="p-2 text-white">{item.partName}<div className="text-[10px] text-neutral-500">{item.partNumber} · {item.brand || ''}</div></td>
                          <td className="p-2 text-neutral-300">{item.stockQuantity} {item.unit}</td>
                          <td className="p-2 text-amber-300">{item.quantity} {item.unit}</td>
                          <td className="p-2 text-neutral-300">{item.estimatedTotal.toLocaleString('en-US')} ج.م</td>
                        </tr>)}
                      </tbody>
                    </table>
                  </div>
                  {req.notes && <p className="text-xs text-neutral-400">{req.notes}</p>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {currentTab === 'invoices' && (
        <div className="bg-surface-2 border border-neutral-800 rounded-3xl overflow-hidden shadow-xl">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs text-neutral-300">
              <thead className="bg-surface-1 text-neutral-400 text-[11px] uppercase border-b border-neutral-800">
                <tr>
                  <th className="p-3.5">رقم الفاتورة</th>
                  <th className="p-3.5">فاتورة المورد</th>
                  <th className="p-3.5">التاريخ والوقت</th>
                  <th className="p-3.5">المورد / الشركة</th>
                  <th className="p-3.5">الأصناف</th>
                  <th className="p-3.5">إجمالي الفاتورة</th>
                  <th className="p-3.5">المسدد نقداً</th>
                  <th className="p-3.5">المتبقي المجدول</th>
                  <th className="p-3.5">حالة الفاتورة</th>
                  <th className="p-3.5 text-center">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-800/80">
                {filteredInvoices.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="p-8 text-center text-neutral-500">
                      لا توجد فواتير مشتريات مطابقة للبحث
                    </td>
                  </tr>
                ) : (
                  filteredInvoices.map((inv) => {
                    const remainingDebt = Math.max(0, inv.grandTotal - inv.amountPaid);
                    const hasReturn = (inv.returnedAmount || 0) > 0;

                    return (
                      <tr key={inv.id} className="hover:bg-surface-3 transition-colors">
                        <td className="p-3.5 font-mono font-bold text-white">
                          {inv.invoiceNumber}
                        </td>
                        <td className="p-3.5 font-mono text-neutral-400">
                          {inv.supplierInvoiceNumber || '—'}
                        </td>
                        <td className="p-3.5 font-mono text-neutral-400">
                          {inv.date} · {inv.time}
                        </td>
                        <td className="p-3.5 font-bold text-white">
                          {inv.supplierName}
                        </td>
                        <td className="p-3.5 font-mono text-neutral-300">
                          {inv.items.length} أصناف ({inv.items.reduce((s, it) => s + it.quantity, 0)} قطعة)
                        </td>
                        <td className="p-3.5 font-mono font-black text-white text-sm">
                          {inv.grandTotal.toLocaleString('en-US')} ج.م
                          {hasReturn && (
                            <span className="text-[10px] text-rose-400 block font-normal">
                              (مرتجع: -{inv.returnedAmount?.toLocaleString('en-US')} ج.م)
                            </span>
                          )}
                        </td>
                        <td className="p-3.5 font-mono text-emerald-400 font-bold">
                          {inv.amountPaid.toLocaleString('en-US')} ج.م
                        </td>
                        <td className="p-3.5 font-mono">
                          {remainingDebt > 0 ? (
                            <span className="text-amber-400 font-bold">
                              {remainingDebt.toLocaleString('en-US')} ج.م
                            </span>
                          ) : (
                            <span className="text-neutral-500 font-normal">0 (خالص)</span>
                          )}
                        </td>
                        <td className="p-3.5">
                          {inv.receiptStatus === 'pending' ? (
                            <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[10px] font-bold">بانتظار استلام البضاعة — غير مرحّلة</span>
                          ) : inv.receiptStatus === 'cancelled' ? (
                            <span className="px-2 py-0.5 rounded-full bg-neutral-700 text-neutral-300 text-[10px] font-bold">ملغاة — غير مرحّلة</span>
                          ) : hasReturn ? (
                            <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/30 text-[10px] font-bold">
                              {inv.grandTotal === 0 ? 'مرتجع كلي' : 'مرتجع جزئي'}
                            </span>
                          ) : inv.paymentStatus === 'مدفوعة نقداً' ? (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 text-[10px] font-bold">
                              مدفوعة نقداً
                            </span>
                          ) : inv.paymentStatus === 'مسددة جزئياً' ? (
                            <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-400 text-[10px] font-bold">
                              مسددة جزئياً
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-400 text-[10px] font-bold">
                              آجل بالكامل
                            </span>
                          )}
                        </td>
                        <td className="p-3.5 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            {inv.receiptStatus === 'pending' && onReceivePurchaseInvoice && <button
                              onClick={() => {
                                if (window.confirm('تأكيد استلام جميع أصناف الفاتورة؟ سيتم تحديث المخزون وأرصدة المورد وترحيل القيد المحاسبي مرة واحدة.')) {
                                  onReceivePurchaseInvoice(inv.id);
                                }
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 text-xs font-bold"
                              title="تأكيد الاستلام وترحيل الفاتورة محاسبياً مرة واحدة"
                            >تأكيد الاستلام</button>}
                            {inv.receiptStatus === 'pending' && !canReceiveOnly && onCancelPendingPurchaseInvoice && <button
                              onClick={() => {
                                if (window.confirm('إلغاء فاتورة الشراء قبل الاستلام؟ لن يتغير المخزون أو حساب المورد أو الأستاذ العام.')) {
                                  onCancelPendingPurchaseInvoice(inv.id);
                                }
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 border border-rose-500/30 text-xs font-bold"
                              title="إلغاء قبل الاستلام دون أثر محاسبي"
                            >إلغاء الطلب</button>}
                            {!canReceiveOnly && <button
                              onClick={() => handleOpenReturnModal(inv)}
                              className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 border border-rose-500/30 text-xs font-bold transition-all flex items-center gap-1"
                              title="إجراء مرتجع مشتريات للمورد وتعديل الفاتورة وإعادة جدولة الدفعات"
                            >
                              <RotateCcw className="w-3.5 h-3.5 text-rose-400" />
                              <span>مرتجع</span>
                            </button>}

                            <button
                              onClick={() => setSelectedInvoiceForModal(inv)}
                              className="p-1.5 rounded-lg bg-neutral-800 hover:bg-amber-500 hover:text-neutral-950 text-neutral-200 transition-colors"
                              title="معاينة تفاصيل الفاتورة وأسعار الشراء"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {currentTab === 'returns' && !canReceiveOnly && (
        <div className="bg-surface-2 border border-neutral-800 rounded-3xl overflow-hidden shadow-xl">
          <div className="p-4 bg-rose-950/20 border-b border-rose-500/20 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <RotateCcw className="w-5 h-5 text-rose-400" />
              <div>
                <h3 className="text-sm font-bold text-white">سجل مرتجعات المشتريات وإعادة جدولة الدفعات</h3>
                <p className="text-[11px] text-neutral-400">
                  كافة البضائع المعادة للتجار والتي خفضت قيمة الفواتير وأعادت جدولة الدفعات غير المسددة مع إمكانية حذف المرتجع
                </p>
              </div>
            </div>
            <div className="text-right">
              <span className="text-[11px] text-neutral-400 block">إجمالي قيمة المرتجعات</span>
              <span className="text-lg font-black text-rose-400 font-mono">
                {totalPurchaseReturnsAmount.toLocaleString('en-US')} ج.م
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs text-neutral-300">
              <thead className="bg-surface-1 text-neutral-400 text-[11px] uppercase border-b border-neutral-800">
                <tr>
                  <th className="p-3.5">رقم إذن المرتجع</th>
                  <th className="p-3.5">فاتورة المشتريات</th>
                  <th className="p-3.5">التاريخ والوقت</th>
                  <th className="p-3.5">المورد / التاجر</th>
                  <th className="p-3.5">الأصناف المعادة</th>
                  <th className="p-3.5">إجمالي قيمة المرتجع</th>
                  <th className="p-3.5">تخفيض الديون غير المسددة</th>
                  <th className="p-3.5">استرداد نقدي للخزنة</th>
                  <th className="p-3.5 text-center">حذف المرتجع</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-800/80">
                {filteredReturns.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="p-8 text-center text-neutral-500">
                      لا توجد أذونات مرتجعات مشتريات مسجلة
                    </td>
                  </tr>
                ) : (
                  filteredReturns.map((ret) => (
                    <tr key={ret.id} className="hover:bg-surface-3 transition-colors">
                      <td className="p-3.5 font-mono font-bold text-rose-400">
                        {ret.returnNumber}
                      </td>
                      <td className="p-3.5 font-mono text-white">
                        {ret.purchaseInvoiceNumber}
                      </td>
                      <td className="p-3.5 font-mono text-neutral-400">
                        {ret.date} · {ret.time}
                      </td>
                      <td className="p-3.5 font-bold text-white">
                        {ret.supplierName}
                      </td>
                      <td className="p-3.5">
                        <div className="space-y-0.5">
                          {ret.items.map((it, idx) => (
                            <div key={idx} className="text-[11px] text-neutral-200">
                              {it.quantity} × {it.partName} ({it.unitCost} ج.م)
                            </div>
                          ))}
                        </div>
                      </td>
                      <td className="p-3.5 font-mono font-black text-rose-400 text-sm">
                        -{ret.totalReturnAmount.toLocaleString('en-US')} ج.م
                      </td>
                      <td className="p-3.5 font-mono text-amber-400 font-bold">
                        {(ret.rescheduledDebtReduction ?? 0) > 0 ? (
                          <span className="flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5 text-amber-400" />
                            <span>تخفيض {(ret.rescheduledDebtReduction ?? 0).toLocaleString('en-US')} ج.م</span>
                          </span>
                        ) : (
                          <span className="text-neutral-500">—</span>
                        )}
                      </td>
                      <td className="p-3.5 font-mono text-emerald-400 font-bold">
                        {ret.cashRefundToTreasury > 0 ? (
                          <span className="flex items-center gap-1">
                            <ArrowDownLeft className="w-3.5 h-3.5 text-emerald-400" />
                            <span>+{ret.cashRefundToTreasury.toLocaleString('en-US')} ج.م</span>
                          </span>
                        ) : (
                          <span className="text-neutral-500">—</span>
                        )}
                      </td>
                      <td className="p-3.5 text-center">
                        {onDeletePurchaseReturn && (
                          <button
                            onClick={() => onDeletePurchaseReturn(ret.id)}
                            className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 text-rose-400 transition-colors"
                            title="حذف إذن المرتجع وإعادة قيمة الفاتورة للأصل"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {showCreateModal && (
        <div 
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-start sm:items-center justify-center p-2 sm:p-4 overflow-y-auto overscroll-contain"
          onClick={() => setShowCreateModal(false)}
        >
          <div 
            className="w-full max-w-4xl min-w-0 bg-surface-2 text-white rounded-2xl sm:rounded-3xl p-3 sm:p-6 shadow-2xl border border-neutral-800 space-y-4 sm:space-y-5 my-2 sm:my-8 max-h-[calc(100dvh-1rem)] sm:max-h-[90vh] overflow-y-auto overflow-x-hidden overscroll-contain"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-neutral-800">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-amber-500/20 text-amber-400 flex items-center justify-center">
                  <Plus className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-white">إصدار فاتورة مشتريات وتوريد بضاعة</h3>
                  <p className="text-xs text-neutral-400">
                    متاح إدخال وتعديل سعر الشراء للقطعة بحرية، وزيادة رصيد المستودع، وخصم المبلغ من الخزنة
                  </p>
                </div>
              </div>

              <button
                onClick={() => setShowCreateModal(false)}
                className="w-8 h-8 rounded-full bg-neutral-800 hover:bg-neutral-700 flex items-center justify-center text-neutral-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitInvoice} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-surface-1 p-4 rounded-2xl border border-neutral-800">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-neutral-400">المورد / التاجر:</label>
                    {onAddSupplier && (
                      <button
                        type="button"
                        onClick={() => setShowQuickSupplier(v => !v)}
                        className="text-[11px] font-bold text-amber-400 hover:text-amber-300 flex items-center gap-1"
                      >
                        <Plus className="w-3 h-3" />
                        {showQuickSupplier ? 'إلغاء' : 'مورد جديد'}
                      </button>
                    )}
                  </div>
                  <select
                    value={selectedSupplierId}
                    onChange={(e) => setSelectedSupplierId(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl bg-surface-2 border border-neutral-700 text-xs text-white focus:outline-none focus:border-amber-400"
                  >
                    {suppliers.length === 0 && <option value="">— لا يوجد موردين، أضف مورداً —</option>}
                    {suppliers.map(s => (
                      <option key={s.id} value={s.id}>
                        {s.name} (رصيده: {s.balance.toLocaleString('en-US')} ج.م)
                      </option>
                    ))}
                  </select>

                  {showQuickSupplier && (
                    <div className="mt-2 p-3 rounded-xl bg-surface-2 border border-amber-500/40 space-y-2">
                      <input
                        type="text"
                        value={quickSupName}
                        onChange={(e) => setQuickSupName(e.target.value)}
                        placeholder="اسم المورد / التاجر *"
                        className="w-full h-8 px-3 rounded-lg bg-surface-1 border border-neutral-700 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-amber-400"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={quickSupPhone}
                          onChange={(e) => setQuickSupPhone(e.target.value)}
                          placeholder="التليفون"
                          className="h-8 px-3 rounded-lg bg-surface-1 border border-neutral-700 text-xs text-white placeholder-neutral-500 font-mono focus:outline-none focus:border-amber-400"
                        />
                        <input
                          type="text"
                          value={quickSupContact}
                          onChange={(e) => setQuickSupContact(e.target.value)}
                          placeholder="اسم المسؤول"
                          className="h-8 px-3 rounded-lg bg-surface-1 border border-neutral-700 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-amber-400"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleQuickAddSupplier}
                        disabled={!quickSupName.trim()}
                        className="w-full h-8 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed text-black text-xs font-black"
                      >
                        حفظ واختيار المورد
                      </button>
                    </div>
                  )}
                </div>

                <div>
                  <label className="text-xs font-bold text-neutral-400 block mb-1">رقم فاتورة المورد (الأصلية):</label>
                  <input
                    type="text"
                    value={supplierInvoiceNumber}
                    onChange={(e) => setSupplierInvoiceNumber(e.target.value)}
                    placeholder="مثال: فاتورة 89201"
                    className="w-full h-9 px-3 rounded-xl bg-surface-2 border border-neutral-700 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-amber-400 font-mono"
                  />
                </div>

                {activeWarehouses.length > 0 && (
                  <div>
                    <label className="text-xs font-bold text-neutral-400 block mb-1">استلام في مخزن / فرع:</label>
                    <select
                      value={receiveWarehouseId}
                      onChange={(e) => setReceiveWarehouseId(e.target.value)}
                      className="w-full h-9 px-3 rounded-xl bg-surface-2 border border-neutral-700 text-xs text-white focus:outline-none focus:border-amber-400"
                    >
                      <option value="main">المخزن الرئيسي</option>
                      {activeWarehouses.map((w) => (<option key={w.id} value={w.id}>{w.name}</option>))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="text-xs font-bold text-neutral-400 block mb-1">تاريخ الفاتورة:</label>
                  <input
                    type="date"
                    value={invoiceDate}
                    onChange={(e) => setInvoiceDate(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl bg-surface-2 border border-neutral-700 text-xs text-white focus:outline-none focus:border-amber-400"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white flex items-center gap-1.5">
                    <Boxes className="w-4 h-4 text-amber-400" />
                    <span>أصناف البضاعة الموردة (متاح تعديل سعر الشراء مباشرة):</span>
                  </span>

                  <BarcodeScanButton onScan={handleBarcodeScan} label="مسح باركود" status={scanStatus} className="!h-8 !px-3" />
                  <button
                    type="button"
                    onClick={handleAddItemRow}
                    className="px-3 py-1.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-amber-400 text-xs font-bold flex items-center gap-1 border border-neutral-700"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>إضافة صنف آخر</span>
                  </button>
                </div>

                <div className="border border-neutral-800 rounded-2xl overflow-x-auto overscroll-x-contain">
                  <table className="w-full min-w-[760px] text-right text-xs">
                    <thead className="bg-surface-1 text-neutral-400 text-[11px] border-b border-neutral-800">
                      <tr>
                        <th className="p-2.5">اختيار من المخزن أو صنف جديد</th>
                        <th className="p-2.5">التصنيف</th>
                        <th className="p-2.5 text-center">الكمية</th>
                        <th className="p-2.5 text-center bg-amber-500/10 text-amber-300 font-bold">
                          سعر الشراء / التكلفة (ج.م) ★
                        </th>
                        <th className="p-2.5 text-center">سعر البيع المقترح (ج.م)</th>
                        <th className="p-2.5 text-left">إجمالي الصنف</th>
                        <th className="p-2.5 text-center">حذف</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-800">
                      {invoiceItems.map((item, index) => (
                        <React.Fragment key={index}>
                        <tr className="hover:bg-surface-3">
                          <td className="p-2.5 min-w-56">
                            <div className="space-y-1">
                              <div className="relative">
                                <input
                                  type="text"
                                  value={partSearchQueries[index] ?? ''}
                                  onFocus={() => setActivePartSearchIndex(index)}
                                  onChange={(e) => {
                                    setPartSearchQueries(prev => ({ ...prev, [index]: e.target.value }));
                                    setActivePartSearchIndex(index);
                                  }}
                                  onKeyDown={(e) => { if (e.key === 'Escape') setActivePartSearchIndex(null); }}
                                  placeholder="ابحث باسم القطعة أو كودها أو السيارة المتوافقة (مثال: MG 5)"
                                  className="w-full h-8 px-2 rounded-lg bg-surface-1 border border-amber-500/40 text-[11px] text-white placeholder-neutral-500 focus:outline-none focus:border-amber-400"
                                  autoComplete="off"
                                />
                                {activePartSearchIndex === index && (partSearchQueries[index] ?? '').trim().length > 0 && (
                                  <>
                                    <button type="button" aria-label="إغلاق نتائج البحث" className="fixed inset-0 z-20 cursor-default" onClick={() => setActivePartSearchIndex(null)} />
                                    <div className="absolute right-0 left-0 top-full mt-1 z-30 max-h-64 overflow-y-auto rounded-xl border border-neutral-700 bg-surface-2 shadow-2xl">
                                      {parts.filter(p => {
                                        const q = (partSearchQueries[index] ?? '').trim().toLocaleLowerCase();
                                        return [p.name, p.partNumber, p.brand, p.compatibleModels, p.category, p.origin]
                                          .some(value => String(value ?? '').toLocaleLowerCase().includes(q));
                                      }).slice(0, 30).map(p => (
                                        <button
                                          key={p.id}
                                          type="button"
                                          onClick={() => handleSelectExistingPart(index, p.id)}
                                          className="w-full px-3 py-2 text-right border-b border-neutral-800 last:border-0 hover:bg-amber-500/10 focus:bg-amber-500/10 focus:outline-none"
                                        >
                                          <span className="block text-[11px] font-bold text-white">{p.name}</span>
                                          <span className="block mt-0.5 text-[10px] text-neutral-400">
                                            كود: <b className="font-mono text-amber-300">{p.partNumber}</b> · {p.brand} · تكلفة: {p.costPrice} ج.م
                                          </span>
                                          <span className="block mt-0.5 text-[10px] text-emerald-300">السيارات المتوافقة: {p.compatibleModels || 'غير محدد'}</span>
                                        </button>
                                      ))}
                                      {parts.filter(p => {
                                        const q = (partSearchQueries[index] ?? '').trim().toLocaleLowerCase();
                                        return [p.name, p.partNumber, p.brand, p.compatibleModels, p.category, p.origin]
                                          .some(value => String(value ?? '').toLocaleLowerCase().includes(q));
                                      }).length === 0 && (
                                        <p className="p-3 text-[11px] text-neutral-400 text-center">لا توجد أصناف متوافقة مع كلمة البحث. يمكنك إدخال صنف جديد بالأسفل.</p>
                                      )}
                                    </div>
                                  </>
                                )}
                              </div>

                              <div className="flex gap-1">
                                <input
                                  type="text"
                                  value={item.partName}
                                  onChange={(e) => handleItemChange(index, 'partName', e.target.value)}
                                  placeholder="اسم القطعة (تيل، بوجيهات...)"
                                  className="w-full h-7 px-2 rounded-lg bg-surface-1 border border-neutral-700 text-xs text-white placeholder-neutral-500 focus:outline-none"
                                />
                                <input
                                  type="text"
                                  value={item.partNumber}
                                  onChange={(e) => handleItemChange(index, 'partNumber', e.target.value)}
                                  placeholder="كود OEM"
                                  className="w-24 h-7 px-2 rounded-lg bg-surface-1 border border-neutral-700 text-[11px] font-mono text-amber-400 placeholder-neutral-500 focus:outline-none"
                                />
                              </div>
                              <input
                                type="text"
                                value={item.compatibleModels || ''}
                                onChange={(e) => handleItemChange(index, 'compatibleModels', e.target.value)}
                                placeholder="السيارات المتوافقة (مثال: MG 5 / ZS 2021-2024)"
                                className="w-full h-7 px-2 rounded-lg bg-surface-1 border border-neutral-700 text-[11px] text-emerald-300 placeholder-neutral-500 focus:outline-none"
                              />
                            </div>
                          </td>

                          <td className="p-2.5">
                            <div className="space-y-1">
                              <select
                                value={item.category}
                                onChange={(e) => handleItemChange(index, 'category', e.target.value)}
                                className="h-8 w-full px-2 rounded-lg bg-surface-1 border border-neutral-700 text-[11px] text-neutral-300"
                              >
                                {PART_CATEGORIES.map(cat => (
                                  <option key={cat} value={cat}>{cat}</option>
                                ))}
                              </select>
                              {carBrands.length > 0 && (
                                <select
                                  value={item.brand || ''}
                                  onChange={(e) => handleItemChange(index, 'brand', e.target.value)}
                                  className="h-8 w-full px-2 rounded-lg bg-surface-1 border border-neutral-700 text-[11px] text-neutral-300"
                                  title="ماركة السيارة — تُستخدم عند إضافة صنف جديد للمخزن"
                                >
                                  <option value="">ماركة السيارة (شامل)</option>
                                  {carBrands.map(b => (
                                    <option key={b} value={b}>{b}</option>
                                  ))}
                                </select>
                              )}
                            </div>
                          </td>

                          <td className="p-2.5 text-center">
                            <input
                              type="number"
                              min="1"
                              value={item.quantity}
                              onChange={(e) => handleItemChange(index, 'quantity', e.target.value)}
                              className="w-16 h-8 text-center rounded-lg bg-surface-1 border border-neutral-700 text-xs font-mono font-bold text-white"
                            />
                          </td>

                          <td className="p-2.5 text-center bg-amber-500/5">
                            <input
                              type="number"
                              min="0"
                              step="0.5"
                              value={item.costPrice}
                              onChange={(e) => handleItemChange(index, 'costPrice', e.target.value)}
                              className="w-20 h-8 text-center rounded-lg bg-surface-2 border border-amber-500/60 text-xs font-mono font-black text-amber-300 focus:border-amber-400 focus:outline-none"
                              title="سعر الشراء والتكلفة من التاجر - يمكنك تعديله بحرية"
                            />
                          </td>

                          <td className="p-2.5 text-center">
                            <input
                              type="number"
                              min="0"
                              step="0.5"
                              value={item.salePrice}
                              onChange={(e) => handleItemChange(index, 'salePrice', e.target.value)}
                              className="w-20 h-8 text-center rounded-lg bg-surface-1 border border-neutral-700 text-xs font-mono text-emerald-400"
                              title="سعر البيع المقترح في المحل للزبائن"
                            />
                          </td>

                          <td className="p-2.5 text-left font-mono font-black text-white">
                            {item.total.toLocaleString('en-US')} ج.م
                          </td>

                          <td className="p-2.5 text-center">
                            <button
                              type="button"
                              onClick={() => handleRemoveItemRow(index)}
                              className="text-neutral-500 hover:text-rose-400 p-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                        {(() => {
                          const mode = modeOf(item);
                          const existing = partFor(item);
                          const showSelector = !existing;
                          if (!showSelector && mode === 'none') return null;
                          return (
                            <tr className="bg-surface-2/60">
                              <td colSpan={8} className="px-3 pb-3 pt-1">
                                <div className="flex flex-wrap items-start gap-3 text-[11px]">
                                  {showSelector && (
                                    <label className="flex items-center gap-1.5 text-neutral-400 font-bold">
                                      التتبع:
                                      <select
                                        value={item.tracking ?? 'none'}
                                        onChange={(e) => handleItemChange(index, 'tracking', e.target.value as TrackingMode)}
                                        className="h-8 px-2 rounded-lg bg-surface-1 border border-neutral-700 text-white"
                                      >
                                        {(['none', 'batch', 'serial'] as TrackingMode[]).map((m) => (
                                          <option key={m} value={m}>{TRACKING_LABEL[m]}</option>
                                        ))}
                                      </select>
                                    </label>
                                  )}
                                  {!showSelector && <span className="text-amber-300 font-bold h-8 flex items-center">{TRACKING_LABEL[mode]}</span>}
                                  {mode === 'batch' && (
                                    <>
                                      <input
                                        value={item.batchNo ?? ''}
                                        onChange={(e) => handleItemChange(index, 'batchNo', e.target.value)}
                                        placeholder="رقم الدفعة (تلقائي لو فاضي)"
                                        className="h-8 px-2 w-48 rounded-lg bg-surface-1 border border-neutral-700 text-white font-mono"
                                      />
                                      <label className="flex items-center gap-1.5 text-neutral-400 font-bold">
                                        تاريخ الانتهاء:
                                        <input
                                          type="date"
                                          value={item.expiryDate ?? ''}
                                          onChange={(e) => handleItemChange(index, 'expiryDate', e.target.value)}
                                          className="h-8 px-2 rounded-lg bg-surface-1 border border-neutral-700 text-white"
                                        />
                                      </label>
                                    </>
                                  )}
                                  {mode === 'serial' && (
                                    <div className="flex-1 min-w-[260px]">
                                      <textarea
                                        value={serialTexts[index] ?? ''}
                                        onChange={(e) => setSerialTexts((prev) => ({ ...prev, [index]: e.target.value }))}
                                        placeholder="الأرقام التسلسلية: رقم في كل سطر (أو افصل بفاصلة)"
                                        rows={3}
                                        className="w-full px-2 py-1.5 rounded-lg bg-surface-1 border border-neutral-700 text-white font-mono"
                                      />
                                      <div className={`mt-1 font-bold ${parseSerialList(serialTexts[index] ?? '').length === Number(item.quantity) ? 'text-emerald-400' : 'text-amber-300'}`}>
                                        {parseSerialList(serialTexts[index] ?? '').length} / {Number(item.quantity) || 0} رقم
                                      </div>
                                    </div>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })()}
                        </React.Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-surface-1 p-4 rounded-2xl border border-neutral-800">
                {canReceiveOnly ? (
                <div className="sm:col-span-3 rounded-xl border border-sky-500/30 bg-sky-950/20 p-3 text-xs text-sky-200">
                  صلاحية الاستلام فقط: سيتم تسجيل الفاتورة كآجل على المورد دون تسجيل أي مدفوعات أو حركة خزينة. يتولى المحاسب أو المسؤول المالي اعتماد السداد لاحقاً.
                </div>
              ) : (
                <>
                  <div>
                    <label className="text-xs font-bold text-neutral-400 block mb-1">حالة سداد الفاتورة للتاجر:</label>
                    <select
                      value={paymentStatus}
                      onChange={(e) => handlePaymentStatusChange(e.target.value as any)}
                      className="w-full h-9 px-3 rounded-xl bg-surface-2 border border-neutral-700 text-xs text-white focus:outline-none focus:border-amber-400 font-bold"
                    >
                      <option value="مدفوعة نقداً">مدفوعة نقداً (صرف كامل القيمة من الخزنة)</option>
                      <option value="مسددة جزئياً">مسددة جزئياً (عربون/دفعة والباقي آجل مجدول)</option>
                      <option value="آجل">آجل بالكامل (إضافة كامل المبلغ لحساب المورد)</option>
                    </select>
                  </div>

                  {paymentStatus !== 'آجل' && (
                    <div>
                      <label className="text-xs font-bold text-neutral-400 block mb-1">
                        المبلغ المسدد نقداً (يخصم من الخزينة):
                      </label>
                      <input
                        type="number"
                        min="0"
                        max={grandTotal}
                        value={amountPaid}
                        onChange={(e) => setAmountPaid(Number(e.target.value))}
                        className="w-full h-9 px-3 rounded-xl bg-surface-2 border border-emerald-500/50 text-xs text-emerald-300 font-mono font-bold focus:outline-none"
                      />
                    </div>
                  )}

                  <div>
                    <label className="text-xs font-bold text-neutral-400 block mb-1">طريقة الدفع:</label>
                    <select
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value)}
                      className="w-full h-9 px-3 rounded-xl bg-surface-2 border border-neutral-700 text-xs text-white focus:outline-none"
                    >
                      <option value="كاش (نقدي)">كاش (نقدي من الخزنة)</option>
                      <option value="InstaPay - حساب بنكي">InstaPay إلى حساب بنكي</option>
                      <option value="InstaPay - محفظة">InstaPay إلى محفظة</option>
                      <option value="إنستاباي / InstaPay">InstaPay قديم / غير محدد</option>
                      <option value="فودافون كاش ومحافظ إلكترونية">فودافون كاش</option>
                      <option value="تحويل بنكي">تحويل بنكي</option>
                      <option value="فيزا / بطاقة بنكية">فيزا / بطاقة بنكية</option>
                    </select>
                  </div>
                  {amountPaid > 0 && requiresSpecificBankAccount(paymentMethod) && (
                    <div className="sm:col-span-3">
                      <label className="text-xs font-bold text-amber-300 block mb-1">الحساب البنكي الذي خرجت منه الدفعة *</label>
                      <select required value={bankAccountId} onChange={e => setBankAccountId(e.target.value)} className="w-full h-9 px-3 rounded-xl bg-surface-2 border border-amber-500/50 text-xs text-white">
                        <option value="">اختر الحساب البنكي</option>
                        {bankAccounts.filter(account => account.active).map(account => <option key={account.id} value={account.id}>{account.bankName} — {account.name}{account.accountLast4 ? ` ••${account.accountLast4}` : ''}</option>)}
                      </select>
                      {!bankAccounts.some(account => account.active) && <p className="text-[10px] text-rose-300 mt-1">أضف حساباً بنكياً نشطاً أولاً من المالية ← دفتر الحسابات البنكية.</p>}
                    </div>
                  )}
                </>
              )}
              </div>

              <div className="p-4 rounded-2xl bg-surface-1 border border-neutral-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-4 text-xs text-neutral-400">
                    <span>المجموع: <strong className="text-white font-mono">{subtotal.toLocaleString('en-US')} ج.م</strong></span>
                    <span>·</span>
                    <label className="flex items-center gap-1.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={applyTax}
                        onChange={(e) => setApplyTax(e.target.checked)}
                        className="w-3.5 h-3.5 accent-amber-400"
                      />
                      <span>إضافة ضريبة</span>
                    </label>
                    {applyTax ? (
                      <span className="flex items-center gap-1">
                        <input
                          type="number"
                          min="0"
                          max="100"
                          value={taxPercent}
                          onChange={(e) => setTaxPercent(Number(e.target.value))}
                          className="w-14 h-6 px-1.5 rounded bg-surface-2 border border-neutral-600 text-white font-mono text-xs"
                        />
                        <span>% =</span>
                        <strong className="text-white font-mono">{taxAmount.toLocaleString('en-US')} ج.م</strong>
                      </span>
                    ) : (
                      <span className="text-neutral-500">بدون ضريبة</span>
                    )}
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-xs text-neutral-400 font-bold">إجمالي الفاتورة النهائي:</span>
                    <span className="text-2xl font-black text-amber-400 font-mono">{grandTotal.toLocaleString('en-US')} ج.م</span>
                    {paymentStatus !== 'مدفوعة نقداً' && (
                      <span className="text-xs text-rose-400 font-bold font-mono">
                        (المتبقي آجل للمورد: {Math.max(0, grandTotal - amountPaid).toLocaleString('en-US')} ج.م)
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowCreateModal(false)}
                    className="w-full sm:w-auto px-4 py-3 sm:py-2.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-300 text-xs font-bold"
                  >
                    إلغاء
                  </button>

                  <button
                    type="submit"
                    className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-neutral-950 text-xs font-black shadow-lg shadow-amber-500/20 flex items-center gap-1.5"
                  >
                    <Check className="w-4 h-4" />
                    <span>حفظ وتوريد البضاعة وتحديث الخزنة</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {returnPurchaseInvoice && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-start sm:items-center justify-center p-2 sm:p-4 overflow-y-auto overscroll-contain"
          onClick={() => setReturnPurchaseInvoice(null)}
        >
          <div
            className="w-full max-w-3xl max-h-[calc(100dvh-1rem)] sm:max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain bg-surface-2 text-white rounded-2xl sm:rounded-3xl p-3 sm:p-6 shadow-2xl border border-neutral-800 space-y-4 sm:space-y-5 my-0 sm:my-8"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-neutral-800">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-rose-500/20 text-rose-400 flex items-center justify-center">
                  <RotateCcw className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-white">إجراء مرتجع مشتريات (رد بضاعة للتاجر / المورد)</h3>
                  <p className="text-xs text-neutral-400">
                    فاتورة رقم: <span className="font-mono text-amber-400 font-bold">{returnPurchaseInvoice.invoiceNumber}</span> · المورد: <span className="text-white font-bold">{returnPurchaseInvoice.supplierName}</span>
                  </p>
                </div>
              </div>

              <button
                onClick={() => setReturnPurchaseInvoice(null)}
                className="w-8 h-8 rounded-full bg-neutral-800 hover:bg-neutral-700 flex items-center justify-center text-neutral-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-surface-1 p-3.5 rounded-2xl border border-neutral-800 text-xs">
              <div>
                <span className="text-neutral-400 block">إجمالي الفاتورة قبل المرتجع:</span>
                <span className="text-sm font-bold font-mono text-white">{returnPurchaseInvoice.grandTotal.toLocaleString('en-US')} ج.م</span>
              </div>
              <div>
                <span className="text-neutral-400 block">المسدد نقداً من الخزنة:</span>
                <span className="text-sm font-bold font-mono text-emerald-400">{returnPurchaseInvoice.amountPaid.toLocaleString('en-US')} ج.م</span>
              </div>
              <div>
                <span className="text-neutral-400 block">الدفعات غير المسددة (الآجل):</span>
                <span className="text-sm font-bold font-mono text-amber-400">
                  {returnCalculation.unpaidBefore.toLocaleString('en-US')} ج.م
                </span>
              </div>
            </div>

            <form onSubmit={handleConfirmPurchaseReturn} className="space-y-4">
              <div className="space-y-2">
                <span className="text-xs font-bold text-neutral-300 block">حدد القطع المعادة للمورد والكمية:</span>
                <div className="border border-neutral-800 rounded-2xl overflow-x-auto">
                  <table className="w-full min-w-[650px] text-right text-xs">
                    <thead className="bg-surface-1 text-neutral-400 text-[11px] border-b border-neutral-800">
                      <tr>
                        <th className="p-2.5">الصنف</th>
                        <th className="p-2.5 text-center">الكمية المستلمة</th>
                        <th className="p-2.5 text-center">سعر الشراء بالفاتورة</th>
                        <th className="p-2.5 text-center">كمية المرتجع</th>
                        <th className="p-2.5 text-left">قيمة المرتجع</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-800">
                      {returnPurchaseInvoice.items.map((it, idx) => {
                        const rowKey = String(idx);
                        const maxReturnable = Math.max(0, it.quantity - (it.returnedQuantity || 0));
                        const currentReturnQty = returnItems[rowKey] || 0;
                        const rowReturnTotal = currentReturnQty * it.costPrice;

                        return (
                          <tr key={rowKey} className="hover:bg-surface-3">
                            <td className="p-2.5">
                              <span className="font-bold text-white block">{it.partName}</span>
                              <span className="font-mono text-[10px] text-amber-400">{it.partNumber}</span>
                            </td>
                            <td className="p-2.5 text-center font-mono">
                              {it.quantity}
                              {(it.returnedQuantity || 0) > 0 && (
                                <span className="block text-[10px] text-rose-400">مرتجع سابقاً: {it.returnedQuantity}</span>
                              )}
                            </td>
                            <td className="p-2.5 text-center font-mono font-bold text-amber-300">
                              {it.costPrice} ج.م
                            </td>
                            <td className="p-2.5 text-center">
                              <div className="flex items-center justify-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => setReturnItems(prev => ({
                                    ...prev,
                                    [rowKey]: Math.max(0, (prev[rowKey] || 0) - 1)
                                  }))}
                                  className="w-6 h-6 rounded bg-neutral-800 text-neutral-300 hover:text-white"
                                >
                                  -
                                </button>
                                <input
                                  type="number"
                                  min="0"
                                  max={maxReturnable}
                                  value={currentReturnQty}
                                  onChange={(e) => {
                                    const val = Math.min(maxReturnable, Math.max(0, parseInt(e.target.value) || 0));
                                    setReturnItems(prev => ({ ...prev, [rowKey]: val }));
                                  }}
                                  className="w-14 h-7 text-center rounded bg-surface-1 border border-neutral-700 text-white font-mono text-xs font-bold"
                                />
                                <button
                                  type="button"
                                  onClick={() => setReturnItems(prev => ({
                                    ...prev,
                                    [rowKey]: Math.min(maxReturnable, (prev[rowKey] || 0) + 1)
                                  }))}
                                  className="w-6 h-6 rounded bg-neutral-800 text-neutral-300 hover:text-white"
                                >
                                  +
                                </button>
                              </div>
                            </td>
                            <td className="p-2.5 text-left font-mono font-black text-rose-400">
                              {rowReturnTotal.toLocaleString('en-US')} ج.م
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-2 text-xs">
                <div className="flex items-center justify-between pb-2 border-b border-amber-500/20">
                  <span className="font-bold text-amber-300 flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-amber-400" />
                    <span>أثر المرتجع التلقائي على الفاتورة وجدولة الدفعات غير المسددة:</span>
                  </span>
                  <span className="font-mono font-black text-rose-400 text-sm">
                    إجمالي المرتجع: {returnCalculation.totalReturnAmount.toLocaleString('en-US')} ج.م
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-neutral-300 pt-1">
                  <div>
                    <span className="text-neutral-400 block">قيمة الفاتورة الجديدة بعد التعديل:</span>
                    <strong className="text-white font-mono text-sm">{returnCalculation.newGrandTotal.toLocaleString('en-US')} ج.م</strong>
                  </div>

                  <div>
                    <span className="text-neutral-400 block">المبلغ المخصوم من الدفعات غير المسددة:</span>
                    <strong className="text-emerald-400 font-mono text-sm">
                      {returnSettlement.supplierDebt.toLocaleString('en-US')} ج.م (تخفيض فوري للآجل)
                    </strong>
                  </div>

                  <div>
                    <span className="text-neutral-400 block">الدفعات غير المسددة المتبقية بعد الجدولة:</span>
                    <strong className="text-amber-400 font-mono text-sm">
                      {Math.max(0, returnCalculation.unpaidBefore - returnSettlement.supplierDebt).toLocaleString('en-US')} ج.م
                    </strong>
                  </div>
                </div>

                <div className="mt-3 p-3 sm:p-4 rounded-2xl bg-surface-1 border border-neutral-700 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                    <div>
                      <h4 className="text-sm font-black text-white">طريقة تسوية قيمة المرتجع</h4>
                      <p className="text-[11px] text-neutral-400">وزّع المبلغ على طريقة واحدة أو أكثر. يجب أن يساوي الإجمالي قيمة المرتجع.</p>
                    </div>
                    <strong className="text-rose-400 font-mono text-base">{returnCalculation.totalReturnAmount.toLocaleString('en-US')} ج.م</strong>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="block min-w-0">
                      <span className="text-xs font-bold text-neutral-300 block mb-1">خصم من مديونية المورد</span>
                      <input type="number" min="0" step="0.01" max={maxReturnDebtOffset} value={returnSettlement.supplierDebt}
                        onChange={e => updateReturnSettlement('supplierDebt', Number(e.target.value))}
                        className="w-full h-11 px-3 rounded-xl bg-surface-2 border border-neutral-700 text-white font-mono text-sm" />
                    </label>
                    <label className="block min-w-0">
                      <span className="text-xs font-bold text-neutral-300 block mb-1">استرداد نقدي للخزينة</span>
                      <input type="number" min="0" step="0.01" value={returnSettlement.cash}
                        onChange={e => updateReturnSettlement('cash', Number(e.target.value))}
                        className="w-full h-11 px-3 rounded-xl bg-surface-2 border border-neutral-700 text-white font-mono text-sm" />
                    </label>
                    <label className="block min-w-0">
                      <span className="text-xs font-bold text-neutral-300 block mb-1">استرداد بتحويل بنكي</span>
                      <input type="number" min="0" step="0.01" value={returnSettlement.bank}
                        onChange={e => updateReturnSettlement('bank', Number(e.target.value))}
                        className="w-full h-11 px-3 rounded-xl bg-surface-2 border border-neutral-700 text-white font-mono text-sm" />
                    </label>
                    <label className="block min-w-0">
                      <span className="text-xs font-bold text-neutral-300 block mb-1">رصيد دائن للمحل لدى المورد</span>
                      <input type="number" min="0" step="0.01" value={returnSettlement.storeCredit}
                        onChange={e => updateReturnSettlement('storeCredit', Number(e.target.value))}
                        className="w-full h-11 px-3 rounded-xl bg-surface-2 border border-neutral-700 text-white font-mono text-sm" />
                    </label>
                  </div>
                  {returnSettlement.bank > 0 && (
                    <label className="block">
                      <span className="text-xs font-bold text-neutral-300 block mb-1">الحساب البنكي المستلم</span>
                      <select value={returnBankAccountId} onChange={e => setReturnBankAccountId(e.target.value)}
                        className="w-full h-11 px-3 rounded-xl bg-surface-2 border border-neutral-700 text-white text-sm">
                        <option value="">اختر حساباً بنكياً نشطاً</option>
                        {activeReturnBankAccounts.map(account => <option key={account.id} value={account.id}>{account.bankName} - {account.name}{account.accountLast4 ? ` (••${account.accountLast4})` : ''}</option>)}
                      </select>
                    </label>
                  )}
                  <div className={`rounded-xl p-3 text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 ${returnSettlementValid ? 'bg-emerald-500/10 border border-emerald-500/30' : 'bg-rose-500/10 border border-rose-500/30'}`}>
                    <span className="text-neutral-300">إجمالي التسوية: <strong className="font-mono">{returnSettlementTotal.toLocaleString('en-US')} ج.م</strong></span>
                    <span className={returnSettlementValid ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                      {returnSettlementValid ? 'التوزيع متوازن وجاهز للحفظ' : `المتبقي للتوزيع: ${(returnCalculation.totalReturnAmount - returnSettlementTotal).toLocaleString('en-US')} ج.م أو راجع المبالغ والحساب البنكي`}
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-neutral-400 block mb-1">سبب إرجاع البضاعة للتاجر:</label>
                  <select
                    value={returnReason}
                    onChange={(e) => setReturnReason(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl bg-surface-1 border border-neutral-700 text-xs text-white focus:outline-none focus:border-rose-400"
                  >
                    <option value="بضاعة معيبة / تلف مصنعي">بضاعة معيبة / تلف مصنعي</option>
                    <option value="غير مطابقة للمواصفات أو الطلبية">غير مطابقة للمواصفات أو الطلبية</option>
                    <option value="خطأ في سعر الشراء المسجل">خطأ في سعر الشراء المسجل</option>
                    <option value="فائض مخزون متفق على إرجاعه">فائض مخزون متفق على إرجاعه للتاجر</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-neutral-400 block mb-1">ملاحظات إضافية / إذن الاسترجاع:</label>
                  <input
                    type="text"
                    value={returnNotes}
                    onChange={(e) => setReturnNotes(e.target.value)}
                    placeholder="رقم إذن الاسترجاع مع مندوب المورد..."
                    className="w-full h-9 px-3 rounded-xl bg-surface-1 border border-neutral-700 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-rose-400"
                  />
                </div>
              </div>

              <div className="p-3 sm:p-4 rounded-2xl bg-surface-1 border border-neutral-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <span className="text-xs text-neutral-400 block">إجمالي قيمة المرتجع المحسوم:</span>
                  <span className="text-2xl font-black text-rose-400 font-mono">
                    {returnCalculation.totalReturnAmount.toLocaleString('en-US')} ج.م
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={() => setReturnPurchaseInvoice(null)}
                    className="px-4 py-2.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-300 text-xs font-bold"
                  >
                    إلغاء
                  </button>

                  <button
                    type="submit"
                    disabled={returnCalculation.totalReturnAmount <= 0 || !returnSettlementValid}
                    className="w-full sm:w-auto justify-center px-4 sm:px-5 py-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-[#ffffff] text-xs font-black shadow-lg shadow-rose-600/30 flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>تأكيد المرتجع وتعديل الفاتورة وإعادة الجدولة</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {modalInvoice && (() => {
        const inv = modalInvoice;
        const returned = inv.returnedAmount || 0;
        const original = inv.originalGrandTotal ?? (inv.grandTotal + returned);
        const remaining = Math.max(0, inv.grandTotal - inv.amountPaid);
        const overpaid = Math.max(0, inv.amountPaid - inv.grandTotal);
        const totalQty = inv.items.reduce((s, it) => s + it.quantity, 0);
        const totalReturnedQty = inv.items.reduce((s, it) => s + (it.returnedQuantity || 0), 0);
        const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
        return (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-start sm:items-center justify-center p-2 sm:p-4 overflow-y-auto overscroll-contain"
          onClick={() => setSelectedInvoiceForModal(null)}
        >
          <div
            className="w-full max-w-3xl bg-surface-2 text-white rounded-3xl p-6 shadow-2xl border border-neutral-800 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-neutral-800">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-amber-400" />
                <h3 className="text-sm font-bold text-white">تفاصيل فاتورة المشتريات والتوريد</h3>
              </div>
              <button
                onClick={() => setSelectedInvoiceForModal(null)}
                className="w-8 h-8 rounded-full bg-neutral-800 hover:bg-neutral-700 flex items-center justify-center text-neutral-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-3 gap-3 text-xs bg-surface-1 p-3 rounded-2xl">
              <div>
                <span className="text-neutral-400 block">رقم الفاتورة:</span>
                <span className="font-mono font-bold text-white">{inv.invoiceNumber}</span>
              </div>
              <div>
                <span className="text-neutral-400 block">المورد:</span>
                <span className="font-bold text-amber-400">{inv.supplierName}</span>
              </div>
              <div>
                <span className="text-neutral-400 block">التاريخ والوقت:</span>
                <span className="font-mono text-neutral-300">{inv.date} · {inv.time}</span>
              </div>
              <div>
                <span className="text-neutral-400 block">رقم فاتورة المورد:</span>
                <span className="font-mono text-neutral-300">{inv.supplierInvoiceNumber || '—'}</span>
              </div>
              <div>
                <span className="text-neutral-400 block">طريقة الدفع:</span>
                <span className="text-neutral-300">{inv.paymentMethod}</span>
              </div>
              <div>
                <span className="text-neutral-400 block">المستلم:</span>
                <span className="text-neutral-300">{inv.receivedBy || '—'}</span>
              </div>
            </div>

            <div className="border border-neutral-800 rounded-2xl overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-surface-1 text-neutral-400 text-[11px]">
                  <tr>
                    <th className="p-2.5">#</th>
                    <th className="p-2.5">الصنف</th>
                    <th className="p-2.5 text-center">الكمية</th>
                    <th className="p-2.5 text-center">سعر الشراء</th>
                    <th className="p-2.5 text-center">القيمة</th>
                    <th className="p-2.5 text-center">المرتجع</th>
                    <th className="p-2.5 text-center">الصافي</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-800">
                  {inv.items.map((it, idx) => {
                    const rq = it.returnedQuantity || 0;
                    const lineValue = it.quantity * it.costPrice;
                    const lineReturn = rq * it.costPrice;
                    return (
                      <tr key={idx} className={rq >= it.quantity ? 'opacity-60' : ''}>
                        <td className="p-2.5 font-mono text-neutral-500">{idx + 1}</td>
                        <td className="p-2.5">
                          <span className="font-bold text-white block">{it.partName}</span>
                          <span className="text-[10px] font-mono text-neutral-500">{it.partNumber}</span>
                        </td>
                        <td className="p-2.5 text-center font-mono">{it.quantity}</td>
                        <td className="p-2.5 text-center font-mono text-amber-400">{fmt(it.costPrice)}</td>
                        <td className="p-2.5 text-center font-mono">{fmt(lineValue)}</td>
                        <td className="p-2.5 text-center font-mono text-rose-400">
                          {rq > 0 ? `-${rq} (-${fmt(lineReturn)})` : '—'}
                        </td>
                        <td className="p-2.5 text-center font-mono font-bold text-white">
                          {it.quantity - rq} · {fmt(lineValue - lineReturn)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="bg-surface-1 font-bold text-[11px]">
                  <tr>
                    <td colSpan={2} className="p-2.5 text-neutral-400">إجمالي القطع</td>
                    <td className="p-2.5 text-center font-mono">{totalQty}</td>
                    <td colSpan={2}></td>
                    <td className="p-2.5 text-center font-mono text-rose-400">{totalReturnedQty > 0 ? `-${totalReturnedQty}` : '—'}</td>
                    <td className="p-2.5 text-center font-mono text-white">{totalQty - totalReturnedQty}</td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <div className="p-3 bg-surface-1 rounded-2xl text-xs space-y-1.5">
              <div className="flex justify-between text-neutral-300">
                <span>مجموع الأصناف:</span>
                <span className="font-mono">{fmt(inv.subtotal)} ج.م</span>
              </div>
              {inv.discount > 0 && (
                <div className="flex justify-between text-rose-400">
                  <span>الخصم:</span>
                  <span className="font-mono">-{fmt(inv.discount)} ج.م</span>
                </div>
              )}
              {inv.tax > 0 && (
                <div className="flex justify-between text-neutral-300">
                  <span>الضريبة:</span>
                  <span className="font-mono">+{fmt(inv.tax)} ج.م</span>
                </div>
              )}
              <div className="flex justify-between font-bold text-white pt-1.5 border-t border-neutral-800">
                <span>إجمالي الفاتورة الأصلي:</span>
                <span className="font-mono">{fmt(original)} ج.م</span>
              </div>
              {returned > 0 && (
                <div className="flex justify-between font-bold text-rose-400">
                  <span>مرتجع للمورد:</span>
                  <span className="font-mono">-{fmt(returned)} ج.م</span>
                </div>
              )}
              <div className="flex justify-between text-sm font-black text-amber-400 pt-1.5 border-t border-neutral-800">
                <span>الصافي المستحق للمورد:</span>
                <span className="font-mono">{fmt(inv.grandTotal)} ج.م</span>
              </div>
              <div className="flex justify-between text-emerald-400">
                <span>المسدد:</span>
                <span className="font-mono">{fmt(inv.amountPaid)} ج.م</span>
              </div>
              {overpaid > 0 ? (
                <div className="flex justify-between font-bold text-emerald-400">
                  <span>زيادة مسددة (رصيد للمحل عند المورد):</span>
                  <span className="font-mono">{fmt(overpaid)} ج.م</span>
                </div>
              ) : (
                <div className={`flex justify-between font-bold ${remaining > 0 ? 'text-amber-400' : 'text-neutral-400'}`}>
                  <span>المتبقي على المحل:</span>
                  <span className="font-mono">{remaining > 0 ? `${fmt(remaining)} ج.م` : '0 (خالص)'}</span>
                </div>
              )}
              {inv.notes && <p className="text-neutral-400 pt-1.5 border-t border-neutral-800">ملاحظات: {inv.notes}</p>}
            </div>
          </div>
        </div>
        );
      })()}
    </div>
  );
};
