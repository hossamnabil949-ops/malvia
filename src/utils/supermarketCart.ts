import type { SupermarketProduct } from '../types/supermarket';

export interface SupermarketCartItem {
  productId: string;
  unitCode: string;
  quantity: number;
  unitPrice: number;
}
export interface SupermarketCartSummary {
  lines: (SupermarketCartItem & { productName: string; lineTotal: number })[];
  total: number;
}
export function addSupermarketCartItem(
  cart: SupermarketCartItem[],
  products: SupermarketProduct[],
  productId: string,
  unitCode: string,
): SupermarketCartItem[] {
  const product = products.find(item => item.id === productId);
  if (!product || !product.active) throw new Error('PRODUCT_NOT_AVAILABLE');
  const packageLevel = product.packages.find(item => item.code === unitCode);
  if (unitCode !== product.baseUnit && (!packageLevel || !packageLevel.saleEnabled)) {
    throw new Error('SALE_UNIT_NOT_ALLOWED');
  }
  const unitPrice = product.salePriceByUnit[unitCode];
  if (!Number.isFinite(unitPrice) || unitPrice < 0) throw new Error('SALE_PRICE_NOT_SET');
  const existing = cart.find(item => item.productId === productId && item.unitCode === unitCode);
  if (existing) return cart.map(item => item === existing ? { ...item, quantity: item.quantity + 1 } : item);
  return [...cart, { productId, unitCode, quantity: 1, unitPrice }];
}
export function updateSupermarketCartQuantity(
  cart: SupermarketCartItem[], productId: string, unitCode: string, quantity: number,
): SupermarketCartItem[] {
  if (!Number.isFinite(quantity) || quantity < 0) throw new Error('INVALID_CART_QUANTITY');
  return quantity === 0
    ? cart.filter(item => !(item.productId === productId && item.unitCode === unitCode))
    : cart.map(item => item.productId === productId && item.unitCode === unitCode ? { ...item, quantity } : item);
}
export function summarizeSupermarketCart(cart: SupermarketCartItem[], products: SupermarketProduct[]): SupermarketCartSummary {
  const lines = cart.map(item => {
    const product = products.find(candidate => candidate.id === item.productId);
    if (!product) throw new Error('CART_PRODUCT_NOT_FOUND');
    if (!Number.isFinite(item.quantity) || item.quantity <= 0 || !Number.isFinite(item.unitPrice) || item.unitPrice < 0) {
      throw new Error('INVALID_CART_LINE');
    }
    return { ...item, productName: product.name, lineTotal: Math.round((item.quantity * item.unitPrice + Number.EPSILON) * 100) / 100 };
  });
  return { lines, total: Math.round((lines.reduce((sum, line) => sum + line.lineTotal, 0) + Number.EPSILON) * 100) / 100 };
}
