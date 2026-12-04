import assert from 'node:assert/strict';
import { isValidEan13CheckDigit, parseScaleBarcode, ScaleBarcodeError } from '../src/utils/supermarketScaleBarcode';

const weightConfig = {
  prefix: '20', productCodeDigits: 5, valueDigits: 5, decimalPlaces: 3,
  valueKind: 'weight_kg' as const, requireValidEan13CheckDigit: false,
};
const parsed = parseScaleBarcode('2012345001258', weightConfig);
assert.equal(parsed.productCode, '12345');
assert.equal(parsed.weightGrams, 125);
assert.equal(parsed.encodedValue, 0.125);

assert.throws(() => parseScaleBarcode('2112345001258', weightConfig),
  (error: unknown) => error instanceof ScaleBarcodeError && error.code === 'UNKNOWN_SCALE_PREFIX');
assert.throws(() => parseScaleBarcode('201234500125', weightConfig),
  (error: unknown) => error instanceof ScaleBarcodeError && error.code === 'INVALID_SCALE_BARCODE');
assert.throws(() => parseScaleBarcode('2012345000000', weightConfig),
  (error: unknown) => error instanceof ScaleBarcodeError && error.code === 'INVALID_SCALE_VALUE');
assert.throws(() => parseScaleBarcode('2012345001258', { ...weightConfig, decimalPlaces: 6 }),
  (error: unknown) => error instanceof ScaleBarcodeError && error.code === 'INVALID_SCALE_CONFIG');
assert.throws(() => parseScaleBarcode('2012345001258', { ...weightConfig, valueDigits: 4 }),
  (error: unknown) => error instanceof ScaleBarcodeError && error.code === 'INVALID_SCALE_CONFIG');

// EAN-13 check digit: 4006381333931 is a known valid example.
assert.equal(isValidEan13CheckDigit('4006381333931'), true);
assert.equal(isValidEan13CheckDigit('4006381333932'), false);
assert.throws(() => parseScaleBarcode('2012345001258', {
  ...weightConfig, requireValidEan13CheckDigit: true,
}), (error: unknown) => error instanceof ScaleBarcodeError && error.code === 'INVALID_CHECK_DIGIT');

const price = parseScaleBarcode('2012345001258', {
  ...weightConfig, valueKind: 'price', requireValidEan13CheckDigit: false,
});
assert.equal(price.encodedPrice, 0.13);
console.log('Supermarket scale barcode tests passed.');
