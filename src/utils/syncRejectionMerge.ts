/**
 * Build a safe full-snapshot replacement after rejecting selected records.
 * - Keep incoming additions and unrelated edits.
 * - Restore server versions of rejected records.
 * - Preserve server records omitted by a stale client snapshot; deletions are
 *   deferred rather than silently accepted during a partial rejection.
 */
export function mergeRejectedResourceSnapshot<T extends { id?: unknown }>(
  previous: T[],
  incoming: T[],
  affectedIds: Iterable<string>,
): T[] {
  const rejected = new Set([...affectedIds].map(String));
  const incomingIds = new Set(
    incoming.filter(item => item?.id != null).map(item => String(item.id)),
  );
  const keptIncoming = incoming.filter(
    item => item?.id == null || !rejected.has(String(item.id)),
  );
  const restoredOrMissing = previous.filter(
    item => item?.id != null
      && (rejected.has(String(item.id)) || !incomingIds.has(String(item.id))),
  );
  return [...keptIncoming, ...restoredOrMissing];
}
