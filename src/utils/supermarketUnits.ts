import type { SupermarketBaseUnit, SupermarketProduct, SupermarketSellUnitCode } from '../types/supermarket';

export interface UnitConversionResult { baseQuantity: number; baseUnit: SupermarketBaseUnit; }
export class SupermarketUnitError extends Error {
  constructor(public code: string, message: string) { super(message); this.name = 'SupermarketUnitError'; }
}
export function validateSupermarketProduct(product: SupermarketProduct): void {
  if (!product.id || !product.name.trim()) throw new SupermarketUnitError('PRODUCT_IDENTITY_REQUIRED', 'معرّف واسم الصنف مطلوبان');
  if (!Number.isFinite(product.stockBaseQuantity) || product.stockBaseQuantity < 0) throw new SupermarketUnitError('INVALID_STOCK', 'رصيد المخزون الأساسي غير صالح');
  if (!Number.isFinite(product.costPerBaseUnit) || product.costPerBaseUnit < 0) throw new SupermarketUnitError('INVALID_COST', 'تكلفة الوحدة الأساسية غير صالحة');
  const codes = new Set<string>([product.baseUnit]);
  const barcodes = new Set<string>();
  for (const barcode of product.barcodes || []) {
    const normalized = String(barcode || '').trim();
    if (!normalized || barcodes.has(normalized)) throw new SupermarketUnitError('DUPLICATE_BARCODE', 'الباركود فارغ أو مكرر داخل الصنف');
    barcodes.add(normalized);
  }
  for (const pack of product.packages || []) {
    if (!pack.code || codes.has(pack.code)) throw new SupermarketUnitError('DUPLICATE_PACKAGE_CODE', 'كود العبوة مكرر أو يساوي الوحدة الأساسية');
    codes.add(pack.code);
    if (!Number.isFinite(pack.baseQuantity) || pack.baseQuantity <= 0 || (product.baseUnit === 'piece' && !Number.isInteger(pack.baseQuantity))) throw new SupermarketUnitError('INVALID_PACKAGE_FACTOR', 'معامل تحويل العبوة يجب أن يكون موجباً، وعدداً صحيحاً عند التعامل بالقطعة');
    if (pack.barcode) {
      const normalized = pack.barcode.trim();
      if (!normalized || barcodes.has(normalized)) throw new SupermarketUnitError('DUPLICATE_BARCODE', 'باركود العبوة مكرر داخل الصنف');
      barcodes.add(normalized);
    }
  }
  for (const [unit, price] of Object.entries(product.salePriceByUnit || {})) {
    if (!unit || !Number.isFinite(price) || price < 0) throw new SupermarketUnitError('INVALID_UNIT_PRICE', 'سعر البيع لوحدة الصنف غير صالح');
  }
}
export function baseQuantityFor(product: SupermarketProduct, unitCode: SupermarketSellUnitCode, quantity: number): UnitConversionResult {
  validateSupermarketProduct(product);
  if (!Number.isFinite(quantity) || quantity <= 0) throw new SupermarketUnitError('INVALID_QUANTITY', 'الكمية يجب أن تكون أكبر من صفر');
  const factor = unitCode === product.baseUnit ? 1 : product.packages.find(p => p.code === unitCode)?.baseQuantity;
  if (!factor) throw new SupermarketUnitError('UNKNOWN_UNIT', 'وحدة البيع غير معرفة لهذا الصنف');
  const pack = product.packages.find(p => p.code === unitCode);
  if (pack && !pack.saleEnabled) throw new SupermarketUnitError('UNIT_NOT_SELLABLE', 'هذه العبوة غير مسموح ببيعها');
  return { baseQuantity: quantity * factor, baseUnit: product.baseUnit };
}
export function availableQuantityInUnit(product: SupermarketProduct, unitCode: SupermarketSellUnitCode): number {
  validateSupermarketProduct(product);
  const pack = product.packages.find(p => p.code === unitCode);
  const factor = unitCode === product.baseUnit ? 1 : pack?.baseQuantity;
  if (!factor) throw new SupermarketUnitError('UNKNOWN_UNIT', 'وحدة البيع غير معرفة لهذا الصنف');
  if (pack && !pack.saleEnabled) throw new SupermarketUnitError('UNIT_NOT_SELLABLE', 'هذه العبوة غير مسموح ببيعها');
  return Math.floor((product.stockBaseQuantity / factor) * 1e6) / 1e6;
}
export function deductSupermarketStock(product: SupermarketProduct, unitCode: SupermarketSellUnitCode, quantity: number): SupermarketProduct {
  const conversion = baseQuantityFor(product, unitCode, quantity);
  if (conversion.baseQuantity > product.stockBaseQuantity + 1e-9) throw new SupermarketUnitError('INSUFFICIENT_STOCK', 'الرصيد لا يكفي للكمية المطلوبة');
  return { ...product, stockBaseQuantity: Math.max(0, product.stockBaseQuantity - conversion.baseQuantity) };
}
export function receiveSupermarketStock(product: SupermarketProduct, unitCode: SupermarketSellUnitCode, quantity: number): SupermarketProduct {
  const pack = product.packages.find(p => p.code === unitCode);
  if (pack && !pack.purchaseEnabled) throw new SupermarketUnitError('UNIT_NOT_PURCHASABLE', 'هذه العبوة غير مسموح بشرائها أو توريدها');
  const conversion = baseQuantityFor(product, unitCode, quantity);
  return { ...product, stockBaseQuantity: product.stockBaseQuantity + conversion.baseQuantity };
}
export function priceForUnit(product: SupermarketProduct, unitCode: SupermarketSellUnitCode): number {
  const price = product.salePriceByUnit[unitCode];
  if (!Number.isFinite(price) || price < 0) throw new SupermarketUnitError('UNIT_PRICE_MISSING', 'سعر البيع غير معرف لوحدة البيع');
  return price;
}
