export interface RepairActor {
  id?: string;
  role?: string;
  permissions?: string[] | Record<string, unknown> | null;
}
export interface RepairApprovalState {
  status?: string;
  createdById?: string;
  approvedById?: string;
}
const MANAGER_ROLES = ['مدير عام', 'ADMIN', 'OWNER', 'SUPER_ADMIN'];

export function isRepairManagerRole(role: unknown): boolean {
  return MANAGER_ROLES.includes(String(role || '').trim().toUpperCase());
}
export function canCreateAccountingRepair(actor: RepairActor): boolean {
  const permissions = actor.permissions;
  return isRepairManagerRole(actor.role)
    || (Array.isArray(permissions)
      ? permissions.includes('canPostAccountingJournal')
      : permissions?.canPostAccountingJournal === true);
}
export function canApproveAccountingRepair(request: RepairApprovalState, actor: RepairActor): boolean {
  return isRepairManagerRole(actor.role)
    && request.status === 'pending_approval'
    && Boolean(actor.id)
    && request.createdById !== actor.id;
}
export function canPostAccountingRepair(request: RepairApprovalState, actor: RepairActor): boolean {
  return isRepairManagerRole(actor.role)
    && request.status === 'approved'
    && Boolean(request.createdById)
    && Boolean(request.approvedById)
    && request.createdById !== request.approvedById;
}
export function isRepairFingerprintCurrent(expected: string, actual: string): boolean {
  return Boolean(expected) && expected === actual;
}
