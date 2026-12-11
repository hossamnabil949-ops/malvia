# MALVIA Offline-First Local Database & Sync Control

Status: approved implementation direction; design baseline only. This document does not claim that full offline operation is implemented.

## User outcome

MALVIA must remain usable for day-to-day shop operations when the internet, Vercel, Neon, or the network connection is unavailable. Local work must be durable and must not be discarded because cloud synchronization failed. A shop may remain online for licensing/session needs while choosing not to synchronize continuously.

## Current verified baseline (malvia-web)

- Tenant resources are currently persisted in browser `localStorage` through `tenantService.ts`.
- `syncService.ts` maintains a durable pending-resource list, version/base metadata, three-way array merge, a batch endpoint and a deterministic idempotency key for an identical batch.
- The current sync runner pulls and flushes on startup/online/focus/visibility and polls every 15 seconds.
- `public/sw.js` caches the application shell/static assets; it explicitly does not intercept API requests.
- Therefore the existing app has useful offline foundations, but it is not yet safe to describe it as commercial-grade offline POS: browser storage limits/eviction and API dependence remain, and a cached shell alone does not make all workflows offline-capable.

## Target architecture

### 1. Durable per-device database

Introduce IndexedDB as the operational local database, using Dexie (or an equivalent thin typed wrapper). Keep tenant isolation in every key/index. Store at minimum:
- products/parts, customers, suppliers and employees' locally available profile/permissions;
- sales invoices, purchase invoices/returns, sales returns;
- stock movements, stock levels, warehouses/transfers, batches/serial units;
- shifts, cash drawer/treasury movements, expenses and supported finance documents;
- settings, audit events, sync metadata, conflict records and a durable operation outbox.

All write paths must commit the business change and its outbox operation in one IndexedDB transaction. UI reads must come from the local database so sale, lookup, stocktake and shift workflows do not wait for an API request.

### 2. Safe migration

- Do not clear, overwrite, or re-seed existing localStorage data during migration.
- First take a consistent snapshot of each tenant's existing resources, import transactionally into IndexedDB, verify counts and stable IDs, then write a migration-complete marker.
- Keep a read-only recovery copy until the first verified export/backup and successful restore test.
- If quota, migration, or integrity checks fail, stop the migration and keep the old data readable; show a clear warning.
- Do not switch production writes to IndexedDB until migration, rollback, and regression tests pass.

### 3. Operation-based sync and idempotency

- Give every business operation a UUID generated on the device; never generate a new ID when retrying the same operation.
- Persist the operation/outbox entry before reporting success to the UI.
- Server acknowledges each operation ID; delete/mark it delivered locally only after durable server acknowledgement.
- Retry with bounded exponential backoff and jitter; preserve pending operations across reloads, browser restarts and outages.
- Keep batch idempotency, but use per-operation idempotency as the primary duplicate barrier.
- Never silently overwrite financial history or posted documents. Rejected operations remain visible with a reason and recovery path.
- Inventory conflicts across devices must be resolved from immutable stock movements, not by blindly adding or replacing a current stock number. Use server-authoritative ordering/validation for shared stock and preserve both source operations for review.

### 4. Online/offline and synchronization controls

Provide a visible control in Settings and a compact status indicator:
- **Online + Auto Sync:** network available; synchronize according to selected policy.
- **Online + Manual Sync:** remain connected, but do not run background synchronization; user presses “Sync now”.
- **Offline / Local Only:** do not call cloud sync endpoints; all supported operations remain local and queued.
- **Reconnect behavior:** when auto-sync is enabled, reconnect triggers one reconciliation cycle; avoid duplicate concurrent runs.
- **Schedule:** configurable interval (recommended default 15 minutes; options 5/15/30/60 minutes) rather than the current fixed 15-second poll. Also support “on reconnect” and manual sync.
- Show last successful sync, pending operation count, last error, and per-device identity.
- Changing sync mode must never delete local data or pending operations. A user can be online without continuous synchronization.

### 5. Offline authentication and device trust

- A previously authenticated, trusted device may unlock offline using a locally verified credential/session with a bounded offline grace policy.
- Never store plaintext passwords or long-lived cloud bearer tokens in the local database.
- Enforce the last downloaded role/permissions snapshot while offline; sensitive actions (owner administration, employee/permission changes, destructive imports, posting protected accounting entries) require online revalidation or an explicit safe policy.
- New device activation and first-time employee authentication require connectivity. Expired/revoked sessions must be handled clearly when the device reconnects.

### 6. PWA and local reliability

- Cache the full application shell and versioned static assets; ensure every route needed for offline startup falls back to the cached shell.
- Keep API requests network-only; offline business logic must not depend on API success.
- Monitor IndexedDB quota and transaction failures; never swallow persistence errors.
- Provide encrypted, portable local export/backup and a tested restore workflow. A cloud backup is additional protection, not the only copy.
- Show device storage health and warn before space becomes critical.

## Delivery phases and acceptance gates

1. **Audit + tests:** map every tenant read/write path, identify all localStorage callers, define the supported offline workflow matrix.
2. **Local DB foundation:** typed IndexedDB schema, transactional repository, migration and rollback; test existing customer data is preserved.
3. **POS offline:** sales, customer lookup, stock deduction/movements, receipt/invoice persistence and shift cash operations work with network physically disabled.
4. **Inventory and purchasing:** stocktake, receiving, returns, transfers and relevant records work offline with immutable operation IDs.
5. **Sync engine:** per-operation outbox, acknowledgements, retry/backoff, idempotency, conflict review, manual/scheduled/on-reconnect policies.
6. **Controls and diagnostics:** Online/Manual/Offline controls, last sync, queue size, retry and safe error details.
7. **Resilience tests:** airplane-mode operation for several hours; reload/browser restart; reconnect; repeat same batch; two devices editing shared stock; expired session; quota failure; restore from backup.
8. **Preview before Production:** run build, lint, unit/integration tests and the acceptance matrix on Preview. No production rollout until data-preservation and restore tests pass.

## Non-negotiable acceptance criteria

- A cashier can open the installed/cached app, sign in on a previously trusted device, sell, print/save the sale, review records, count stock and close a shift without internet.
- No confirmed local transaction disappears after app reload, browser restart, sync failure or duplicate retry.
- Replaying the same operation/batch cannot create a second invoice, payment, treasury movement or stock movement.
- A shop can be online 24/7 with background sync disabled, and can synchronize manually or on a chosen schedule.
- Existing production data remains intact throughout migration and rollout.
- Offline mode is not represented as complete until the above are demonstrated on Preview using a real disconnected network.

## Explicit non-goals for the first delivery

- Do not replace Neon or make the browser database the only permanent company-wide database.
- Do not synchronize every 15 seconds by default.
- Do not automatically resolve financial-history conflicts by last-write-wins.
- Do not enable a production migration or destructive data conversion without verified backup and restore.
