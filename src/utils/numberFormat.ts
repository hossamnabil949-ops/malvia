/**
 * تنسيق الأرقام والتواريخ في الواجهة.
 * قرار صاحب المنتج (1 يناير 2027): الأرقام لاتينية (1,240.50)، والنصوص عربية.
 * يعني أي رقم بيتعرض للمستخدم يعدي من هنا أو يستخدم en-US، وممنوع
 * toLocaleString بدون لوكيل عشان ما يطلعش أرقام عربية-هندية على جهاز عربي.
 */

export const NUMBER_LOCALE = 'en-US';
/** لوكيل عربي بأرقام لاتينية: يحفظ أسماء الشهور و م/ص ويكتب الأرقام 1 2 3. */
export const ARABIC_LATIN_LOCALE = 'ar-EG-u-nu-latn';

export function formatNumber(value: number, decimals = 0): string {
    const amount = Number(value);
    const safe = Number.isFinite(amount) ? amount : 0;
    return safe.toLocaleString(NUMBER_LOCALE, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

export function formatMoney(value: number, decimals = 2): string {
    return formatNumber(value, decimals);
}

export function formatDate(value: string | Date): string {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleDateString(ARABIC_LATIN_LOCALE);
}

export function formatTime(value: string | Date): string {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleTimeString(ARABIC_LATIN_LOCALE, { hour: '2-digit', minute: '2-digit' });
}
