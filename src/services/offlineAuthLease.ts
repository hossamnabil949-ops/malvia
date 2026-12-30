export const OFFLINE_AUTH_LEASE_MS = 72 * 60 * 60 * 1000;
const MAX_FUTURE_CLOCK_SKEW_MS = 5 * 60 * 1000;

export interface OfflineAuthLease {
  tenantId: string;
  employeeId: string;
  verifiedAt: string;
}

/** Only transport failures and server-side failures may fall back to a cached login. */
export function isTemporaryAuthServiceFailure(status: number): boolean {
  return status === 408 || status >= 500;
}

/** A cached employee may sign in only while a recent cloud-verified lease is valid. */
export function isOfflineAuthLeaseValid(
  lease: unknown,
  tenantId: string,
  employeeId: string,
  now = Date.now(),
): boolean {
  if (!lease || typeof lease !== 'object') return false;
  const candidate = lease as Partial<OfflineAuthLease>;
  if (candidate.tenantId !== tenantId || candidate.employeeId !== employeeId || typeof candidate.verifiedAt !== 'string') {
    return false;
  }
  const verifiedAt = Date.parse(candidate.verifiedAt);
  if (!Number.isFinite(verifiedAt) || verifiedAt > now + MAX_FUTURE_CLOCK_SKEW_MS) return false;
  return now - verifiedAt <= OFFLINE_AUTH_LEASE_MS;
}
