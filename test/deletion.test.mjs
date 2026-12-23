import assert from 'node:assert/strict'
import test from 'node:test'
import { SessionDeletionService } from '../lib/deletion.js'
import { beginProjectionCacheDeletion } from '../lib/projection-cache.js'

function record(id, createdAt, extra = {}) {
  return {
    header: {
      id,
      createdAt,
      cwd: '/project',
      version: 4,
      isSeeded: false,
      ...extra,
    },
  }
}

function fakeContext(records, activityBySession = {}) {
  const map = new Map(records.map(row => [row.header.id, row]))
  const sessions = {
    get: id => map.get(id)?.live ?? undefined,
    store: new Map(),
    flush: async () => true,
  }
  return {
    get(name) {
      if (name === 'sessionQuery') return { listSessions: async () => [...map.values()] }
      if (name === 'agents') return { get: id => map.get(id)?.agent }
      if (name === 'sessions') return sessions
      return undefined
    },
    waterfall(name, input) {
      if (name === 'workspace/session-activity') {
        return Promise.resolve(activityBySession[input.sessionId] ?? [])
      }
      return Promise.resolve([])
    },
  }
}

test('the plan keeps internal children and leaves ordinary forks alone', async () => {
  const records = [
    record('root', 1),
    record('sub', 2, { parentSession: 'root', origin: 'subagent' }),
    record('sub-sub', 3, { parentSession: 'sub', origin: 'subagent' }),
    record('side', 4, { parentSession: 'root', origin: 'side' }),
    record('fork', 5, { parentSession: 'root', isSeeded: true }),
    record('rewind', 6, { parentSession: 'root', origin: 'rewind', isSeeded: true }),
    record('sub-of-fork', 7, { parentSession: 'fork', origin: 'subagent' }),
  ]
  const service = new SessionDeletionService(fakeContext(records))
  const plan = await service.planFor('root')
  assert.deepEqual(plan.ordered, ['sub-sub', 'sub', 'side', 'root'])
  assert.equal(plan.ordered.includes('fork'), false)
  assert.equal(plan.ordered.includes('rewind'), false)
  assert.equal(plan.ordered.includes('sub-of-fork'), false)
})

test('a preview is bound to the peer, expires, and is consumed on use', async () => {
  const records = [record('root', 1)]
  const service = new SessionDeletionService(fakeContext(records))
  service.validateStorage = async () => {}
  const preview = await service.preview('root', 'peer-a')
  assert.equal(preview.descendantCount, 0)
  assert.equal(preview.running, false)
  assert.throws(() => service.delete(preview.token, 'peer-b'), { code: 'forbidden' })
  assert.ok(service.previews.has(preview.token))

  service.queue = Promise.resolve()
  service.recheck = async () => {
    throw Object.assign(new Error('stop here'), { code: 'test-stop' })
  }
  await assert.rejects(() => service.delete(preview.token, 'peer-a'), { code: 'test-stop' })
  assert.equal(service.previews.has(preview.token), false)
  assert.throws(() => service.delete(preview.token, 'peer-a'), { code: 'preview-expired' })
})

test('a changed child set invalidates a preview before stopping or deleting', async () => {
  const records = [record('root', 1), record('was-fork', 2, { parentSession: 'root', isSeeded: true })]
  const service = new SessionDeletionService(fakeContext(records))
  service.validateStorage = async () => {}
  const preview = await service.preview('root', 'peer-a')
  assert.equal(preview.descendantCount, 0)
  records[1].header.origin = 'subagent'
  await assert.rejects(() => service.delete(preview.token, 'peer-a'), { code: 'preview-stale' })
})

test('an expired preview never reaches the deletion body', async () => {
  const service = new SessionDeletionService(fakeContext([record('root', 1)]))
  service.validateStorage = async () => {}
  const preview = await service.preview('root', 'peer-a')
  service.previews.get(preview.token).expiresAt = Date.now() - 1
  assert.throws(() => service.delete(preview.token, 'peer-a'), { code: 'preview-expired' })
})

test('a preview reports workspace activity even when the agent is idle, and activity changes invalidate it', async () => {
  const records = [record('root', 1)]
  const activity = {
    root: [
      { kind: 'job', items: [{ id: 'job-1', label: 'Build' }] },
      { kind: 'schedule', items: [{ id: 'task-1', label: 'Daily report' }] },
    ],
  }
  const service = new SessionDeletionService(fakeContext(records, activity))
  service.validateStorage = async () => {}

  const preview = await service.preview('root', 'peer-a')
  assert.equal(preview.running, true)
  assert.deepEqual(preview.activities, activity.root)
  assert.deepEqual((await service.planFor('root')).runningIds, [])

  activity.root.push({ kind: 'job', items: [{ id: 'job-2', label: 'New job' }] })
  await assert.rejects(() => service.delete(preview.token, 'peer-a'), { code: 'preview-stale' })
})

test('a remaining background job keeps the session busy until stop providers clear it', async () => {
  const records = [record('root', 1)]
  const activity = { root: [{ kind: 'job', items: [{ id: 'job-1', label: 'Build' }] }] }
  const ctx = fakeContext(records, activity)
  ctx.parallel = async () => {}
  const service = new SessionDeletionService(ctx)
  service.validateStorage = async () => {}

  const preview = await service.preview('root', 'peer-a')
  await assert.rejects(() => service.delete(preview.token, 'peer-a'), { code: 'session-busy' })

  ctx.parallel = async () => { activity.root = [] }
  service.deleteOne = async sessionId => ({ sessionId, warnings: [] })
  const stopped = await service.preview('root', 'peer-a')
  const result = await service.delete(stopped.token, 'peer-a')
  assert.deepEqual(result.deletedIds, ['root'])
  assert.equal(result.descendantCount, 0)
})

test('nested subagent activity is merged instead of reported once per reporting session', async () => {
  const records = [
    record('root', 1),
    record('a', 2, { parentSession: 'root', origin: 'subagent' }),
    record('b', 3, { parentSession: 'a', origin: 'subagent' }),
  ]
  const activity = {
    root: [{ kind: 'subagent', items: [{ id: 'b', label: 'B' }] }],
    a: [{ kind: 'subagent', items: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] }],
    b: [{ kind: 'turn' }],
  }
  const service = new SessionDeletionService(fakeContext(records, activity))
  service.validateStorage = async () => {}

  const preview = await service.preview('root', 'peer-a')
  const subagents = preview.activities.filter(entry => entry.kind === 'subagent')
  assert.equal(subagents.length, 1)
  assert.deepEqual(subagents[0].items.map(item => item.id).sort(), ['a', 'b'])
  assert.equal(preview.activities.filter(entry => entry.kind === 'turn').length, 1)
  assert.equal(preview.descendantCount, 2)
})

test('projection cache tombstones block late writes for the deleted lifecycle only', async () => {
  const putCalls = []
  const table = {
    store: new Map([['s', { identity: { createdAt: 1, cwd: '/p', isSeeded: false }, rows: {} }]]),
    get(key) { return this.store.get(key) },
    async put(key, value) {
      putCalls.push([key, value])
      this.store.set(key, value)
    },
    async delete(key) {
      this.store.delete(key)
    },
  }
  const cache = { table }
  const deletion = beginProjectionCacheDeletion(cache, 's', { createdAt: 1, cwd: '/p', isSeeded: false })
  await table.put('s', { identity: { createdAt: 1, cwd: '/p', isSeeded: false }, rows: { x: 1 } })
  assert.equal(putCalls.length, 0)
  await table.put('s', { identity: { createdAt: 2, cwd: '/p', isSeeded: false }, rows: { x: 2 } })
  assert.equal(putCalls.length, 1)
  await deletion.remove()
  assert.equal(table.get('s'), undefined)
})
