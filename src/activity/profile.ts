/**
 * ملف النشاط: المصدر الوحيد لمسميات النشاط وأقسامه.
 *
 * بيستخدمه نظام الإدارة (الريبو ده) وتطبيق العميل (ريبو malvia-parts-app)
 * من نفس الشكل، فمحل ملابس أو صيدلية بياخد مسمياته وأقسامه في المكانين
 * من غير ما يتكتب كود جديد ولا نصوص جديدة.
 *
 * القاعدة: أي نص فيه اسم النشاط أو اسم الصنف أو المحور اللي الصنف بيتوافق معاه
 * (موديل عربية، مقاس، جرعة) ييجي من هنا. الكود ما بيكتبش «قطعة» ولا «موديل» بنفسه.
 */

export type ActivityKey = 'spare_parts' | 'clothing' | 'pharmacy' | 'general' | 'supermarket';

export interface ActivityProfile {
    key: ActivityKey;
    /** اسم النشاط زي ما يظهر للمستخدم */
    name: string;
    /** الصنف ومسمياته */
    item: {
        singular: string;
        plural: string;
        codeLabel: string;
        stockUnit: string;
    };
    /** المحور اللي الصنف بيتوافق معاه: موديل عربية، مقاس، جرعة */
    axis: {
        singular: string;
        plural: string;
        /** عنوان شاشة اختيار المحور للعميل */
        pickTitle: string;
        /** نص البحث في التطبيق */
        searchPlaceholder: string;
    };
    /** العميل: عميل عادي أو ورشة */
    customer: {
        singular: string;
        plural: string;
    };
    /** أقسام الشاشة والتطبيق */
    sections: {
        items: string;
        axis: string;
        offers: string;
    };
    /** نصوص جاهزة فيها المسميات */
    texts: {
        browseAllItems: string;
        browseAllAxis: string;
        emptyForAxis: string;
        askAboutItem: string;
        missingItem: string;
        inStock: string;
        loginTitle: string;
    };
}

const spareParts: ActivityProfile = {
    key: 'spare_parts',
    name: 'قطع غيار',
    item: { singular: 'قطعة', plural: 'قطع', codeLabel: 'كود القطعة', stockUnit: 'قطعة' },
    axis: {
        singular: 'موديل',
        plural: 'موديلات',
        pickTitle: 'اختار موديل عربيتك',
        searchPlaceholder: 'ابحث باسم القطعة أو موديل العربية',
    },
    customer: { singular: 'عميل', plural: 'عملاء' },
    sections: { items: 'القطع', axis: 'الموديلات', offers: 'العروض' },
    texts: {
        browseAllItems: 'شوف كل القطع',
        browseAllAxis: 'شوف كل الموديلات',
        emptyForAxis: 'مفيش قطع للموديل ده',
        askAboutItem: 'عايز أستفسر عن قطعة',
        missingItem: 'بدور على قطعة مش موجودة في الموقع',
        inStock: 'متوفر',
        loginTitle: 'اختار موديل عربيتك، وإحنا نعرض لك القطع اللي تناسبها',
    },
};

const clothing: ActivityProfile = {
    key: 'clothing',
    name: 'ملابس',
    item: { singular: 'صنف', plural: 'أصناف', codeLabel: 'كود الصنف', stockUnit: 'قطعة' },
    axis: { singular: 'مقاس', plural: 'مقاسات', pickTitle: 'اختار مقاسك', searchPlaceholder: 'ابحث باسم الصنف أو المقاس' },
    customer: { singular: 'عميل', plural: 'عملاء' },
    sections: { items: 'الأصناف', axis: 'المقاسات', offers: 'التشكيلات' },
    texts: {
        browseAllItems: 'شوف كل الأصناف',
        browseAllAxis: 'شوف كل المقاسات',
        emptyForAxis: 'مفيش أصناف بالمقاس ده',
        askAboutItem: 'عايز أستفسر عن صنف',
        missingItem: 'بدور على صنف مش موجود في الموقع',
        inStock: 'متوفر',
        loginTitle: 'اختار مقاسك، وإحنا نعرض لك اللي يناسبك',
    },
};

const pharmacy: ActivityProfile = {
    key: 'pharmacy',
    name: 'صيدلية',
    item: { singular: 'دواء', plural: 'أدوية', codeLabel: 'كود الدواء', stockUnit: 'عبوة' },
    axis: { singular: 'جرعة', plural: 'جرعات', pickTitle: 'اختار الجرعة', searchPlaceholder: 'ابحث باسم الدواء أو المادة الفعالة' },
    customer: { singular: 'عميل', plural: 'عملاء' },
    sections: { items: 'الأدوية', axis: 'الجرعات', offers: 'العروض' },
    texts: {
        browseAllItems: 'شوف كل الأدوية',
        browseAllAxis: 'شوف كل الجرعات',
        emptyForAxis: 'مفيش أدوية بالجرعة دي',
        askAboutItem: 'عايز أستفسر عن دواء',
        missingItem: 'بدور على دواء مش موجود في الموقع',
        inStock: 'متوفر',
        loginTitle: 'اختار الجرعة، وإحنا نعرض لك المتاح',
    },
};

const general: ActivityProfile = {
    key: 'general',
    name: 'محل',
    item: { singular: 'صنف', plural: 'أصناف', codeLabel: 'كود الصنف', stockUnit: 'وحدة' },
    axis: { singular: 'قسم', plural: 'أقسام', pickTitle: 'اختار القسم', searchPlaceholder: 'ابحث باسم الصنف' },
    customer: { singular: 'عميل', plural: 'عملاء' },
    sections: { items: 'الأصناف', axis: 'الأقسام', offers: 'العروض' },
    texts: {
        browseAllItems: 'شوف كل الأصناف',
        browseAllAxis: 'شوف كل الأقسام',
        emptyForAxis: 'مفيش أصناف في القسم ده',
        askAboutItem: 'عايز أستفسر عن صنف',
        missingItem: 'بدور على صنف مش موجود في الموقع',
        inStock: 'متوفر',
        loginTitle: 'اختار القسم، وإحنا نعرض لك المتاح',
    },
};

export const ACTIVITY_PROFILES: Record<Exclude<ActivityKey, 'supermarket'>, ActivityProfile> = {
    spare_parts: spareParts,
    clothing,
    pharmacy,
    general,
};

export const DEFAULT_ACTIVITY: Exclude<ActivityKey, 'supermarket'> = 'spare_parts';

/**
 * بيرجع ملف النشاط. السوبر ماركت المسطّب مستقل، وأي نشاط مش معروف
 * بيرجع للمحل العام عشان ما يطلعش نص ناقص.
 */
export function activityProfile(key?: string | null): ActivityProfile {
    const normalized = String(key || '').trim().toLowerCase();
    if (!normalized) return ACTIVITY_PROFILES[DEFAULT_ACTIVITY];
    if (normalized === 'supermarket' || normalized === 'سوبر ماركت') return general;
    // نشاط مش معروف: المحل العام (محايد) مش قطع غيار، عشان ما نلبسش مسميات نوع تاني.
    return (ACTIVITY_PROFILES as Record<string, ActivityProfile>)[normalized] || ACTIVITY_PROFILES.general;
}

/** نسخة JSON للتطبيق: نفس الشكل بيتقرا في تطبيق العميل من غير كود مشترك. */
export function activityProfileJson(key?: string | null): string {
    return JSON.stringify(activityProfile(key), null, 2);
}

/** يتحقق إن كل المسميات موجودة، عشان ملف ناقص ما يوصلش للشاشات. */
export function validateActivityProfile(profile: ActivityProfile): string[] {
    const missing: string[] = [];
    const check = (path: string, value: unknown) => {
        if (typeof value !== 'string' || !value.trim()) missing.push(path);
    };
    check('name', profile.name);
    Object.entries(profile.item).forEach(([k, v]) => check(`item.${k}`, v));
    Object.entries(profile.axis).forEach(([k, v]) => check(`axis.${k}`, v));
    Object.entries(profile.customer).forEach(([k, v]) => check(`customer.${k}`, v));
    Object.entries(profile.sections).forEach(([k, v]) => check(`sections.${k}`, v));
    Object.entries(profile.texts).forEach(([k, v]) => check(`texts.${k}`, v));
    return missing;
}
