import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { SessionDeletionService } from '../lib/deletion.js'

test('preview and delete remove a real JSONL session directory after checking its files', async (t) => {
  const root = await fs.mkdtemp(join(tmpdir(), 'dsh-session-manager-pipeline-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))

  const sessionId = 'session-a'
  const directory = join(root, '--project--', sessionId)
  const file = join(directory, 'session.v4.jsonl.zstd')
  await fs.mkdir(directory, { recursive: true })
  await fs.writeFile(file, 'durable test session')
  await fs.writeFile(join(directory, 'session.lock'), '')

  const header = { id: sessionId, createdAt: 1, cwd: '/project', version: 4, isSeeded: false }
  const snapshot = { header, location: { kind: 'jsonl', path: file } }
  const tracker = { openHandles: new Set(), writers: new Map() }
  const emitted = []
  let readHandleOpened = false
  let writeHandleOpened = false

  const persistence = {
    root,
    tracker,
    async stat(id) {
      return id === sessionId ? snapshot : undefined
    },
    async open(id, access) {
      assert.equal(id, sessionId)
      if (access === 'read') {
        readHandleOpened = true
        return {
          async read() { return { events: [] } },
          async close() {},
        }
      }
      assert.equal(access, 'write')
      writeHandleOpened = true
      return { async close() {} }
    },
  }

  const services = {
    sessionPersistence: persistence,
    sessions: {
      get: () => undefined,
      flush: async () => true,
      store: new Map(),
    },
    sessionQuery: {
      listSessions: async () => [{ header, live: false, persisted: true }],
    },
    workspaceRegistry: {
      list: () => [],
      unarchiveSession: async () => {},
      unpinSession: async () => {},
    },
  }

  const ctx = {
    get(name) { return services[name] },
    emit(...args) { emitted.push(args) },
    logger: { warn() {}, error() {} },
  }

  const service = new SessionDeletionService(ctx)
  assert.equal(service.supportsDeletion(), true)
  const preview = await service.preview(sessionId, 'owner-peer')
  assert.equal(preview.running, false)
  assert.deepEqual(preview.activities, [])
  assert.equal(preview.descendantCount, 0)

  const result = await service.delete(preview.token, 'owner-peer')
  assert.deepEqual(result, { deletedIds: [sessionId], descendantCount: 0, cleanupWarnings: [] })
  assert.equal(readHandleOpened, true)
  assert.equal(writeHandleOpened, true)
  await assert.rejects(fs.stat(file), { code: 'ENOENT' })
  await assert.rejects(fs.stat(directory), { code: 'ENOENT' })
  assert.deepEqual(emitted, [['api-session/removed', sessionId]])
})
