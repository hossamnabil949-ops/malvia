import assert from 'node:assert/strict';
import { addSupermarketCartItem, summarizeSupermarketCart, updateSupermarketCartQuantity } from '../src/utils/supermarketCart';
import type { SupermarketProduct } from '../src/types/supermarket';

const product: SupermarketProduct = {
  id: 'p1', sku: '1001', name: 'مياه', categoryId: 'مشروبات', baseUnit: 'piece',
  stockBaseQuantity: 20, minStockBaseQuantity: 2, costPerBaseUnit: 2,
  salePriceByUnit: { piece: 5, pack: 22 }, packages: [
    { code: 'pack', name: 'عبوة', baseQuantity: 6, purchaseEnabled: true, saleEnabled: true },
    { code: 'case', name: 'كرتونة', baseQuantity: 24, purchaseEnabled: true, saleEnabled: false },
  ],
  barcodes: [], weighed: false, active: true,
};
let cart = addSupermarketCartItem([], [product], 'p1', 'piece');
cart = addSupermarketCartItem(cart, [product], 'p1', 'piece');
assert.equal(cart[0].quantity, 2);
cart = addSupermarketCartItem(cart, [product], 'p1', 'pack');
assert.equal(summarizeSupermarketCart(cart, [product]).total, 32);
assert.throws(() => addSupermarketCartItem(cart, [product], 'p1', 'case'), /SALE_UNIT_NOT_ALLOWED/);
assert.throws(() => addSupermarketCartItem(cart, [product], 'missing', 'piece'), /PRODUCT_NOT_AVAILABLE/);
cart = updateSupermarketCartQuantity(cart, 'p1', 'piece', 0);
assert.equal(cart.length, 1);
assert.equal(summarizeSupermarketCart(cart, [product]).total, 22);
assert.throws(() => updateSupermarketCartQuantity(cart, 'p1', 'pack', -1), /INVALID_CART_QUANTITY/);
console.log('Supermarket cart tests passed.');
