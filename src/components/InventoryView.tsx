import { BarcodeField } from './BarcodeField';
import { BarcodeMaker } from './BarcodeMaker';
import { makeInternalBarcode } from '../utils/barcodeManager';
import React, { useState, useMemo } from 'react';
import { 
  Search, 
  Plus, 
  Boxes, 
  AlertTriangle, 
  CheckCircle2, 
  Edit, 
  X, 
  ShoppingCart,
  Layers,
  ArrowUpDown,
  Edit3,
  DollarSign,
  Tag,
  Check,
  FileSpreadsheet,
  Car,
  Camera,
  Image as ImageIcon
} from 'lucide-react';
import { TrackingMode, TRACKING_LABEL } from '../utils/trackingLogic';
import { Trash2, Lock } from 'lucide-react';
import { verifyOwnerPassword, verifyOwnerPasswordOnline } from '../services/approvalService';
import { Employee, AutoPart, CarBrand, PartCategory, Invoice, PurchaseInvoice, SalesReturn, PurchaseReturn } from '../types/autoParts';
import { StockCardModal } from './StockCardModal';
import { ClipboardList, ScanBarcode as ScanBarcodeIcon } from 'lucide-react';
import { CAR_BRANDS, PART_CATEGORIES } from '../data/autoPartsData';
import { BrandBar } from './BrandBar';
import { DateRangeFilter } from './DateRangeFilter';
import { DateRange, EMPTY_DATE_RANGE, inDateRange, isDateRangeActive } from '../utils/dateRange';

interface InventoryViewProps {
  parts: AutoPart[];
  onAddNewPart: (newPart: AutoPart) => void;
  onUpdateStock: (partId: string, addedStock: number) => void;
  onUpdatePartPrices?: (partId: string, costPrice: number, salePrice: number, barcode?: string) => void;
  onUpdatePart?: (updatedPart: AutoPart) => void;
  ownerLicenseKey?: string;
  employees?: Employee[];
  onDeletePart?: (partId: string, approvedBy: string) => void;
  carBrands?: string[];
  onAddBrand?: (brand: string) => void;
  onRemoveBrand?: (brand: string) => void;
  onQuickSalePart: (part: AutoPart) => void;
  invoices?: Invoice[];
  purchaseInvoices?: PurchaseInvoice[];
  salesReturns?: SalesReturn[];
  purchaseReturns?: PurchaseReturn[];
  onOpenInventoryErrors?: () => void;
  onOpenBarcodeStocktake?: () => void;
  onOpenCarModels?: () => void;
  onOpenPhotoSharing?: () => void;
  onOpenExcelModal?: () => void;
  isAddModalOpenInitially?: boolean;
}

export const InventoryView: React.FC<InventoryViewProps> = ({
  parts,
  onAddNewPart,
  onUpdateStock,
  onUpdatePartPrices,
  onUpdatePart,
  ownerLicenseKey = '',
  employees = [],
  onDeletePart,
  carBrands = CAR_BRANDS,
  onAddBrand,
  onRemoveBrand,
  onQuickSalePart,
  invoices = [],
  purchaseInvoices = [],
  salesReturns = [],
  purchaseReturns = [],
  onOpenInventoryErrors,
  onOpenBarcodeStocktake,
  onOpenCarModels,
  onOpenPhotoSharing,
  onOpenExcelModal,
  isAddModalOpenInitially = false,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [showBarcodeMaker, setShowBarcodeMaker] = useState(false);
  // حذف صنف: لا يتم إلا بعد إدخال باسورد المدير
  const [deletePart, setDeletePart] = useState<AutoPart | null>(null);
  const [deletePass, setDeletePass] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const closeDelete = () => { setDeletePart(null); setDeletePass(''); setDeleteError(''); setDeleteBusy(false); };
  const confirmDelete = async () => {
    if (!deletePart || !onDeletePart || deleteBusy) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      const mgr = await verifyOwnerPassword(employees, deletePass);
      if (!mgr) { setDeleteError('باسورد المدير غير صحيح. لم يتم حذف الصنف.'); setDeleteBusy(false); return; }
      onDeletePart(deletePart.id, mgr.name);
      closeDelete();
    } catch {
      setDeleteError('تعذر التحقق من الباسورد. حاول مرة أخرى.');
      setDeleteBusy(false);
    }
  };
  const deleteLinkedDocs = useMemo(() => {
    if (!deletePart) return { sales: 0, purchases: 0 };
    const match = (it: { partId?: string; partNumber: string }) => it.partId ? it.partId === deletePart.id : it.partNumber === deletePart.partNumber;
    return {
      sales: invoices.filter(inv => (inv.items || []).some(match)).length,
      purchases: purchaseInvoices.filter(pi => (pi.items || []).some(match)).length,
    };
  }, [deletePart, invoices, purchaseInvoices]);
  const [stockCardPart, setStockCardPart] = useState<AutoPart | null>(null);
  const [selectedBrand, setSelectedBrand] = useState<CarBrand>('شامل');
  const [selectedCategory, setSelectedCategory] = useState<string>('الكل');
  const [stockStatusFilter, setStockStatusFilter] = useState<'all' | 'low' | 'out'>('all');
  const [dateRange, setDateRange] = useState<DateRange>(EMPTY_DATE_RANGE);

  const [showAddModal, setShowAddModal] = useState(isAddModalOpenInitially);
  const [restockPart, setRestockPart] = useState<AutoPart | null>(null);
  const [restockAmount, setRestockAmount] = useState<number>(10);

  const [editPricePart, setEditPricePart] = useState<AutoPart | null>(null);
  const [editCostPrice, setEditCostPrice] = useState<number>(0);
  const [editSalePrice, setEditSalePrice] = useState<number>(0);
  const [editBarcode, setEditBarcode] = useState<string>('');
  const [editName, setEditName] = useState('');
  const [editPartNumber, setEditPartNumber] = useState('');
  const [editMinAlertStock, setEditMinAlertStock] = useState(0);
  const [editIsScreenOrDisplay, setEditIsScreenOrDisplay] = useState(false);
  const [editBrand, setEditBrand] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editCompatibleModels, setEditCompatibleModels] = useState('');
  const [editOrigin, setEditOrigin] = useState('');
  const [editShelfLocation, setEditShelfLocation] = useState('');
  const [editUnit, setEditUnit] = useState('');
  const [editSupplierBarcode, setEditSupplierBarcode] = useState('');
  const [editOwnerPassword, setEditOwnerPassword] = useState('');
  const [editError, setEditError] = useState('');
  const [editBusy, setEditBusy] = useState(false);

  const [partNumberMode, setPartNumberMode] = useState<'auto' | 'manual'>('auto');

  const [newPartForm, setNewPartForm] = useState<Partial<AutoPart>>({
    partNumber: '',
    name: '',
    brand: 'تويوتا',
    compatibleModels: '',
    category: 'فرامل ومكابح',
    origin: 'أصلي وكالة OEM',
    shelfLocation: 'رف A-01',
    costPrice: 200,
    salePrice: 320,
    stockQuantity: 10,
    minAlertStock: 3,
    unit: 'طقم',
  });

  const brandCounts = useMemo(() => {
    const m: Record<string, number> = {};
    parts.forEach((p) => { m[p.brand] = (m[p.brand] || 0) + 1; });
    return m;
  }, [parts]);

  // MALVIA-managed SKU sequence. Existing OEM/SKU values are preserved; only MAL-###### is auto-incremented.
  const suggestedPartNumber = useMemo(() => {
    const last = parts.reduce((max, part) => {
      const match = /^MAL-(\d+)$/i.exec(String(part.partNumber || '').trim());
      return match ? Math.max(max, Number(match[1]) || 0) : max;
    }, 0);
    return 'MAL-' + String(last + 1).padStart(6, '0');
  }, [parts]);

  const filteredParts = useMemo(() => {
    return parts.filter((part) => {
      if (selectedBrand !== 'شامل' && part.brand !== selectedBrand) return false;
      if (selectedCategory !== 'الكل' && part.category !== selectedCategory) return false;
      if (stockStatusFilter === 'low' && part.stockQuantity > part.minAlertStock) return false;
      if (stockStatusFilter === 'out' && part.stockQuantity > 0) return false;
      // فلتر التاريخ: بتاريخ آخر حركة على الصنف (توريد/بيع/تعديل) وإلا تاريخ إضافته
      if (!inDateRange(part.updatedAt || part.createdAt, dateRange)) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        return (
          part.partNumber.toLowerCase().includes(q) ||
          (part.barcode || '').toLowerCase().includes(q) ||
          (part.internalBarcode || '').toLowerCase().includes(q) ||
          (part.supplierBarcode || '').toLowerCase().includes(q) ||
          part.name.includes(q) ||
          part.compatibleModels.includes(q) ||
          part.shelfLocation.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [parts, selectedBrand, selectedCategory, stockStatusFilter, searchQuery, dateRange]);

  const undatedPartsCount = useMemo(
    () => parts.filter(p => !p.updatedAt && !p.createdAt).length,
    [parts]
  );

  const handleSaveNewPart = (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedPartNumber = partNumberMode === 'auto' ? suggestedPartNumber : String(newPartForm.partNumber || '').trim();
    if (!resolvedPartNumber || !newPartForm.name) return;
    if (parts.some(part => part.partNumber.trim().toLowerCase() === resolvedPartNumber.toLowerCase())) {
      window.alert('رقم الصنف مستخدم بالفعل. اختر رقمًا آخر أو استخدم الترقيم التلقائي.');
      return;
    }

    const generatedInternalBarcode = makeInternalBarcode(parts.flatMap(p => [p.barcode, p.internalBarcode, p.supplierBarcode].filter(Boolean) as string[]));
    const part: AutoPart = {
      id: `p-${Date.now()}`,
      partNumber: resolvedPartNumber,
      name: newPartForm.name.trim(),
      brand: newPartForm.brand as CarBrand,
      compatibleModels: newPartForm.compatibleModels || 'عام',
      category: newPartForm.category as PartCategory,
      origin: newPartForm.origin as any,
      shelfLocation: newPartForm.shelfLocation || 'مستودع رئيسي',
      costPrice: Number(newPartForm.costPrice) || 0,
      salePrice: Number(newPartForm.salePrice) || 0,
      stockQuantity: Number.isFinite(Number(newPartForm.stockQuantity)) ? Number(newPartForm.stockQuantity) : 0,
      minAlertStock: Number.isFinite(Number(newPartForm.minAlertStock)) ? Number(newPartForm.minAlertStock) : 2,
      unit: newPartForm.unit || 'طقم',
      barcode: newPartForm.barcode?.trim() || generatedInternalBarcode,
      internalBarcode: generatedInternalBarcode,
      supplierBarcode: newPartForm.supplierBarcode?.trim() || undefined,
      ...(newPartForm.tracking && newPartForm.tracking !== 'none' ? { tracking: newPartForm.tracking } : {}),
    };

    onAddNewPart(part);
    setShowAddModal(false);
    setPartNumberMode('auto');
    setNewPartForm({
      partNumber: '',
      name: '',
      brand: 'تويوتا',
      compatibleModels: '',
      category: 'فرامل ومكابح',
      origin: 'أصلي وكالة OEM',
      shelfLocation: 'رف A-01',
      costPrice: 200,
      salePrice: 320,
      stockQuantity: 10,
      minAlertStock: 3,
      unit: 'طقم',
      barcode: '',
      supplierBarcode: '',
      tracking: 'none',
    });
  };

  const handleConfirmRestock = () => {
    if (!restockPart) return;
    onUpdateStock(restockPart.id, restockAmount);
    setRestockPart(null);
  };

  const handleConfirmEditPrices = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editPricePart || editBusy) return;
    setEditBusy(true);
    setEditError('');
    if (!editName.trim()) { setEditError('اسم الصنف مطلوب.'); setEditBusy(false); return; }
    if (!editPartNumber.trim()) { setEditError('رقم الصنف / كود OEM مطلوب.'); setEditBusy(false); return; }
    if (!Number.isFinite(editMinAlertStock) || editMinAlertStock < 0) { setEditError('حد التنبيه يجب أن يكون صفراً أو أكبر.'); setEditBusy(false); return; }
    const duplicatePartNumber = parts.some(p => p.id !== editPricePart.id && p.partNumber.trim().toLowerCase() === editPartNumber.trim().toLowerCase());
    if (duplicatePartNumber) { setEditError('رقم الصنف مستخدم بالفعل لصنف آخر.'); setEditBusy(false); return; }
    const newBarcode = editBarcode.trim();
    if (newBarcode && parts.some(p => p.id !== editPricePart.id && [p.barcode, p.internalBarcode, ...(p.extraBarcodes || []).map(b => b.value)].some(code => code?.trim() === newBarcode))) { setEditError('الباركود مستخدم بالفعل لصنف آخر.'); setEditBusy(false); return; }
    if (!Number.isFinite(editCostPrice) || editCostPrice < 0 || !Number.isFinite(editSalePrice) || editSalePrice < 0) { setEditError('راجع الأسعار؛ يجب أن تكون أرقاماً صحيحة غير سالبة.'); setEditBusy(false); return; }
    try {
      const approved = await verifyOwnerPasswordOnline(ownerLicenseKey, editOwnerPassword);
      if (!approved) { setEditError('تعذر اعتماد كلمة مرور المالك من الخادم. تأكد من الاتصال والجلسة وكلمة المرور. لم يتم حفظ أي تعديل.'); setEditBusy(false); return; }
    } catch { setEditError('تعذر التحقق من كلمة مرور المالك. حاول مرة أخرى.'); setEditBusy(false); return; }
    const updated: AutoPart = {
      ...editPricePart,
      name: editName.trim(),
      partNumber: editPartNumber.trim(),
      minAlertStock: editMinAlertStock,
      isScreenOrDisplay: editIsScreenOrDisplay,
      brand: editBrand as CarBrand,
      category: editCategory as PartCategory,
      compatibleModels: editCompatibleModels.trim(),
      origin: editOrigin.trim(),
      shelfLocation: editShelfLocation.trim(),
      unit: editUnit.trim() || editPricePart.unit,
      costPrice: editCostPrice,
      salePrice: editSalePrice,
      barcode: editBarcode.trim() || undefined,
      internalBarcode: editBarcode.trim() || undefined,
      supplierBarcode: editSupplierBarcode.trim() || undefined,
    };
    if (onUpdatePart) onUpdatePart(updated);
    else if (onUpdatePartPrices) onUpdatePartPrices(editPricePart.id, editCostPrice, editSalePrice, editBarcode.trim());
    setEditPricePart(null);
    setEditOwnerPassword('');
    setEditBusy(false);
  };

  return (
    <div className="space-y-3 sm:space-y-5 pb-12 min-w-0">
      {/* Top Header */}
      <div className="p-3 sm:p-5 rounded-2xl sm:rounded-3xl bg-surface-2 border border-neutral-800 shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4">
        <div>
          <div className="flex items-center gap-2 text-amber-400 text-xs font-bold uppercase mb-1">
            <Boxes className="w-4 h-4" />
            <span>إدارة المخزون والمحل</span>
          </div>
          <h2 className="text-base sm:text-xl font-black text-white leading-6">قطع الغيار، الأسعار، وأماكن الرفوف</h2>
          <p className="text-xs text-neutral-400 mt-1">
            متاح تعديل أسعار الشراء والبيع مباشرة، تتبع كميات المستودع وتنبيهات النواقص
          </p>
        </div>

        {/* Feature Shortcut Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          {onOpenExcelModal && (
            <button
              onClick={onOpenExcelModal}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-700 hover:border-emerald-500 text-emerald-400 text-xs font-bold transition-all shadow-sm"
              title="استيراد وتصدير شيتات إكسيل"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>إكسيل (استيراد/تصدير)</span>
            </button>
          )}

          {onOpenCarModels && (
            <button
              onClick={onOpenCarModels}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-700 hover:border-amber-500 text-amber-300 text-xs font-bold transition-all shadow-sm"
              title="إضافة أو حذف موديل السيارة"
            >
              <Car className="w-4 h-4" />
              <span>موديلات السيارات</span>
            </button>
          )}



          <button
            type="button"
            onClick={() => setShowBarcodeMaker(true)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-xs font-bold transition-all shadow-sm"
            title="إنشاء وطباعة ملصقات الباركود"
          >
            <ScanBarcodeIcon className="w-4 h-4" />
            <span>صانع الباركود</span>
          </button>

          {onOpenBarcodeStocktake && (
            <button
              onClick={onOpenBarcodeStocktake}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-xs font-bold transition-all shadow-sm"
              title="جرد المخزون بمسح باركود القطع"
            >
              <ScanBarcodeIcon className="w-4 h-4 text-amber-400" />
              <span>جرد بالباركود</span>
            </button>
          )}

          {onOpenInventoryErrors && (
            <button
              onClick={onOpenInventoryErrors}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 text-xs font-bold transition-all shadow-sm"
              title="تسجيل وتصحيح أخطاء وفروقات الجرد"
            >
              <AlertTriangle className="w-4 h-4 text-rose-400" />
              <span>أخطاء وفروقات المخزون</span>
            </button>
          )}

          {onOpenPhotoSharing && (
            <button
              onClick={onOpenPhotoSharing}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-700 hover:border-amber-500 text-amber-300 text-xs font-bold transition-all shadow-sm"
              title="مساحة مشاركة صور القطع على واتساب"
            >
              <Camera className="w-4 h-4 text-amber-400" />
              <span>مشاركة الصور</span>
            </button>
          )}

          <button
            onClick={() => { setPartNumberMode('auto'); setShowAddModal(true); }}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-neutral-950 font-black text-xs shadow-lg shadow-amber-500/20 active:scale-95 transition-all w-fit"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة قطعة جديدة للمخزن</span>
          </button>
        </div>
      </div>

      {/* Filter and Search Controls */}
      <div className="p-4 rounded-2xl bg-surface-2 border border-neutral-800 space-y-3">
        <div className="flex flex-col sm:flex-row items-center gap-3">
          <div className="relative flex-grow w-full">
            <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث باسم القطعة أو رقم OEM أو موقع الرف..."
              className="w-full h-11 pr-10 pl-4 rounded-xl bg-surface-1 border border-neutral-700 text-white placeholder-neutral-500 text-xs focus:outline-none focus:border-amber-400"
            />
          </div>


          <DateRangeFilter value={dateRange} onChange={setDateRange} />

          <select
            value={stockStatusFilter}
            onChange={(e) => setStockStatusFilter(e.target.value as any)}
            className="bg-surface-1 border border-neutral-700 text-neutral-200 text-xs rounded-xl px-3 h-11 focus:outline-none focus:border-amber-400 w-full sm:w-auto"
          >
            <option value="all">كافة الكميات</option>
            <option value="low">أوشكت على النفاد (حرج)</option>
            <option value="out">المنتهية تماماً (0 قطع)</option>
          </select>
        </div>

        {isDateRangeActive(dateRange) && (
          <p className="text-[11px] text-neutral-400">
            الفلتر بتاريخ آخر حركة على الصنف (إضافة / توريد / بيع / تعديل رصيد).
            {undatedPartsCount > 0 && ` ${undatedPartsCount} صنف قديم بلا تاريخ حركة لا يظهر مع الفلتر حتى تتم عليه أول حركة.`}
          </p>
        )}

        <BrandBar
          brands={carBrands}
          selected={selectedBrand}
          onSelect={setSelectedBrand}
          onAddBrand={onAddBrand}
          onRemoveBrand={onRemoveBrand}
          countByBrand={brandCounts}
        />
      </div>

      {/* Mobile inventory cards: readable without a wide desktop table */}
      <section className="md:hidden space-y-2" aria-label="قائمة أصناف المخزون">
        <div className="flex items-center justify-between px-1 text-[11px] text-neutral-400">
          <span>الأصناف الظاهرة</span>
          <strong className="text-amber-300 tabular-nums">{filteredParts.length} صنف</strong>
        </div>
        {filteredParts.length === 0 ? (
          <div className="rounded-2xl border border-neutral-800 bg-surface-2 p-6 text-center text-sm text-neutral-400">
            لا توجد أصناف تطابق معايير البحث أو الفلاتر الحالية.
          </div>
        ) : filteredParts.map((part) => {
          const isLow = part.stockQuantity <= part.minAlertStock;
          const isOut = part.stockQuantity <= 0;
          return (
            <article key={part.id} className="min-w-0 rounded-2xl border border-neutral-800 bg-surface-2 p-3 shadow-lg">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-black text-white leading-6 break-words">{part.name}</p>
                  <p className="mt-0.5 text-[11px] font-mono text-amber-300 break-all">{part.partNumber}</p>
                  <p className="mt-1 text-[11px] text-neutral-400">{part.brand} · {part.origin}</p>
                </div>
                <span className={`shrink-0 rounded-lg border px-2 py-1 text-[11px] font-bold ${isOut ? 'border-rose-500/40 bg-rose-500/10 text-rose-300' : isLow ? 'border-amber-500/40 bg-amber-500/10 text-amber-300' : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'}`}>
                  {part.stockQuantity} {part.unit}
                </span>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
                <div className="rounded-xl bg-surface-1 p-2 min-w-0">
                  <span className="block text-neutral-500">سعر البيع</span>
                  <strong className="text-white">{part.salePrice.toLocaleString('en-US')} ج.م</strong>
                </div>
                <div className="rounded-xl bg-surface-1 p-2 min-w-0">
                  <span className="block text-neutral-500">سعر الشراء</span>
                  <strong className="text-neutral-200">{part.costPrice.toLocaleString('en-US')} ج.م</strong>
                </div>
                <div className="col-span-2 rounded-xl bg-surface-1 p-2 min-w-0">
                  <span className="text-neutral-500">مكان الرف: </span>
                  <strong className="text-neutral-200 break-words">{part.shelfLocation || '—'}</strong>
                </div>
                <div className="col-span-2 rounded-xl bg-surface-1 p-2 min-w-0">
                  <span className="text-neutral-500">السيارات المتوافقة: </span>
                  <span className="text-neutral-300 break-words">{part.compatibleModels || '—'}</span>
                </div>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button type="button" onClick={() => setStockCardPart(part)} className="min-h-10 rounded-xl bg-neutral-800 px-2 text-[11px] font-bold text-sky-300">كارت الصنف</button>
                <button type="button" onClick={() => onQuickSalePart(part)} disabled={isOut} className="min-h-10 rounded-xl bg-amber-500 px-2 text-[11px] font-black text-slate-950 disabled:opacity-40">بيع</button>
                <button type="button" onClick={() => setRestockPart(part)} className="min-h-10 rounded-xl bg-neutral-800 px-2 text-[11px] font-bold text-white">توريد كمية</button>
                <button type="button" onClick={() => {
                  setEditPricePart(part);
                  setEditCostPrice(part.costPrice);
                  setEditSalePrice(part.salePrice);
                  setEditBarcode(part.barcode || '');
                  setEditName(part.name || '');
                  setEditPartNumber(part.partNumber || '');
                  setEditMinAlertStock(Number(part.minAlertStock || 0));
                  setEditIsScreenOrDisplay(Boolean(part.isScreenOrDisplay));
                  setEditBrand(part.brand || '');
                  setEditCategory(part.category || '');
                  setEditCompatibleModels(part.compatibleModels || '');
                  setEditOrigin(part.origin || '');
                  setEditShelfLocation(part.shelfLocation || '');
                  setEditUnit(part.unit || '');
                  setEditSupplierBarcode(part.supplierBarcode || '');
                  setEditOwnerPassword('');
                  setEditError('');
                }} className="min-h-10 rounded-xl bg-sky-500/15 px-2 text-[11px] font-bold text-sky-300">تعديل الصنف</button>
                {onDeletePart && <button type="button" onClick={() => { setDeletePart(part); setDeletePass(''); setDeleteError(''); }} className="col-span-2 min-h-10 rounded-xl border border-rose-500/30 bg-rose-500/10 px-2 text-[11px] font-bold text-rose-300">حذف الصنف</button>}
              </div>
            </article>
          );
        })}
      </section>

      {/* Desktop inventory table */}
      <div className="hidden md:block rounded-3xl bg-surface-2 border border-neutral-800 overflow-hidden shadow-xl">
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs text-neutral-300">
            <thead className="bg-surface-1 text-neutral-400 text-[11px] uppercase border-b border-neutral-800">
              <tr>
                <th className="p-3.5">رقم القطعة (OEM)</th>
                <th className="p-3.5">اسم القطعة</th>
                <th className="p-3.5">السيارات المتوافقة</th>
                <th className="p-3.5">مكان الرف</th>
                <th className="p-3.5">أسعار القطعة (بيع / شراء)</th>
                <th className="p-3.5">الكمية المتوفرة</th>
                <th className="p-3.5 text-center">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-800/80">
              {filteredParts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-neutral-500">
                    لا توجد أصناف تطابق معايير البحث
                  </td>
                </tr>
              ) : (
                filteredParts.map((part) => {
                  const isLow = part.stockQuantity <= part.minAlertStock;
                  const isOut = part.stockQuantity <= 0;

                  return (
                    <tr key={part.id} className="hover:bg-surface-3 transition-colors">
                      <td className="p-3.5">
                        <span className="font-mono font-bold text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">
                          {part.partNumber}
                        </span>
                      </td>

                      <td className="p-3.5">
                        <div className="font-bold text-white flex items-center gap-1.5">
                          <span>{part.name}</span>
                        </div>
                        <div className="text-[10px] text-neutral-400 mt-0.5">
                          {part.brand} · {part.origin}
                        </div>
                      </td>

                      <td className="p-3.5 max-w-[200px] text-neutral-300">
                        {part.compatibleModels}
                      </td>

                      <td className="p-3.5 font-mono text-neutral-200">
                        {part.shelfLocation}
                      </td>

                      <td className="p-3.5">
                        <div className="flex items-center gap-2">
                          <div>
                            <div className="font-black text-white font-mono text-xs">
                              بيع: {part.salePrice.toLocaleString('en-US')} <span className="text-[10px] text-amber-400">ج.م</span>
                            </div>
                            <div className="text-[10px] text-neutral-400 font-mono">
                              شراء: {part.costPrice.toLocaleString('en-US')} ج.م
                            </div>
                          </div>

                          <button
                            onClick={() => {
                              setEditPricePart(part);
                              setEditCostPrice(part.costPrice);
                              setEditSalePrice(part.salePrice);
                              setEditBarcode(part.barcode || '');
                              setEditName(part.name || '');
                              setEditPartNumber(part.partNumber || '');
                              setEditMinAlertStock(Number(part.minAlertStock || 0));
                              setEditIsScreenOrDisplay(Boolean(part.isScreenOrDisplay));
                              setEditBrand(part.brand || '');
                              setEditCategory(part.category || '');
                              setEditCompatibleModels(part.compatibleModels || '');
                              setEditOrigin(part.origin || '');
                              setEditShelfLocation(part.shelfLocation || '');
                              setEditUnit(part.unit || '');
                              setEditSupplierBarcode(part.supplierBarcode || '');
                              setEditOwnerPassword('');
                              setEditError('');
                            }}
                            className="p-1 rounded bg-neutral-800 hover:bg-neutral-700 text-neutral-300 hover:text-amber-400"
                            title="تعديل بيانات الصنف وأسعاره"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>

                      <td className="p-3.5">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold font-mono ${
                            isOut
                              ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                              : isLow
                              ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                              : 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                          }`}
                        >
                          {isLow && <AlertTriangle className="w-3 h-3" />}
                          <span>{part.stockQuantity} {part.unit}</span>
                        </span>
                      </td>

                      <td className="p-3.5 text-center">
                        <div className="flex flex-wrap items-center justify-center gap-1.5 min-w-[190px]">
                          <button
                            onClick={() => setStockCardPart(part)}
                            className="inline-flex min-h-9 items-center gap-1.5 px-2 py-2 rounded-lg bg-neutral-800 hover:bg-sky-500 hover:text-neutral-950 text-sky-300 transition-colors text-[10px] font-bold whitespace-nowrap"
                            title="كارت الصنف (حركة الصنف)"
                            aria-label="كارت الصنف وحركة الصنف"
                          >
                            <ClipboardList className="w-3.5 h-3.5 shrink-0" /><span>كارت الصنف</span>
                          </button>

                          <button
                            onClick={() => onQuickSalePart(part)}
                            disabled={isOut}
                            className="inline-flex min-h-9 items-center gap-1.5 px-2 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-neutral-950 font-bold disabled:opacity-30 disabled:cursor-not-allowed text-[10px] whitespace-nowrap"
                            aria-label="إضافة الصنف للفاتورة"
                            title="إضافة للفاتورة"
                          >
                            <ShoppingCart className="w-3.5 h-3.5 shrink-0" /><span>بيع</span>
                          </button>

                          <button
                            onClick={() => setRestockPart(part)}
                            className="inline-flex min-h-9 items-center gap-1.5 px-2 py-2 rounded-lg bg-surface-3 hover:bg-surface-4 text-neutral-200 text-[10px] font-bold whitespace-nowrap"
                            aria-label="توريد أو تزويد كمية"
                            title="توريد / تزويد كمية"
                          >
                            <Plus className="w-3.5 h-3.5 shrink-0" /><span>توريد</span>
                          </button>

                          {onDeletePart && (
                            <button
                              onClick={() => { setDeletePart(part); setDeletePass(''); setDeleteError(''); }}
                              className="inline-flex min-h-9 items-center gap-1.5 px-2 py-2 rounded-lg bg-rose-500/10 hover:bg-rose-500 text-rose-400 hover:text-white border border-rose-500/30 transition-colors text-[10px] font-bold whitespace-nowrap"
                              aria-label="حذف الصنف"
                              title="حذف الصنف (يتطلب باسورد المدير)"
                            >
                              <Trash2 className="w-3.5 h-3.5 shrink-0" /><span>حذف</span>
                            </button>
                          )}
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

      {deletePart && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-start sm:items-center justify-center overflow-y-auto overscroll-contain p-3 sm:p-6" onClick={closeDelete}>
          <div className="w-full max-w-sm rounded-3xl bg-surface-2 border border-rose-500/30 p-5 text-white shadow-2xl space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between pb-3 border-b border-neutral-800">
              <div className="flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-rose-400" />
                <h3 className="text-sm font-bold text-white">حذف صنف من المخزن</h3>
              </div>
              <button onClick={closeDelete} className="text-neutral-400 hover:text-white"><X className="w-4 h-4" /></button>
            </div>
            <div className="text-xs leading-relaxed text-neutral-300">
              سيتم حذف <strong className="text-white">{deletePart.name}</strong> ({deletePart.partNumber}) نهائياً، ورصيده الحالي {deletePart.stockQuantity} {deletePart.unit}.
              {(deleteLinkedDocs.sales + deleteLinkedDocs.purchases) > 0 && (
                <div className="mt-2 p-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 font-bold">
                  الصنف مذكور في {deleteLinkedDocs.sales} فاتورة بيع و{deleteLinkedDocs.purchases} فاتورة شراء. الفواتير القديمة ستبقى كما هي، لكن لن يظهر الصنف في المخزن.
                </div>
              )}
            </div>
            <div>
              <label className="text-[11px] font-bold text-neutral-400 flex items-center gap-1 mb-1.5"><Lock className="w-3 h-3" /> باسورد المدير</label>
              <input
                type="password"
                autoFocus
                value={deletePass}
                onChange={(e) => { setDeletePass(e.target.value); setDeleteError(''); }}
                onKeyDown={(e) => { if (e.key === 'Enter') void confirmDelete(); }}
                placeholder="أدخل باسورد المدير للتأكيد"
                className="w-full h-10 px-3 rounded-xl bg-surface-1 border border-neutral-700 text-sm text-white focus:outline-none focus:border-rose-400"
              />
              {deleteError && <p className="text-xs font-bold text-rose-400 mt-1.5">{deleteError}</p>}
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => void confirmDelete()}
                disabled={!deletePass.trim() || deleteBusy}
                className="flex-1 h-10 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-black disabled:opacity-40"
              >
                {deleteBusy ? 'جاري التحقق...' : 'تأكيد الحذف'}
              </button>
              <button onClick={closeDelete} className="px-4 h-10 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-sm font-bold text-neutral-200">إلغاء</button>
            </div>
          </div>
        </div>
      )}

      {editPricePart && (
        <div 
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setEditPricePart(null)}
        >
          <div 
            className="w-full max-w-3xl max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-3rem)] overflow-y-auto overscroll-contain rounded-2xl sm:rounded-3xl bg-surface-2 border border-neutral-800 p-4 sm:p-6 text-white shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-neutral-800">
              <div className="flex items-center gap-2">
                <Edit3 className="w-4 h-4 text-amber-400" />
                <h3 className="text-sm font-bold text-white">تعديل بيانات الصنف وأسعاره</h3>
              </div>
              <button onClick={() => setEditPricePart(null)} className="text-neutral-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <p className="text-xs font-bold text-white">{editPricePart.name}</p>
              <span className="font-mono text-[11px] text-amber-400">{editPricePart.partNumber}</span>
            </div>

            <form onSubmit={handleConfirmEditPrices} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-neutral-300 font-bold block mb-1">رقم الصنف / OEM / SKU *</label>
                  <input value={editPartNumber} onChange={e => setEditPartNumber(e.target.value)} required maxLength={100} className="w-full h-10 px-3 rounded-xl bg-surface-1 border border-neutral-700 text-white text-sm font-mono focus:border-amber-400 focus:outline-none" />
                </div>
                <div>
                  <label className="text-neutral-300 font-bold block mb-1">حد التنبيه عند انخفاض المخزون</label>
                  <input type="number" min="0" step="1" value={editMinAlertStock} onChange={e => setEditMinAlertStock(Number(e.target.value))} className="w-full h-10 px-3 rounded-xl bg-surface-1 border border-neutral-700 text-white text-sm focus:border-amber-400 focus:outline-none" />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-neutral-300 font-bold block mb-1">اسم الصنف *</label>
                  <input value={editName} onChange={e => setEditName(e.target.value)} required maxLength={180} className="w-full h-10 px-3 rounded-xl bg-surface-1 border border-neutral-700 text-white text-sm focus:border-amber-400 focus:outline-none" />
                </div>
                <div>
                  <label className="text-neutral-300 font-bold block mb-1">ماركة السيارة</label>
                  <select value={editBrand} onChange={e => setEditBrand(e.target.value)} className="w-full h-10 px-3 rounded-xl bg-surface-1 border border-neutral-700 text-white text-sm focus:border-amber-400 focus:outline-none">
                    {[...new Set([editBrand, ...carBrands].filter(Boolean))].map(brand => <option key={brand} value={brand}>{brand}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-neutral-300 font-bold block mb-1">التصنيف</label>
                  <select value={editCategory} onChange={e => setEditCategory(e.target.value)} className="w-full h-10 px-3 rounded-xl bg-surface-1 border border-neutral-700 text-white text-sm focus:border-amber-400 focus:outline-none">
                    {[...new Set([editCategory, ...PART_CATEGORIES].filter(Boolean))].map(category => <option key={category} value={category}>{category}</option>)}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="text-neutral-300 font-bold block mb-1">موديلات السيارات المتوافقة</label>
                  <input value={editCompatibleModels} onChange={e => setEditCompatibleModels(e.target.value)} maxLength={300} className="w-full h-10 px-3 rounded-xl bg-surface-1 border border-neutral-700 text-white text-sm focus:border-amber-400 focus:outline-none" />
                </div>
                <div>
                  <label className="text-neutral-300 font-bold block mb-1">المنشأ / النوع</label>
                  <input value={editOrigin} onChange={e => setEditOrigin(e.target.value)} maxLength={100} className="w-full h-10 px-3 rounded-xl bg-surface-1 border border-neutral-700 text-white text-sm focus:border-amber-400 focus:outline-none" />
                </div>
                <div>
                  <label className="text-neutral-300 font-bold block mb-1">مكان التخزين</label>
                  <input value={editShelfLocation} onChange={e => setEditShelfLocation(e.target.value)} maxLength={80} className="w-full h-10 px-3 rounded-xl bg-surface-1 border border-neutral-700 text-white text-sm focus:border-amber-400 focus:outline-none" />
                </div>
                <div>
                  <label className="text-neutral-300 font-bold block mb-1">وحدة القياس</label>
                  <input value={editUnit} onChange={e => setEditUnit(e.target.value)} maxLength={30} className="w-full h-10 px-3 rounded-xl bg-surface-1 border border-neutral-700 text-white text-sm focus:border-amber-400 focus:outline-none" />
                </div>
                <div>
                  <label className="text-neutral-300 font-bold block mb-1">باركود المورد</label>
                  <input value={editSupplierBarcode} onChange={e => setEditSupplierBarcode(e.target.value)} maxLength={100} className="w-full h-10 px-3 rounded-xl bg-surface-1 border border-neutral-700 text-white text-sm focus:border-amber-400 focus:outline-none" />
                </div>
              </div>
              <label className="flex items-center gap-2 p-3 rounded-xl bg-surface-1 border border-neutral-800 text-neutral-200">
                <input type="checkbox" checked={editIsScreenOrDisplay} onChange={e => setEditIsScreenOrDisplay(e.target.checked)} className="accent-amber-500" />
                <span>الصنف شاشة أو تابلوه</span>
              </label>
              <div className="border-t border-neutral-800 pt-3">
                <p className="text-amber-300 font-bold mb-2">الأسعار والباركود</p>
              </div>
              <div>
                <label className="text-neutral-300 font-bold block mb-1">
                  سعر الشراء / التكلفة من التاجر (ج.م) *
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={editCostPrice}
                  onChange={(e) => setEditCostPrice(Number(e.target.value))}
                  className="w-full h-9 px-3 rounded-xl bg-surface-1 border border-neutral-700 text-white font-mono text-sm font-bold focus:border-amber-400 focus:outline-none"
                />
              </div>

              <div>
                <label className="text-neutral-300 font-bold block mb-1">
                  سعر البيع قطاعي / بالمحل (ج.م) *
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={editSalePrice}
                  onChange={(e) => setEditSalePrice(Number(e.target.value))}
                  className="w-full h-9 px-3 rounded-xl bg-surface-1 border border-neutral-700 text-amber-400 font-mono text-sm font-bold focus:border-amber-400 focus:outline-none"
                />
              </div>

              <div>
                <label className="text-neutral-300 font-bold block mb-1">الباركود</label>
                <BarcodeField value={editBarcode} onChange={setEditBarcode} />
              </div>

              <div>
                <label className="text-neutral-300 font-bold block mb-1">كلمة مرور المالك لتأكيد التعديل *</label>
                <input type="password" autoComplete="current-password" value={editOwnerPassword} onChange={e => setEditOwnerPassword(e.target.value)} required className="w-full h-10 px-3 rounded-xl bg-surface-1 border border-neutral-700 text-white text-sm focus:border-amber-400 focus:outline-none" />
                {editError && <p role="alert" className="mt-2 text-rose-400 font-bold">{editError}</p>}
              </div>
              <div className="p-2.5 rounded-xl bg-surface-1 text-[11px] text-neutral-400 flex justify-between">
                <span>هامش الربح المتوقع:</span>
                <span className="font-bold text-emerald-400 font-mono">
                  {(editSalePrice - editCostPrice).toFixed(2)} ج.م ({editCostPrice > 0 ? (((editSalePrice - editCostPrice) / editCostPrice) * 100).toFixed(0) : 0}%)
                </span>
              </div>

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditPricePart(null)}
                  className="w-1/2 py-2.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-300 font-bold text-xs"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={editBusy}
                  className="w-1/2 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-neutral-950 font-black text-xs shadow-md"
                >
                  {editBusy ? 'جاري التحقق والحفظ...' : 'حفظ بيانات الصنف'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {restockPart && (
        <div 
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setRestockPart(null)}
        >
          <div 
            className="w-full max-w-sm rounded-3xl bg-surface-2 border border-neutral-800 p-5 text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-neutral-800">
              <h3 className="text-sm font-bold">توريد كمية جديدة للمخزن</h3>
              <button onClick={() => setRestockPart(null)} className="text-neutral-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="py-4 space-y-3 text-xs">
              <div>
                <span className="text-neutral-400">القطعة:</span>
                <p className="font-bold text-white text-sm mt-0.5">{restockPart.name}</p>
                <span className="font-mono text-amber-400 text-xs">{restockPart.partNumber}</span>
              </div>

              <div>
                <span className="text-neutral-400">الكمية المتوفرة حالياً:</span>
                <p className="font-bold font-mono text-neutral-200">{restockPart.stockQuantity} {restockPart.unit}</p>
              </div>

              <div>
                <label className="text-neutral-300 font-bold block mb-1">
                  الكمية الجديدة الموردة ({restockPart.unit}):
                </label>
                <input
                  type="number"
                  min="1"
                  value={restockAmount}
                  onChange={(e) => setRestockAmount(Math.max(1, Number(e.target.value)))}
                  className="w-full h-10 px-3 rounded-xl bg-surface-1 border border-neutral-700 text-white font-mono text-sm"
                />
              </div>
            </div>

            <button
              onClick={handleConfirmRestock}
              className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-neutral-950 font-black text-xs shadow-md"
            >
              تأكيد إضافة {restockAmount} {restockPart.unit} للمخزون
            </button>
          </div>
        </div>
      )}

      {showAddModal && (
        <div 
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setShowAddModal(false)}
        >
          <div 
            className="w-full max-w-lg rounded-3xl bg-surface-2 border border-neutral-800 p-6 text-white shadow-2xl my-8"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-neutral-800">
              <h3 className="text-base font-bold flex items-center gap-2">
                <Plus className="w-5 h-5 text-amber-400" />
                <span>إضافة قطعة غيار جديدة للمستودع</span>
              </h3>
              <button onClick={() => setShowAddModal(false)} className="text-neutral-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveNewPart} className="py-4 space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-neutral-300 font-bold block mb-1">
                    رقم الصنف / OEM / SKU *
                  </label>
                  <div className="flex gap-2 mb-2">
                    <button type="button" onClick={() => setPartNumberMode('auto')} className={partNumberMode === 'auto' ? 'px-3 py-1.5 rounded-lg text-xs font-bold border bg-cyan-500/15 border-cyan-500 text-cyan-300' : 'px-3 py-1.5 rounded-lg text-xs font-bold border border-neutral-700 text-neutral-400'}>تلقائي</button>
                    <button type="button" onClick={() => setPartNumberMode('manual')} className={partNumberMode === 'manual' ? 'px-3 py-1.5 rounded-lg text-xs font-bold border bg-cyan-500/15 border-cyan-500 text-cyan-300' : 'px-3 py-1.5 rounded-lg text-xs font-bold border border-neutral-700 text-neutral-400'}>يدوي</button>
                  </div>
                  <input
                    type="text"
                    required
                    readOnly={partNumberMode === 'auto'}
                    value={partNumberMode === 'auto' ? suggestedPartNumber : (newPartForm.partNumber || '')}
                    onChange={(e) => setNewPartForm({ ...newPartForm, partNumber: e.target.value })}
                    placeholder="مثال: 04465-33470"
                    className="w-full h-9 px-3 rounded-xl bg-surface-1 border border-neutral-700 text-white font-mono"
                  />
                </div>

                <div>
                  <label className="text-neutral-300 font-bold block mb-1">
                    ماركة السيارة الرئيسية *
                  </label>
                  <select
                    value={newPartForm.brand}
                    onChange={(e) => setNewPartForm({ ...newPartForm, brand: e.target.value as any })}
                    className="w-full h-9 px-3 rounded-xl bg-surface-1 border border-neutral-700 text-white"
                  >
                    {carBrands.filter((b) => b !== 'شامل').map((b) => (
                      <option key={b} value={b}>{b}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="text-neutral-300 font-bold block mb-1">
                  اسم القطعة بالتفصيل *
                </label>
                <input
                  type="text"
                  required
                  value={newPartForm.name}
                  onChange={(e) => setNewPartForm({ ...newPartForm, name: e.target.value })}
                  placeholder="مثال: طقم تيل فرامل أمامي كوري أصلي"
                  className="w-full h-9 px-3 rounded-xl bg-surface-1 border border-neutral-700 text-white"
                />
              </div>

              <div>
                <label className="text-neutral-300 font-bold block mb-1">
                  الباركود (اختياري)
                </label>
                <BarcodeField
                  value={newPartForm.barcode || ''}
                  onChange={(v) => setNewPartForm({ ...newPartForm, barcode: v })}
                />
              </div>
              <div>
                <label className="text-neutral-300 font-bold block mb-1">باركود المورد (اختياري)</label>
                <BarcodeField
                  value={newPartForm.supplierBarcode || ''}
                  onChange={(v) => setNewPartForm({ ...newPartForm, supplierBarcode: v })}
                />
              </div>

              <div>
                <label className="text-neutral-300 font-bold block mb-1">
                  السيارات والموديلات المتوافقة
                </label>
                <input
                  type="text"
                  value={newPartForm.compatibleModels}
                  onChange={(e) => setNewPartForm({ ...newPartForm, compatibleModels: e.target.value })}
                  placeholder="مثال: النترا 2017-2024 / كيا سيراتو"
                  className="w-full h-9 px-3 rounded-xl bg-surface-1 border border-neutral-700 text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-neutral-300 font-bold block mb-1">
                    قسم القطعة
                  </label>
                  <select
                    value={newPartForm.category}
                    onChange={(e) => setNewPartForm({ ...newPartForm, category: e.target.value as any })}
                    className="w-full h-9 px-3 rounded-xl bg-surface-1 border border-neutral-700 text-white"
                  >
                    {PART_CATEGORIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-neutral-300 font-bold block mb-1">
                    المنشأ / الجودة
                  </label>
                  <select
                    value={newPartForm.origin}
                    onChange={(e) => setNewPartForm({ ...newPartForm, origin: e.target.value as any })}
                    className="w-full h-9 px-3 rounded-xl bg-surface-1 border border-neutral-700 text-white"
                  >
                    <option value="أصلي وكالة OEM">أصلي وكالة OEM</option>
                    <option value="ياباني Denso">ياباني Denso</option>
                    <option value="كوري Mobis">كوري Mobis</option>
                    <option value="ألماني Bosch">ألماني Bosch</option>
                    <option value="تجاري درجة 1">تجاري درجة 1</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="text-neutral-300 font-bold block mb-1">
                    سعر الشراء / التكلفة (ج.م) *
                  </label>
                  <input
                    type="number"
                    value={newPartForm.costPrice}
                    onChange={(e) => setNewPartForm({ ...newPartForm, costPrice: Number(e.target.value) })}
                    className="w-full h-9 px-3 rounded-xl bg-surface-1 border border-neutral-700 text-white font-mono"
                  />
                </div>

                <div>
                  <label className="text-neutral-300 font-bold block mb-1">
                    سعر البيع (ج.م) *
                  </label>
                  <input
                    type="number"
                    required
                    value={newPartForm.salePrice}
                    onChange={(e) => setNewPartForm({ ...newPartForm, salePrice: Number(e.target.value) })}
                    className="w-full h-9 px-3 rounded-xl bg-surface-1 border border-neutral-700 text-white font-mono"
                  />
                </div>

                <div>
                  <label className="text-neutral-300 font-bold block mb-1">
                    مكان الرف بالمخزن
                  </label>
                  <input
                    type="text"
                    value={newPartForm.shelfLocation}
                    onChange={(e) => setNewPartForm({ ...newPartForm, shelfLocation: e.target.value })}
                    placeholder="مثال: رف B-05"
                    className="w-full h-9 px-3 rounded-xl bg-surface-1 border border-neutral-700 text-white"
                  />
                </div>
              </div>

              <div>
                <label className="text-neutral-300 font-bold block mb-1">نوع التتبع</label>
                <select
                  value={newPartForm.tracking ?? 'none'}
                  onChange={(e) => setNewPartForm({ ...newPartForm, tracking: e.target.value as TrackingMode })}
                  className="w-full h-9 px-3 rounded-xl bg-surface-1 border border-neutral-700 text-white"
                >
                  {(['none', 'batch', 'serial'] as TrackingMode[]).map((m) => (
                    <option key={m} value={m}>{TRACKING_LABEL[m]}</option>
                  ))}
                </select>
                {(newPartForm.tracking === 'batch' || newPartForm.tracking === 'serial') && Number(newPartForm.stockQuantity) > 0 && (
                  <p className="text-[10px] text-amber-300 mt-1">
                    الرصيد الافتتاحي سيكون «بدون {newPartForm.tracking === 'batch' ? 'دفعة' : 'رقم تسلسلي'}» — سجّله من شاشة «الدفعات والسيريال».
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-neutral-300 font-bold block mb-1">
                    الكمية الأولية بالمخزن
                  </label>
                  <input
                    type="number"
                    value={newPartForm.stockQuantity}
                    onChange={(e) => setNewPartForm({ ...newPartForm, stockQuantity: Number(e.target.value) })}
                    className="w-full h-9 px-3 rounded-xl bg-surface-1 border border-neutral-700 text-white font-mono"
                  />
                </div>

                <div>
                  <label className="text-neutral-300 font-bold block mb-1">
                    حد التنبيه الأدنى
                  </label>
                  <input
                    type="number"
                    value={newPartForm.minAlertStock}
                    onChange={(e) => setNewPartForm({ ...newPartForm, minAlertStock: Number(e.target.value) })}
                    className="w-full h-9 px-3 rounded-xl bg-surface-1 border border-neutral-700 text-white font-mono"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-neutral-950 font-black text-xs shadow-lg mt-4"
              >
                حفظ وإدراج القطعة في النظام
              </button>
            </form>
          </div>
        </div>
      )}
    
      {stockCardPart && (
        <StockCardModal
          part={parts.find(p => p.id === stockCardPart.id) ?? stockCardPart}
          invoices={invoices}
          purchaseInvoices={purchaseInvoices}
          salesReturns={salesReturns}
          purchaseReturns={purchaseReturns}
          onClose={() => setStockCardPart(null)}
        />
      )}
      {showBarcodeMaker && <BarcodeMaker parts={parts} onUpdatePartPrices={onUpdatePartPrices} onClose={() => setShowBarcodeMaker(false)} />}
    </div>
  );
};
