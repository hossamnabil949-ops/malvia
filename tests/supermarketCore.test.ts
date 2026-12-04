import assert from 'node:assert/strict';
import { availableQuantityInUnit, baseQuantityFor, deductSupermarketStock, receiveSupermarketStock, validateSupermarketProduct } from '../src/utils/supermarketUnits';
import { calculateSupermarketOffers } from '../src/utils/supermarketOffers';
import type { SupermarketProduct, SupermarketOffer } from '../src/types/supermarket';

const product: SupermarketProduct = {
  id: 'p1', sku: 'DRINK-001', name: 'مشروب', categoryId: 'drinks',
  baseUnit: 'piece', stockBaseQuantity: 720, minStockBaseQuantity: 24,
  costPerBaseUnit: 4, salePriceByUnit: { piece: 7, pack: 40, case: 450 },
  packages: [
    { code: 'pack', name: 'علبة', baseQuantity: 6, purchaseEnabled: true, saleEnabled: true },
    { code: 'case', name: 'كرتونة', baseQuantity: 72, purchaseEnabled: true, saleEnabled: true },
  ],
  barcodes: ['622000000001'], weighed: false, active: true,
};
assert.equal(baseQuantityFor(product, 'case', 2).baseQuantity, 144);
assert.equal(baseQuantityFor(product, 'pack', 3).baseQuantity, 18);
assert.equal(availableQuantityInUnit(product, 'case'), 10);
assert.equal(deductSupermarketStock(product, 'case', 2).stockBaseQuantity, 576);
assert.equal(receiveSupermarketStock(product, 'case', 2).stockBaseQuantity, 864);
assert.throws(() => receiveSupermarketStock({ ...product, packages: product.packages.map(p => p.code === 'case' ? { ...p, purchaseEnabled: false } : p) }, 'case', 1), /غير مسموح بشرائها/);
assert.throws(() => validateSupermarketProduct({ ...product, packages: [...product.packages, { code: 'piece', name: 'قطعة مكررة', baseQuantity: 1, purchaseEnabled: true, saleEnabled: true }] }), /كود العبوة مكرر/);
assert.throws(() => validateSupermarketProduct({ ...product, barcodes: ['622000000001', '622000000001'] }), /الباركود فارغ أو مكرر/);
assert.throws(() => validateSupermarketProduct({ ...product, packages: product.packages.map(p => p.code === 'case' ? { ...p, baseQuantity: 1.5 } : p) }), /عدد صحيح/);
assert.throws(() => availableQuantityInUnit({ ...product, packages: product.packages.map(p => p.code === 'case' ? { ...p, saleEnabled: false } : p) }, 'case'), /غير مسموح ببيعها/);
assert.throws(() => deductSupermarketStock(product, 'case', 11), /الرصيد لا يكفي/);

const weighed: SupermarketProduct = {
  ...product, id: 'p2', name: 'جبنة', baseUnit: 'gram', stockBaseQuantity: 25000,
  packages: [{ code: 'kilogram', name: 'كيلو', baseQuantity: 1000, purchaseEnabled: true, saleEnabled: true }],
  salePriceByUnit: { gram: 0.18, kilogram: 180 }, weighed: true,
};
assert.equal(baseQuantityFor(weighed, 'kilogram', 2.5).baseQuantity, 2500);
assert.equal(deductSupermarketStock(weighed, 'kilogram', 1.25).stockBaseQuantity, 23750);

const now = '2026-12-03T10:00:00.000Z';
const offers: SupermarketOffer[] = [{
  id: 'o1', name: 'اشتري 2 واحصل على 1', type: 'buy_x_get_y',
  startsAt: '2026-12-01T00:00:00.000Z', endsAt: '2026-12-31T23:59:59.000Z',
  active: true, priority: 10, stackable: false, productIds: ['p1'],
  buyQuantity: 2, freeQuantity: 1, offerUnitCode: 'piece',
}];
const promo = calculateSupermarketOffers({ product, unitCode: 'piece', quantity: 3, unitPrice: 7, offers, now });
assert.equal(promo.subtotal, 21);
assert.equal(promo.discount, 7);
assert.equal(promo.total, 14);
assert.equal(promo.applied.length, 1);
const percentage = calculateSupermarketOffers({
  product, unitCode: 'piece', quantity: 2, unitPrice: 7,
  offers: [{ ...offers[0], id: 'o2', type: 'percentage', percentageOff: 10 }], now,
});
assert.equal(percentage.discount, 1.4);
assert.equal(percentage.total, 12.6);
console.log('Supermarket unit and offer tests passed.');
