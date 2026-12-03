# MALVIA Supermarket — Product Blueprint

## Product isolation
This branch is an isolated supermarket product baseline copied from the MALVIA spare-parts application. It must not change the spare-parts branch or production. Keep shared operational capabilities where safe, but use supermarket-specific product, barcode, package, promotion, and checkout rules.

## Inventory model
- Store stock only in a canonical base unit per product: pieces, grams, or milliliters.
- Allow package levels such as case → pack → piece with explicit base-unit factors (e.g. 1 case = 12 packs, 1 pack = 6 pieces).
- Purchasing a case increases stock by all contained base units; selling a pack or piece deducts the equivalent base units.
- Weighted products use grams as the base unit; kilogram pricing is supported as a sellable unit.
- Never use floating point quantities for fractional weight stock without an explicit precision policy; use integer grams/milliliters for stock.
- Barcode aliases can map to a product and package unit. Scale barcode decoding is a separate configurable integration and must be validated against the scale's exact label format before enabling.

## Promotions
Initial supported rule types: percentage discount, fixed amount, buy-X-get-Y, quantity price, and bundle price. Offers have effective dates, priority, product/category scope, optional minimum quantity, maximum discount, and explicit stacking policy. Checkout must persist the applied offer IDs and discount amount on each line for audit and returns.

## Phases
1. Domain rules and pure unit/offer calculations (this branch).
2. Adapt product/stock/purchase/sale/cart screens and barcode resolution.
3. Offers management, scheduling, and checkout application.
4. Reports, returns, stocktaking, expiry/batch tracking, and integration tests.
5. Preview-only QA with synthetic supermarket data; no production data migration.

## Non-negotiable accounting rules
- Every sale/purchase/return/stock transfer records quantity in base units.
- Preserve purchase unit, sale unit, conversion factor, and price snapshot on each document line.
- Promotions reduce sales revenue transparently; never alter product cost or stock quantities.
- A return reverses the exact original base quantity and original net price allocation.
