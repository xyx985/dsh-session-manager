import { DeletionError } from './errors.js'

// A queued cache write may begin before detach and call table.put afterwards.
// Keep a lifecycle tombstone at the table's put entry so only writes for the
// deleted lifecycle are ignored. A later session created with the same id has
// a new lifecycle stamp and is not affected.
const guards = new WeakMap()

function lifecycleKey(identity) {
  return Number.isSafeInteger(identity?.createdAt)
    ? JSON.stringify([identity.createdAt, identity.cwd ?? null, identity.isSeeded ?? false])
    : undefined
}

/**
 * Install the tombstone before detaching the Session. Call `remove()` only
 * after the durable artifact is gone; `rollback()` when the operation failed
 * before touching the cache.
 */
export function beginProjectionCacheDeletion(cache, sessionId, header) {
  if (cache === undefined || cache === null) return undefined

  const table = typeof cache.requireTable === 'function' ? cache.requireTable() : cache.table
  if (!table || !['get', 'put', 'delete'].every(key => typeof table[key] === 'function')) {
    throw new DeletionError('unsupported-cache', 'The DSH projection cache has no supported deletion boundary', { status: 409 })
  }

  let guard = guards.get(table)
  if (!guard) {
    const removed = new Map()
    const originalPut = table.put
    table.put = function guardedPut(key, record) {
      if (removed.get(key)?.has(lifecycleKey(record?.identity))) return Promise.resolve()
      return originalPut.call(this, key, record)
    }
    guard = { removed }
    guards.set(table, guard)
  }

  const identity = table.get(sessionId)?.identity
  const stamps = [...new Set([lifecycleKey(header), lifecycleKey(identity)].filter(Boolean))]
  if (stamps.length === 0 && (header || identity)) {
    throw new DeletionError('unsupported-cache', 'The projection cache lifecycle cannot be identified', { status: 409 })
  }

  const previous = guard.removed.get(sessionId)
  const blocked = new Set([...(previous ?? []), ...stamps])
  guard.removed.set(sessionId, blocked)

  return {
    async remove() {
      await table.delete(sessionId)
    },
    rollback() {
      if (guard.removed.get(sessionId) !== blocked) return
      if (previous) guard.removed.set(sessionId, previous)
      else guard.removed.delete(sessionId)
    },
  }
}
