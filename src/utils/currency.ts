/**
 * توحيد العملة بين إعدادات المحل (بتتخزن كاسم زي «جنيه مصري (ج.م)»)
 * وبين سياق المحاسبة اللي بيتعامل بكود ISO (زي EGP).
 *
 * القيود والمستندات المخزّنة بتتقارن بالكود بعد toUpperCase، فأي قيمة داخلة
 * للسياق لازم تعدي من هنا الأول، وإلا القيد بيتحسب بعملة تانية ويتشال من التقارير.
 */

export interface CurrencyDefinition {
    code: string;
    label: string;
    symbol: string;
    decimals: number;
}

export const CURRENCIES: CurrencyDefinition[] = [
    { code: 'EGP', label: 'جنيه مصري', symbol: 'ج.م', decimals: 2 },
    { code: 'SAR', label: 'ريال سعودي', symbol: 'ر.س', decimals: 2 },
    { code: 'AED', label: 'درهم إماراتي', symbol: 'د.إ', decimals: 2 },
    { code: 'KWD', label: 'دينار كويتي', symbol: 'د.ك', decimals: 3 },
    { code: 'USD', label: 'دولار أمريكي', symbol: '$', decimals: 2 },
    { code: 'EUR', label: 'يورو', symbol: '€', decimals: 2 },
];

export const DEFAULT_CURRENCY_CODE = 'EGP';

const normalize = (value?: string): string => String(value ?? '')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/[()（）]/g, ' ')
    .replace(/[\s_-]+/g, ' ')
    .trim()
    .toLowerCase();

const ALIASES: Record<string, string> = {
    'egp': 'EGP', 'le': 'EGP', 'ج م': 'EGP', 'جنيه': 'EGP', 'جنيه مصرى': 'EGP', 'جنيه مصري': 'EGP',
    'sar': 'SAR', 'ر س': 'SAR', 'ريال': 'SAR', 'ريال سعودى': 'SAR', 'ريال سعودي': 'SAR',
    'aed': 'AED', 'د إ': 'AED', 'درهم': 'AED', 'درهم اماراتى': 'AED', 'درهم اماراتي': 'AED',
    'kwd': 'KWD', 'د ك': 'KWD', 'دينار': 'KWD', 'دينار كويتى': 'KWD', 'دينار كويتي': 'KWD',
    'usd': 'USD', 'دولار': 'USD', 'دولار امريكى': 'USD', 'دولار امريكي': 'USD',
    'eur': 'EUR', 'يورو': 'EUR',
};

/** يحوّل أي شكل للعملة (كود، اسم عربي، رمز) لكود ISO، ويرجع الافتراضي لو القيمة مش معروفة. */
export function currencyCode(value?: string): string {
    const key = normalize(value);
    if (!key) return DEFAULT_CURRENCY_CODE;
    if (ALIASES[key]) return ALIASES[key];
    for (const currency of CURRENCIES) {
        if (normalize(currency.label) === key || normalize(currency.symbol) === key || normalize(currency.code) === key) return currency.code;
    }
    // نص مركّب زي «جنيه مصري (ج.م)» بعد إزالة الأقواس بيبقى «جنيه مصرى ج م»
    const tokens = key.split(' ').filter(Boolean);
    for (const token of tokens) {
        if (ALIASES[token]) return ALIASES[token];
    }
    return DEFAULT_CURRENCY_CODE;
}

export function currencyDefinition(value?: string): CurrencyDefinition {
    const code = currencyCode(value);
    return CURRENCIES.find(currency => currency.code === code) || CURRENCIES[0];
}

export function currencySymbol(value?: string): string {
    return currencyDefinition(value).symbol;
}

export function currencyLabel(value?: string): string {
    const currency = currencyDefinition(value);
    return `${currency.label} (${currency.symbol})`;
}

export function formatMoney(value: number, currencyValue?: string): string {
    const currency = currencyDefinition(currencyValue);
    const amount = Number(value) || 0;
    return `${amount.toLocaleString('ar-EG', { minimumFractionDigits: currency.decimals, maximumFractionDigits: currency.decimals })} ${currency.symbol}`;
}

export function isKnownCurrency(value?: string): boolean {
    const key = normalize(value);
    if (!key) return false;
    return Boolean(ALIASES[key]) || CURRENCIES.some(currency =>
        normalize(currency.label) === key || normalize(currency.symbol) === key || normalize(currency.code) === key);
}
