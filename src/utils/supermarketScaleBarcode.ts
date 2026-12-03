export interface ScaleBarcodeConfig {
  prefix: string;
  productCodeDigits: number;
  valueDigits: number;
  decimalPlaces: number;
  valueKind: 'weight_kg' | 'price';
  requireValidEan13CheckDigit: boolean;
}
export interface ParsedScaleBarcode {
  productCode: string;
  encodedValue: number;
  weightGrams?: number;
  encodedPrice?: number;
}
export class ScaleBarcodeError extends Error {
  constructor(public code: string, message: string) { super(message); this.name = 'ScaleBarcodeError'; }
}
function validEan13(value: string): boolean {
  if (!/^\d{13}$/.test(value)) return false;
  const digits = value.split('').map(Number);
  const sum = digits.slice(0, 12).reduce((total, digit, index) => total + digit * (index % 2 === 0 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10 === digits[12];
}
export function parseScaleBarcode(barcode: string, config: ScaleBarcodeConfig): ParsedScaleBarcode {
  if (!/^\d{13}$/.test(barcode)) throw new ScaleBarcodeError('INVALID_SCALE_BARCODE', 'باركود الميزان يجب أن يتكون من 13 رقمًا');
  if (config.requireValidEan13CheckDigit && !validEan13(barcode)) throw new ScaleBarcodeError('INVALID_CHECK_DIGIT', 'رقم التحقق في باركود الميزان غير صحيح');
  if (!config.prefix || !barcode.startsWith(config.prefix)) throw new ScaleBarcodeError('UNKNOWN_SCALE_PREFIX', 'بادئة باركود الميزان غير مطابقة للإعدادات');
  if (config.productCodeDigits <= 0 || config.valueDigits <= 0 || config.decimalPlaces < 0 ||
      config.prefix.length + config.productCodeDigits + config.valueDigits + 1 !== 13) {
    throw new ScaleBarcodeError('INVALID_SCALE_CONFIG', 'إعدادات تقسيم باركود الميزان لا تطابق طول EAN-13');
  }
  const start = config.prefix.length;
  const productCode = barcode.slice(start, start + config.productCodeDigits);
  const encodedRaw = Number(barcode.slice(start + config.productCodeDigits, 12));
  const encodedValue = encodedRaw / (10 ** config.decimalPlaces);
  if (!productCode || !Number.isFinite(encodedValue) || encodedValue <= 0) throw new ScaleBarcodeError('INVALID_SCALE_VALUE', 'القيمة المشفرة في باركود الميزان غير صالحة');
  return config.valueKind === 'weight_kg'
    ? { productCode, encodedValue, weightGrams: Math.round(encodedValue * 1000) }
    : { productCode, encodedValue, encodedPrice: Math.round(encodedValue * 100) / 100 };
}
