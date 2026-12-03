export type SupermarketBaseUnit = 'piece' | 'gram' | 'milliliter';
export type SupermarketSellUnitCode = 'piece' | 'pack' | 'case' | 'gram' | 'kilogram' | 'milliliter' | 'liter' | string;

export interface SupermarketPackageLevel {
  code: string;
  name: string;
  /** Number of base units contained in this package. */
  baseQuantity: number;
  barcode?: string;
  purchaseEnabled: boolean;
  saleEnabled: boolean;
}

export interface SupermarketProduct {
  id: string;
  sku: string;
  name: string;
  categoryId: string;
  baseUnit: SupermarketBaseUnit;
  /** Inventory is always stored in base units: pieces, grams, or milliliters. */
  stockBaseQuantity: number;
  minStockBaseQuantity: number;
  costPerBaseUnit: number;
  salePriceByUnit: Record<string, number>;
  packages: SupermarketPackageLevel[];
  barcodes: string[];
  weighed: boolean;
  scaleBarcodePrefix?: string;
  active: boolean;
}

export type SupermarketOfferType = 'percentage' | 'fixed_amount' | 'buy_x_get_y' | 'quantity_price' | 'bundle';
export interface SupermarketOffer {
  id: string;
  name: string;
  type: SupermarketOfferType;
  startsAt: string;
  endsAt: string;
  active: boolean;
  priority: number;
  stackable: boolean;
  productIds: string[];
  categoryIds?: string[];
  minimumQuantityBase?: number;
  percentageOff?: number;
  amountOff?: number;
  buyQuantity?: number;
  freeQuantity?: number;
  offerUnitCode?: string;
  offerUnitPrice?: number;
  bundleQuantity?: number;
  bundlePrice?: number;
  maximumDiscount?: number;
}
export interface SupermarketAppliedOffer {
  offerId: string;
  offerName: string;
  discountAmount: number;
  eligibleBaseQuantity: number;
}
export interface SupermarketCartLine {
  productId: string;
  unitCode: string;
  quantity: number;
  unitPrice: number;
  lineSubtotal: number;
  discountAmount: number;
  lineTotal: number;
  appliedOffers: SupermarketAppliedOffer[];
}
