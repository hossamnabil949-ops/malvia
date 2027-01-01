import type { DocumentApproval, Employee, EmployeePermissions, Expense, TreasuryTransaction } from '../types/autoParts';

/**
 * سياسة اعتماد المستندات المالية (المصروفات والسندات).
 *
 * القاعدة: المستند اللي قيمته فوق الحد المسموح للصرف المباشر ما يتنفذش غير بعد
 * اعتماد مدير. المدير العام اللي بيعمل المستند بنفسه مش محتاج اعتماد (هو المعتمد).
 * اللي طلب المستند ما يقدرش يعتمده بنفسه، عشان الاعتماد يبقى رقابة مش خطوة شكلية.
 *
 * الحد = 0 معناه إن النوع ده مقفول (مفيش اعتماد مطلوب)، وهو الافتراضي
 * عشان المحلات اللي شغالة النهاردة ما تتغيرش سلوكها من غير قرار من صاحب المحل.
 */

export type ApprovalKind = 'expense' | 'voucher';

export interface ApprovalPolicy {
    kind: ApprovalKind;
    /** قيمة المستند اللي عندها أو فوقها يلزم اعتماد */
    threshold: number;
}

export interface ApprovalPolicySettings {
    expenseApprovalThreshold?: number;
    voucherApprovalThreshold?: number;
}

export interface ApprovalActor {
    employeeId: string;
    employeeName: string;
    role?: string;
    permissions?: Partial<EmployeePermissions>;
}

export const OWNER_ROLE_LABEL = 'مدير عام';

const normalizeThreshold = (value: unknown): number => {
    const amount = Number(value);
    return Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) / 100 : 0;
};

export function approvalPolicyFor(kind: ApprovalKind, settings?: ApprovalPolicySettings): ApprovalPolicy {
    const raw = kind === 'expense' ? settings?.expenseApprovalThreshold : settings?.voucherApprovalThreshold;
    return { kind, threshold: normalizeThreshold(raw) };
}

const isOwner = (actor?: ApprovalActor): boolean => Boolean(actor && actor.role === OWNER_ROLE_LABEL);

/** هل الاعتماد مطلوب للمستند ده؟ بيرجع السبب عشان يتعرض للمستخدم بدل رسالة مبهمة. */
export function requiresApproval(
    kind: ApprovalKind,
    amount: number,
    policy: ApprovalPolicy,
    actor?: ApprovalActor,
): { required: boolean; reason: string } {
    if (policy.threshold <= 0) return { required: false, reason: 'الاعتماد مش مفعّل للنوع ده.' };
    if (!Number.isFinite(amount) || amount <= 0) return { required: false, reason: 'المبلغ غير صالح، مش هيتطلب اعتماد.' };
    if (amount < policy.threshold) return { required: false, reason: 'المبلغ أقل من حد الاعتماد.' };
    if (isOwner(actor)) return { required: false, reason: 'المدير العام بيعمل المستند بنفسه، فمش محتاج اعتماد تاني.' };
    return { required: true, reason: 'المبلغ فوق حد الصرف المباشر، محتاج اعتماد مدير قبل التنفيذ.' };
}

/** مين يقدر يعتمد؟ مدير عام، أو مين عنده صلاحية المصروفات/الخزينة حسب نوع المستند. */
export function canDecideApproval(
    kind: ApprovalKind,
    actor?: ApprovalActor,
): { allowed: boolean; reason: string } {
    if (!actor) return { allowed: false, reason: 'لازم تسجيل دخول موظف للاعتماد.' };
    if (isOwner(actor)) return { allowed: true, reason: '' };
    const permission = kind === 'expense' ? actor.permissions?.canManageExpenses : actor.permissions?.canManageTreasury;
    if (permission) return { allowed: true, reason: '' };
    return { allowed: false, reason: 'الاعتماد محتاج مدير عام أو صلاحية مالية مناسبة.' };
}

/** منع اعتماد صاحب الطلب لنفسه. */
export function canApproveOwnRequest(actor: ApprovalActor, requestedBy: string): boolean {
    if (isOwner(actor)) return true;
    return Boolean(actor.employeeId) && actor.employeeId !== requestedBy;
}

export function pendingApproval(actor: ApprovalActor, at: string): DocumentApproval {
    return { status: 'pending', requestedBy: actor.employeeId || actor.employeeName || '', requestedAt: at };
}

export function decidedApproval(
    approval: DocumentApproval | undefined,
    decision: 'approved' | 'rejected',
    actor: ApprovalActor,
    at: string,
    note?: string,
): DocumentApproval {
    return {
        status: decision,
        requestedBy: approval?.requestedBy || '',
        requestedAt: approval?.requestedAt || at,
        decidedBy: actor.employeeId || actor.employeeName || '',
        decidedAt: at,
        note: note?.trim() || undefined,
    };
}

export const isAwaitingApproval = (approval?: DocumentApproval): boolean => approval?.status === 'pending';
export const isApproved = (approval?: DocumentApproval): boolean => approval?.status === 'approved';
export const isRejected = (approval?: DocumentApproval): boolean => approval?.status === 'rejected';

/** المستندات اللي لسه معلقة ما تدخلش الخزينة ولا القيود. */
export const countsInTreasury = (approval?: DocumentApproval): boolean => !isAwaitingApproval(approval) && !isRejected(approval);

/**
 * يحسب حالة الاعتماد لمستند جديد قبل حفظه.
 * - مش مطلوب: يتحفظ عادي من غير سجل.
 * - مطلوب: يتحفظ معلق، ويتنفذ بعد الاعتماد.
 */
export function approvalForNewDocument(
    kind: ApprovalKind,
    amount: number,
    settings: ApprovalPolicySettings | undefined,
    actor: ApprovalActor,
    at: string,
): { approval?: DocumentApproval; reason: string } {
    const policy = approvalPolicyFor(kind, settings);
    const requirement = requiresApproval(kind, amount, policy, actor);
    if (!requirement.required) return { approval: undefined, reason: requirement.reason };
    // المستند بيتحفظ معلق دايمًا، حتى لو اللي عمله عنده صلاحية الاعتماد:
    // مفيش حد يعتمد طلب نفسه.
    return { approval: pendingApproval(actor, at), reason: requirement.reason };
}

export function withApprovalDecision<T extends { approval?: DocumentApproval }>(
    kind: ApprovalKind,
    document: T,
    decision: 'approved' | 'rejected',
    actor: ApprovalActor,
    at: string,
    note?: string,
): { document: T; error: string | null } {
    const gate = canDecideApproval(kind, actor);
    if (!gate.allowed) return { document, error: gate.reason };
    const requestedBy = document.approval?.requestedBy || '';
    if (!canApproveOwnRequest(actor, requestedBy)) {
        return { document, error: 'ما ينفعش تعتمد مستند أنت اللي طالبه. لازم يعتمده حد تاني.' };
    }
    if (document.approval && document.approval.status !== 'pending') {
        return { document, error: 'المستند ده اتعمل عليه قرار قبل كده.' };
    }
    return { document: { ...document, approval: decidedApproval(document.approval, decision, actor, at, note) }, error: null };
}

/** يفلتر المصروفات اللي المفروض تتحسب في الأرقام (المعتمدة أو اللي مش محتاجة اعتماد). */
export function approvedExpensesOnly(expenses: Expense[]): Expense[] {
    return expenses.filter(expense => countsInTreasury(expense.approval));
}

export function approvedTreasuryOnly(transactions: TreasuryTransaction[]): TreasuryTransaction[] {
    return transactions.filter(transaction => countsInTreasury(transaction.approval));
}

export const actorFromEmployee = (employee: Employee): ApprovalActor => ({
    employeeId: employee.id,
    employeeName: employee.name,
    role: employee.role,
    permissions: employee.permissions as Partial<EmployeePermissions> | undefined,
});
