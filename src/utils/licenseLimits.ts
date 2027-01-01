import type { TenantLicense } from '../types/autoParts';

/**
 * حدود الترخيص: عدد الفروع وعدد المستخدمين.
 * الترخيص ممكن يرجع branchLimit وuserLimit من المنصة؛ ولو مش موجودين
 * بنرجع لقيم آمنة (فرع واحد، وmaxEmployees للمستخدمين) عشان ما نفتحش
 * حدود غير مدفوعة بالغلط.
 */

export interface LimitUsage {
    used: number;
    limit: number;
    remaining: number;
}

export interface LimitDecision {
    allowed: boolean;
    reason: string;
    usage: LimitUsage;
}

const toLimit = (value: unknown, fallback: number): number => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
};

export function userLimitOf(license?: TenantLicense | null): number {
    if (!license) return 0;
    return toLimit(license.userLimit, toLimit(license.maxEmployees, 1));
}

export function branchLimitOf(license?: TenantLicense | null): number {
    if (!license) return 0;
    return toLimit(license.branchLimit, 1);
}

const usage = (used: number, limit: number): LimitUsage => ({
    used,
    limit,
    remaining: Math.max(0, limit - used),
});

export function canAddUser(license: TenantLicense | null | undefined, currentUsers: number): LimitDecision {
    const limit = userLimitOf(license);
    const used = Math.max(0, Math.floor(currentUsers));
    const current = usage(used, limit);
    if (!license) return { allowed: false, reason: 'مفيش ترخيص نشط، مش ممكن إضافة مستخدم.', usage: current };
    if (license.status !== 'نشط' && license.status !== 'تجريبي') {
        return { allowed: false, reason: `الترخيص حالته «${license.status}»، مش ممكن إضافة مستخدم.`, usage: current };
    }
    if (used >= limit) {
        return { allowed: false, reason: `وصلت لحد المستخدمين في الترخيص (${used} من ${limit}). زوّد الحد أو اقفل حساب مش مستخدم.`, usage: current };
    }
    return { allowed: true, reason: '', usage: current };
}

export function canAddBranch(license: TenantLicense | null | undefined, currentBranches: number): LimitDecision {
    const limit = branchLimitOf(license);
    const used = Math.max(0, Math.floor(currentBranches));
    const current = usage(used, limit);
    if (!license) return { allowed: false, reason: 'مفيش ترخيص نشط، مش ممكن إضافة فرع.', usage: current };
    if (license.status !== 'نشط' && license.status !== 'تجريبي') {
        return { allowed: false, reason: `الترخيص حالته «${license.status}»، مش ممكن إضافة فرع.`, usage: current };
    }
    if (used >= limit) {
        return { allowed: false, reason: `الترخيص بيسمح بـ${limit} ${limit >= 3 && limit <= 10 ? 'فروع' : 'فرع'}، والمسجل ${used}. زوّد حد الفروع في الترخيص الأول.`, usage: current };
    }
    return { allowed: true, reason: '', usage: current };
}

export function limitSummary(license: TenantLicense | null | undefined, users: number, branches: number) {
    return {
        users: usage(Math.max(0, users), userLimitOf(license)),
        branches: usage(Math.max(0, branches), branchLimitOf(license)),
    };
}
