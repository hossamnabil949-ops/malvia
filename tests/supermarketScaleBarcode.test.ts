import assert from 'node:assert/strict';
import { parseScaleBarcode } from '../src/utils/supermarketScaleBarcode';
const parsed = parseScaleBarcode('2012345001258', {
  prefix: '20', productCodeDigits: 5, valueDigits: 5, decimalPlaces: 3,
  valueKind: 'weight_kg', requireValidEan13CheckDigit: false,
});
assert.equal(parsed.productCode, '12345');
assert.equal(parsed.weightGrams, 125);
assert.equal(parsed.encodedValue, 0.125);
assert.throws(() => parseScaleBarcode('2112345001258', {
  prefix: '20', productCodeDigits: 5, valueDigits: 5, decimalPlaces: 3,
  valueKind: 'weight_kg', requireValidEan13CheckDigit: false,
}));
console.log('Supermarket scale barcode tests passed.');
