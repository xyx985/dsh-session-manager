import assert from 'node:assert/strict'
import test from 'node:test'
import { apply } from '../lib/index.js'

function harness() {
  let route
  const ctx = {
    webServer: {
      register(value) {
        route = value
        return () => {}
      },
    },
    effect(callback) {
      callback()
    },
    get() {
      return undefined
    },
  }
  apply(ctx)
  return route
}

function response() {
  return {
    statusCode: 200,
    headers: {},
    headersSent: false,
    setHeader(name, value) {
      this.headers[name] = value
    },
    end(text) {
      this.body = JSON.parse(text)
      this.headersSent = true
    },
  }
}

const owner = { id: 'owner-peer', principal: { kind: 'owner' } }

test('the deletion route is authenticated and owner-only', async () => {
  const route = harness()
  assert.equal(route.path, '/dsh-session-manager/api')
  assert.equal(route.auth, 'required')

  const anonymous = response()
  await route.handler({ method: 'GET', url: route.path + '/status', headers: {} }, anonymous)
  assert.equal(anonymous.statusCode, 403)
  assert.deepEqual(anonymous.body, { ok: false, code: 'forbidden' })

  const viewer = response()
  await route.handler({ method: 'GET', url: route.path + '/status', headers: {} }, viewer, {
    id: 'viewer-peer',
    principal: { kind: 'viewer' },
  })
  assert.equal(viewer.statusCode, 403)
})

test('mutation routes require the custom same-origin header', async () => {
  const route = harness()
  const rejected = response()
  await route.handler({ method: 'POST', url: route.path + '/preview', headers: {} }, rejected, owner)
  assert.equal(rejected.statusCode, 403)
  assert.deepEqual(rejected.body, { ok: false, code: 'forbidden' })
})

test('status is a regular result envelope', async () => {
  const route = harness()
  const status = response()
  await route.handler({ method: 'GET', url: route.path + '/status', headers: {} }, status, owner)
  assert.equal(status.statusCode, 200)
  assert.deepEqual(status.body, { ok: true, result: { canDelete: false } })
})
