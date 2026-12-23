import { randomUUID } from 'node:crypto'
import { DeletionError } from './errors.js'
import { beginProjectionCacheDeletion } from './projection-cache.js'
import {
  assertSessionId,
  inspectSessionDirectory,
  removeArtifacts,
  removeLockAndEmptyDirectory,
  resolveArtifactDirectory,
} from './session-files.js'

const PREVIEW_TTL_MS = 2 * 60 * 1000
const PREVIEW_LIMIT = 256
const STOP_TIMEOUT_MS = 5_000
const ACTIVITY_LABEL_LIMIT = 200
const INTERNAL_ORIGINS = new Set(['subagent', 'side'])

function service(ctx, name) {
  return typeof ctx.get === 'function' ? ctx.get(name) : ctx[name]
}

function isRunning(ctx, sessionId) {
  const agent = service(ctx, 'agents')?.get?.(sessionId)
  const session = service(ctx, 'sessions')?.get?.(sessionId)
  return agent?.status === 'running' || agent?.busy === true || session?.activeTurn != null
}

function bounded(operation, milliseconds, code) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new DeletionError(code, 'The deletion step did not finish in time', { status: 504 })),
      milliseconds,
    )
  })
  return Promise.race([Promise.resolve(operation), timeout]).finally(() => clearTimeout(timer))
}

function asDeletionError(error) {
  if (error instanceof DeletionError) return error
  return new DeletionError('internal-error', error instanceof Error ? error.message : String(error), {
    status: 500,
    cause: error,
  })
}

/**
 * Whether every dependency the actual deletion boundary relies on is present.
 * This is intentionally structural: the current version's storage adapter is
 * the only one whose writer lifecycle this plugin knows how to release.
 */
export function deletionSupport(ctx) {
  const persistence = service(ctx, 'sessionPersistence')
  const sessions = service(ctx, 'sessions')
  const query = service(ctx, 'sessionQuery')
  const workspaces = service(ctx, 'workspaceRegistry')
  const cache = service(ctx, 'sessionProjectionCache')

  if (
    !persistence
    || typeof persistence.root !== 'string'
    || typeof persistence.stat !== 'function'
    || typeof persistence.open !== 'function'
    || !persistence.tracker
    || typeof persistence.tracker.openHandles?.has !== 'function'
    || typeof persistence.tracker.writers?.get !== 'function'
  ) return false
  if (
    !sessions
    || typeof sessions.get !== 'function'
    || typeof sessions.flush !== 'function'
    || typeof sessions.store?.get !== 'function'
  ) return false
  if (!query || typeof query.listSessions !== 'function') return false
  if (
    !workspaces
    || typeof workspaces.list !== 'function'
    || typeof workspaces.unarchiveSession !== 'function'
    || typeof workspaces.unpinSession !== 'function'
  ) return false
  if (cache && typeof cache.requireTable !== 'function' && cache.table === undefined) return false
  return true
}

function lifecycleSignature(record) {
  const header = record.header
  return [record.id, header.createdAt ?? null, header.cwd ?? null, header.isSeeded ?? false, header.version ?? null]
}

function sameStrings(left, right) {
  if (left.length !== right.length) return false
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) return false
  }
  return true
}

function activitiesOf(ctx, sessionId) {
  if (typeof ctx.waterfall !== 'function') return Promise.resolve([])
  return ctx.waterfall('workspace/session-activity', { sessionId }, () => Promise.resolve([]))
}

function normalizeActivities(activities) {
  if (!Array.isArray(activities)) return []
  const normalized = []
  for (const activity of activities) {
    if (!activity || typeof activity.kind !== 'string' || activity.kind.length === 0) continue
    if (!Array.isArray(activity.items)) {
      normalized.push({ kind: activity.kind })
      continue
    }
    const items = []
    for (const item of activity.items) {
      if (!item || typeof item.id !== 'string' || item.id.length === 0) continue
      const clean = { id: item.id }
      if (typeof item.label === 'string' && item.label.length > 0) {
        clean.label = item.label.slice(0, ACTIVITY_LABEL_LIMIT)
      }
      items.push(clean)
    }
    normalized.push({ kind: activity.kind, items })
  }
  return normalized
}

function activityKey(activities) {
  return JSON.stringify(activities
    .map(activity => JSON.stringify([
      activity.kind,
      (activity.items ?? []).map(item => item.id).sort(),
    ]))
    .sort())
}

function mergeActivities(activities) {
  const byKind = new Map()
  for (const activity of activities) {
    let group = byKind.get(activity.kind)
    if (group === undefined) {
      group = { kind: activity.kind, items: new Map() }
      byKind.set(activity.kind, group)
    }
    for (const item of activity.items ?? []) {
      if (!group.items.has(item.id)) group.items.set(item.id, item)
    }
  }
  return [...byKind.values()].map((group) => {
    const items = [...group.items.values()]
    return items.length === 0 ? { kind: group.kind } : { kind: group.kind, items }
  })
}

async function readActivities(ctx, sessionIds) {
  const activities = []
  for (const sessionId of sessionIds) {
    const raw = await bounded(activitiesOf(ctx, sessionId), STOP_TIMEOUT_MS, 'session-busy')
    activities.push(...normalizeActivities(raw))
  }
  // Subagent providers report descendants for every reporting session, so the
  // same activity can arrive through both a parent and its child.
  return mergeActivities(activities)
}

function agentOf(ctx, sessionId) {
  try {
    return service(ctx, 'agents')?.get?.(sessionId)
  } catch {
    return undefined
  }
}

async function quiesceSession(ctx, sessionId) {
  const agent = agentOf(ctx, sessionId)
  let active = isRunning(ctx, sessionId)
  let activities
  try {
    activities = await readActivities(ctx, [sessionId])
  } catch (error) {
    throw new DeletionError('session-busy', 'The session activity could not be inspected', {
      status: 409,
      cause: error,
    })
  }
  if (!active && activities.length === 0) return

  if (typeof agent?.cancel === 'function') {
    await bounded(agent.cancel({ kind: 'disposed' }), STOP_TIMEOUT_MS, 'session-busy')
  }

  // workspace/session-stop is the lifecycle waterfall for session-owned
  // activity other than the main driver (terminals, jobs, and similar).
  if (typeof ctx.parallel === 'function') {
    try {
      await bounded(ctx.parallel('workspace/session-stop', { sessionId }), STOP_TIMEOUT_MS, 'session-busy')
    } catch (error) {
      throw new DeletionError('session-busy', 'The session could not be stopped', { status: 409, cause: error })
    }
  }

  if (typeof agent?.whenIdle === 'function') {
    await bounded(agent.whenIdle(), STOP_TIMEOUT_MS, 'session-busy')
  }

  let remaining
  try {
    remaining = await readActivities(ctx, [sessionId])
  } catch (error) {
    throw new DeletionError('session-busy', 'The session activity could not be confirmed after stopping it', {
      status: 409,
      cause: error,
    })
  }
  if (isRunning(ctx, sessionId) || remaining.length > 0) {
    throw new DeletionError('session-busy', 'The session is still active and was not deleted', { status: 409 })
  }
}

function writeHandlesOf(ctx, sessionId) {
  const handles = new Set()
  const tracker = service(ctx, 'sessionPersistence')?.tracker
  const direct = tracker?.writers?.get?.(sessionId)
  if (direct) handles.add(direct)
  if (tracker?.openHandles && typeof tracker.openHandles[Symbol.iterator] === 'function') {
    for (const handle of tracker.openHandles) {
      if (handle.id === sessionId && handle.access === 'write') handles.add(handle)
    }
  }
  return [...handles]
}

async function verifyReadable(ctx, sessionId) {
  const persistence = service(ctx, 'sessionPersistence')
  let handle
  try {
    handle = await persistence.open(sessionId, 'read')
    await handle.read(0, undefined, {})
  } catch (error) {
    if (error?.name === 'SessionPersistenceCorruptionError') {
      throw new DeletionError('session-corrupt', 'The stored session failed validation and was left unchanged', {
        status: 409,
        cause: error,
      })
    }
    throw new DeletionError('session-unreadable', 'The stored session could not be verified and was left unchanged', {
      status: 409,
      cause: error,
    })
  } finally {
    if (handle) {
      try {
        await handle.close()
      } catch {
        // A read handle owns no write lease; failure to close it does not
        // authorize deleting anything and is reported by the next open.
      }
    }
  }
}

async function closeWriteHandles(ctx, sessionId, initial) {
  const handles = new Set([...initial, ...writeHandlesOf(ctx, sessionId)])
  for (const handle of handles) {
    if (typeof handle.close !== 'function') {
      throw new DeletionError('writer-unsupported', 'A session writer cannot be closed safely', { status: 409 })
    }
    await bounded(handle.close(), STOP_TIMEOUT_MS, 'session-busy')
  }
  if (writeHandlesOf(ctx, sessionId).length > 0) {
    throw new DeletionError('session-busy', 'A session writer is still owned after closing', { status: 409 })
  }
}

function evictAgent(ctx, sessionId, agent) {
  const agents = service(ctx, 'agents')
  if (!agents || !agent) return
  const entry = agents.store?.get?.(sessionId)
  if (!entry || (entry.agent !== undefined && entry.agent !== agent)) return
  if (typeof agents.detachEntered === 'function') {
    agents.detachEntered(entry)
  } else if (typeof agents.store?.delete === 'function') {
    agents.store.delete(sessionId)
  } else {
    throw new DeletionError('agent-still-registered', 'The idle Agent could not be released safely', { status: 409 })
  }
}

function workspaceMemberIds(entity) {
  if (!entity) return []
  const record = entity.record
  if (record && Array.isArray(record.sessionIds)) return record.sessionIds
  const ids = entity.sessionIds
  if (Array.isArray(ids)) return ids
  if (typeof ids === 'function') {
    try {
      const value = ids()
      if (Array.isArray(value)) return value
    } catch {
      // A stale workspace index is not a reason to skip cleanup.
    }
  }
  return []
}

async function cleanupWorkspaceReferences(ctx, sessionId) {
  const warnings = []
  const registry = service(ctx, 'workspaceRegistry')
  try {
    if (!registry) throw new Error('workspaceRegistry is unavailable')
    for (const entity of registry.list()) {
      if (workspaceMemberIds(entity).includes(sessionId) && typeof entity.detachSession === 'function') {
        await entity.detachSession(sessionId)
      }
    }
    await registry.unarchiveSession(sessionId)
    await registry.unpinSession(sessionId)
  } catch (error) {
    warnings.push('workspace-references')
    ctx.logger?.warn?.(`session-manager: workspace cleanup for "${sessionId}" failed: ${String(error)}`)
  }
  return warnings
}

const ERROR_STATUS = new Map([
  ['bad-session-id', 400],
  ['invalid-body', 400],
  ['session-not-found', 404],
  ['session-hidden', 400],
  ['unsupported-storage', 409],
  ['non-jsonl-storage', 409],
  ['session-busy', 409],
  ['writer-unsupported', 409],
  ['agent-still-registered', 409],
])

function statusFor(code) {
  return ERROR_STATUS.get(code) ?? 500
}

/**
 * One Host-side deletion owner. Preview tokens are process-local and
 * task-local; no deleted state is persisted. Actual mutations are serialized
 * so two tabs cannot dismantle the same id at once.
 */
export class SessionDeletionService {
  constructor(ctx) {
    this.ctx = ctx
    this.previews = new Map()
    this.queue = Promise.resolve()
  }

  supportsDeletion() {
    return deletionSupport(this.ctx)
  }

  async planFor(rootId) {
    assertSessionId(rootId)
    const query = service(this.ctx, 'sessionQuery')
    if (!query || typeof query.listSessions !== 'function') {
      throw new DeletionError('unsupported-storage', 'The session catalog is unavailable', { status: 409 })
    }
    const records = await query.listSessions()
    const byId = new Map(records.map(record => [record.header.id, record]))
    const root = byId.get(rootId)
    if (!root) {
      throw new DeletionError('session-not-found', 'The session no longer exists', { status: 404 })
    }
    if (INTERNAL_ORIGINS.has(root.header.origin)) {
      throw new DeletionError('session-hidden', 'An internal child session is not deleted on its own', { status: 400 })
    }

    const children = new Map()
    for (const record of records) {
      const parent = record.header.parentSession
      if (parent === undefined) continue
      const list = children.get(parent) ?? []
      list.push(record)
      children.set(parent, list)
    }
    for (const list of children.values()) {
      list.sort((left, right) => (
        left.header.createdAt - right.header.createdAt || left.header.id.localeCompare(right.header.id)
      ))
    }

    const included = new Set([rootId])
    const queue = [rootId]
    for (let index = 0; index < queue.length; index += 1) {
      const parentId = queue[index]
      for (const child of children.get(parentId) ?? []) {
        if (!INTERNAL_ORIGINS.has(child.header.origin)) continue
        included.add(child.header.id)
        queue.push(child.header.id)
      }
    }

    const ordered = []
    const visit = (sessionId) => {
      for (const child of children.get(sessionId) ?? []) {
        if (included.has(child.header.id)) visit(child.header.id)
      }
      ordered.push(sessionId)
    }
    visit(rootId)

    const catalog = [...included]
      .map(id => recordFor(id))
      .sort((left, right) => left.id.localeCompare(right.id))
    const structuralKey = JSON.stringify(catalog.map(lifecycleSignature))
    const runningIds = ordered.filter(id => isRunning(this.ctx, id)).sort()
    return { rootId, ordered, records: byId, structuralKey, runningIds }

    function recordFor(id) {
      const record = byId.get(id)
      return {
        id,
        header: record.header,
      }
    }
  }

  async validateStorage(plan) {
    if (!this.supportsDeletion()) {
      throw new DeletionError('unsupported-storage', 'The active DSH storage cannot be deleted safely', { status: 409 })
    }
    const persistence = service(this.ctx, 'sessionPersistence')
    for (const sessionId of plan.ordered) {
      const info = await resolveArtifactDirectory(persistence, sessionId)
      await inspectSessionDirectory(info.directory)
    }
  }

  async preview(sessionId, peerId) {
    assertSessionId(sessionId)
    if (typeof peerId !== 'string' || peerId.length === 0) {
      throw new DeletionError('forbidden', 'A current owner peer is required', { status: 403 })
    }
    const plan = await this.planFor(sessionId)
    await this.validateStorage(plan)
    const activities = await readActivities(this.ctx, plan.ordered)
    const now = Date.now()
    for (const [key, value] of this.previews) {
      if (value.expiresAt <= now) this.previews.delete(key)
    }
    while (this.previews.size >= PREVIEW_LIMIT) {
      this.previews.delete(this.previews.keys().next().value)
    }
    const token = randomUUID()
    const expiresAt = now + PREVIEW_TTL_MS
    this.previews.set(token, {
      rootId: sessionId,
      peerId,
      structuralKey: plan.structuralKey,
      runningIds: plan.runningIds,
      activityKey: activityKey(activities),
      expiresAt,
    })
    return {
      token,
      expiresAt,
      running: plan.runningIds.length > 0 || activities.length > 0,
      descendantCount: plan.ordered.length - 1,
      activities,
    }
  }

  delete(token, peerId) {
    if (typeof token !== 'string' || token.length === 0) {
      throw new DeletionError('invalid-preview', 'A deletion preview is required', { status: 400 })
    }
    const preview = this.previews.get(token)
    if (!preview) {
      throw new DeletionError('preview-expired', 'The deletion preview is no longer valid', { status: 410 })
    }
    if (preview.peerId !== peerId) {
      throw new DeletionError('forbidden', 'This deletion preview belongs to another peer', { status: 403 })
    }
    if (preview.expiresAt <= Date.now()) {
      this.previews.delete(token)
      throw new DeletionError('preview-expired', 'The deletion preview has expired', { status: 410 })
    }
    // Consume even if the operation later fails: a retry needs a fresh preview.
    this.previews.delete(token)
    const run = this.queue.then(() => this.deleteLocked(preview))
    this.queue = run.then(() => undefined, () => undefined)
    return run
  }

  async deleteLocked(preview) {
    const { ordered, structuralKey, runningIds } = await this.recheck(preview, true)
    const planAfterStop = await this.stopAndRecheck(preview, ordered, structuralKey)
    let deletedIds = []
    const warnings = []
    try {
      for (let index = 0; index < planAfterStop.ordered.length; index += 1) {
        const sessionId = planAfterStop.ordered[index]
        const result = await this.deleteOne(sessionId)
        deletedIds.push(sessionId)
        warnings.push(...result.warnings)
      }
    } catch (error) {
      const cause = asDeletionError(error)
      const remainingIds = planAfterStop.ordered.slice(deletedIds.length)
      if (deletedIds.length > 0) {
        throw new DeletionError('partial-failure', 'Some internal child sessions were deleted, but the deletion did not finish', {
          status: 409,
          details: {
            deletedIds,
            remainingIds,
            causeCode: cause.code,
            cleanupWarnings: [...new Set(warnings)],
          },
          cause,
        })
      }
      throw new DeletionError(cause.code, cause.message, {
        status: cause.status ?? statusFor(cause.code),
        details: {
          deletedIds,
          remainingIds,
          cleanupWarnings: [...new Set(warnings)],
          ...(cause.details === undefined ? {} : cause.details),
        },
        cause,
      })
    }
    return {
      deletedIds,
      descendantCount: deletedIds.length - 1,
      cleanupWarnings: [...new Set(warnings)],
    }
  }

  async recheck(preview, includeRunning) {
    const plan = await this.planFor(preview.rootId)
    if (plan.structuralKey !== preview.structuralKey) {
      throw new DeletionError('preview-stale', 'The session or its internal children changed', { status: 409 })
    }
    if (includeRunning) {
      if (!sameStrings(plan.runningIds, preview.runningIds)) {
        throw new DeletionError('preview-stale', 'The session activity changed', { status: 409 })
      }
      const activities = await readActivities(this.ctx, plan.ordered)
      if (activityKey(activities) !== preview.activityKey) {
        throw new DeletionError('preview-stale', 'The session activity changed', { status: 409 })
      }
    }
    return plan
  }

  async stopAndRecheck(preview, ordered, structuralKey) {
    for (const sessionId of [...ordered].reverse()) {
      await quiesceSession(this.ctx, sessionId)
    }
    const plan = await this.recheck({ ...preview, structuralKey }, false)
    if (plan.runningIds.length > 0) {
      throw new DeletionError('session-busy', 'A session became active while stopping', { status: 409 })
    }
    if ((await readActivities(this.ctx, plan.ordered)).length > 0) {
      throw new DeletionError('session-busy', 'A session activity became active while stopping', { status: 409 })
    }
    return plan
  }

  async deleteOne(sessionId) {
    const ctx = this.ctx
    const persistence = service(ctx, 'sessionPersistence')
    const sessions = service(ctx, 'sessions')
    const projectionCache = service(ctx, 'sessionProjectionCache')
    const live = sessions.get(sessionId)
    const initialWriters = writeHandlesOf(ctx, sessionId)
    let projection
    let artifactTouched = false
    let detached = false
    const warnings = []

    try {
      const before = await resolveArtifactDirectory(persistence, sessionId)
      const beforeListing = await inspectSessionDirectory(before.directory)
      if (beforeListing.artifacts.length === 0) {
        throw new DeletionError('session-not-found', 'No DSH session artifact remains to delete', { status: 404 })
      }
      await verifyReadable(ctx, sessionId)
      const header = live?.header ?? before.snapshot.header
      projection = beginProjectionCacheDeletion(projectionCache, sessionId, header)

      const agent = agentOf(ctx, sessionId)
      await quiesceSession(ctx, sessionId)
      evictAgent(ctx, sessionId, agent)

      if (live) {
        await bounded(sessions.flush(live), STOP_TIMEOUT_MS, 'session-busy')
        const entry = sessions.store.get(sessionId)
        if (!entry || typeof entry.detach !== 'function') {
          throw new DeletionError('unsupported-storage', 'The live session cannot be detached safely', { status: 409 })
        }
        await entry.detach()
        detached = true
      }

      await closeWriteHandles(ctx, sessionId, initialWriters)

      // Acquire the backend's own cross-process write lock. This catches a
      // writer in another DSH process before a single byte is unlinked.
      let sentinel
      let sentinelClosed = false
      try {
        sentinel = await persistence.open(sessionId, 'write')
      } catch (error) {
        if (error?.name === 'SessionAlreadyOwnedError') {
          throw new DeletionError('session-busy', 'Another writer owns the session', { status: 409, cause: error })
        }
        throw new DeletionError('session-reopen-failed', 'The closed session could not be verified for deletion', {
          status: 409,
          cause: error,
        })
      }

      try {
        const info = await resolveArtifactDirectory(persistence, sessionId)
        await inspectSessionDirectory(info.directory)
        await removeArtifacts(info.directory, [...new Set(
          (await inspectSessionDirectory(info.directory)).artifacts,
        )])
        artifactTouched = true
      } finally {
        try {
          await bounded(sentinel.close(), STOP_TIMEOUT_MS, 'session-busy')
          sentinelClosed = true
        } catch (error) {
          if (artifactTouched) {
            warnings.push('session-lock-release')
            ctx.logger?.warn?.(`session-manager: write lock release for "${sessionId}" failed: ${String(error)}`)
          } else {
            throw error
          }
        }
      }

      if (sentinelClosed) {
        try {
          await removeLockAndEmptyDirectory(before.directory)
        } catch (error) {
          warnings.push('session-directory')
          ctx.logger?.warn?.(`session-manager: session directory cleanup for "${sessionId}" failed: ${String(error)}`)
        }
      }

      if (projection) {
        try {
          await projection.remove()
        } catch (error) {
          warnings.push('projection-cache')
          ctx.logger?.warn?.(`session-manager: projection cache cleanup for "${sessionId}" failed: ${String(error)}`)
        }
      }

      warnings.push(...await cleanupWorkspaceReferences(ctx, sessionId))

      if (!detached) {
        try {
          ctx.emit('api-session/removed', sessionId)
        } catch (error) {
          warnings.push('session-list-refresh')
          ctx.logger?.warn?.(`session-manager: session list notification for "${sessionId}" failed: ${String(error)}`)
        }
      }

      return { sessionId, warnings }
    } catch (error) {
      if (error?.details?.removed?.length > 0) artifactTouched = true
      if (!artifactTouched) projection?.rollback()
      throw error
    }
  }
}
