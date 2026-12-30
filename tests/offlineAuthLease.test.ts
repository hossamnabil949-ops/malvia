import assert from 'node:assert/strict';
import {
  OFFLINE_AUTH_LEASE_MS,
  isOfflineAuthLeaseValid,
  isTemporaryAuthServiceFailure,
} from '../src/services/offlineAuthLease.ts';

assert.equal(isTemporaryAuthServiceFailure(408), true);
assert.equal(isTemporaryAuthServiceFailure(429), false);
assert.equal(isTemporaryAuthServiceFailure(401), false);
assert.equal(isTemporaryAuthServiceFailure(403), false);
assert.equal(isTemporaryAuthServiceFailure(404), false);
assert.equal(isTemporaryAuthServiceFailure(500), true);
assert.equal(isTemporaryAuthServiceFailure(503), true);

const now = Date.parse('2026-12-21T12:00:00.000Z');
const lease = {
  tenantId: 'shop-1',
  employeeId: 'employee-1',
  verifiedAt: new Date(now - 60_000).toISOString(),
};
assert.equal(isOfflineAuthLeaseValid(lease, 'shop-1', 'employee-1', now), true);
assert.equal(isOfflineAuthLeaseValid(lease, 'shop-2', 'employee-1', now), false);
assert.equal(isOfflineAuthLeaseValid(lease, 'shop-1', 'employee-2', now), false);
assert.equal(isOfflineAuthLeaseValid({ ...lease, verifiedAt: 'invalid' }, 'shop-1', 'employee-1', now), false);
assert.equal(isOfflineAuthLeaseValid({ ...lease, verifiedAt: new Date(now + 10 * 60_000).toISOString() }, 'shop-1', 'employee-1', now), false);
assert.equal(isOfflineAuthLeaseValid({ ...lease, verifiedAt: new Date(now - OFFLINE_AUTH_LEASE_MS - 1).toISOString() }, 'shop-1', 'employee-1', now), false);
assert.equal(isOfflineAuthLeaseValid({ ...lease, verifiedAt: new Date(now - OFFLINE_AUTH_LEASE_MS).toISOString() }, 'shop-1', 'employee-1', now), true);
console.log('offline auth lease: all tests passed');
