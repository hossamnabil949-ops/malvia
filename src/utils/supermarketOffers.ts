import type { SupermarketOffer, SupermarketProduct } from '../types/supermarket';
export interface OfferCalculationInput {
  product: SupermarketProduct;
  unitCode: string;
  quantity: number;
  unitPrice: number;
  offers: SupermarketOffer[];
  now?: string;
}
export interface OfferCalculation { subtotal: number; discount: number; total: number; applied: { offerId: string; offerName: string; discountAmount: number; eligibleBaseQuantity: number }[]; }
const roundMoney = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export function calculateSupermarketOffers(input: OfferCalculationInput): OfferCalculation {
  const { product, unitCode, quantity, unitPrice } = input;
  if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(unitPrice) || unitPrice < 0) throw new Error('INVALID_OFFER_INPUT');
  const now = new Date(input.now || new Date().toISOString()).getTime();
  const pack = product.packages.find(p => p.code === unitCode);
  const factor = unitCode === product.baseUnit ? 1 : pack?.baseQuantity;
  if (!factor) throw new Error('UNKNOWN_OFFER_UNIT');
  const baseQuantity = quantity * factor;
  const subtotal = roundMoney(quantity * unitPrice);
  const eligible = input.offers.filter(o => o.active && Date.parse(o.startsAt) <= now && Date.parse(o.endsAt) >= now &&
    (!o.productIds.length || o.productIds.includes(product.id)) &&
    (!o.categoryIds?.length || o.categoryIds.includes(product.categoryId)) &&
    baseQuantity >= (o.minimumQuantityBase || 0))
    .sort((a,b) => b.priority - a.priority);
  let discount = 0;
  const applied: OfferCalculation['applied'] = [];
  let exclusiveUsed = false;
  for (const offer of eligible) {
    if (exclusiveUsed || (applied.length && !offer.stackable)) continue;
    let value = 0;
    if (offer.type === 'percentage') value = subtotal * Math.min(100, Math.max(0, offer.percentageOff || 0)) / 100;
    else if (offer.type === 'fixed_amount') value = Math.max(0, offer.amountOff || 0);
    else if (offer.type === 'buy_x_get_y') {
      const buy = Math.max(1, offer.buyQuantity || 0), free = Math.max(0, offer.freeQuantity || 0);
      const offerUnit = offer.offerUnitCode || unitCode;
      const offerFactor = offerUnit === product.baseUnit ? 1 : product.packages.find(p => p.code === offerUnit)?.baseQuantity;
      if (offerFactor) {
        const eligibleUnits = Math.floor(baseQuantity / offerFactor);
        const freeUnits = Math.floor(eligibleUnits / (buy + free)) * free;
        const basePrice = offer.offerUnitPrice ?? (unitPrice / factor * offerFactor);
        value = freeUnits * basePrice;
      }
    } else if (offer.type === 'quantity_price') {
      const required = Math.max(1, offer.buyQuantity || 0);
      if (quantity >= required && Number.isFinite(offer.offerUnitPrice)) value = Math.max(0, subtotal - required * (offer.offerUnitPrice || 0));
    } else if (offer.type === 'bundle') {
      const required = Math.max(1, offer.bundleQuantity || 0);
      if (quantity >= required && Number.isFinite(offer.bundlePrice)) value = Math.floor(quantity / required) * Math.max(0, required * unitPrice - (offer.bundlePrice || 0));
    }
    value = Math.min(subtotal - discount, Math.max(0, value), offer.maximumDiscount ?? Number.POSITIVE_INFINITY);
    if (value > 0) {
      discount = roundMoney(discount + value);
      applied.push({ offerId: offer.id, offerName: offer.name, discountAmount: roundMoney(value), eligibleBaseQuantity: baseQuantity });
      if (!offer.stackable) exclusiveUsed = true;
    }
  }
  return { subtotal, discount, total: roundMoney(Math.max(0, subtotal - discount)), applied };
}
