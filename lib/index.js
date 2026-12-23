import { DeletionError, errorResponse } from './errors.js'
import { SessionDeletionService } from './deletion.js'

const API_PREFIX = '/dsh-session-manager/api'
const MUTATION_HEADER = 'x-dsh-session-manager'
const MUTATION_HEADER_VALUE = 'delete-v1'
const MAX_BODY_BYTES = 8_192

export const inject = [
  'webServer',
  'sessionPersistence',
  'sessions',
  'sessionQuery',
  'workspaceRegistry',
]

function sendJson(response, status, body) {
  response.statusCode = status
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.setHeader('Cache-Control', 'no-store')
  response.end(JSON.stringify(body))
}

function pathnameOf(request) {
  return new URL(request.url ?? '/', 'http://localhost').pathname
}

async function readJson(request) {
  const contentType = String(request.headers['content-type'] ?? '').toLowerCase()
  if (!contentType.startsWith('application/json')) {
    throw new DeletionError('invalid-body', 'A JSON request body is required', { status: 415 })
  }
  let size = 0
  const chunks = []
  for await (const chunk of request) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) {
      throw new DeletionError('invalid-body', 'The request body is too large', { status: 413 })
    }
    chunks.push(chunk)
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new Error('not an object')
    return body
  } catch (error) {
    throw new DeletionError('invalid-body', 'The request body is not a JSON object', { status: 400, cause: error })
  }
}

/**
 * Host half of the bundle. It exposes only deletion capability, preview and
 * delete to the already-authenticated owner; there is deliberately no listing,
 * search, archive or Agent-tool endpoint.
 */
export function apply(ctx) {
  const deletion = new SessionDeletionService(ctx)

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: API_PREFIX,
    auth: 'required',
    handler: async (request, response, ...admittedPeers) => {
      const peer = admittedPeers[0]
      if (!peer || peer.principal?.kind !== 'owner' || typeof peer.id !== 'string') {
        sendJson(response, 403, { ok: false, code: 'forbidden' })
        return
      }

      const path = pathnameOf(request)
      const route = path.startsWith(`${API_PREFIX}/`) ? path.slice(API_PREFIX.length) : undefined

      try {
        if (request.method === 'GET' && route === '/status') {
          sendJson(response, 200, { ok: true, result: { canDelete: deletion.supportsDeletion() } })
          return
        }

        if (request.method !== 'POST' || (route !== '/preview' && route !== '/delete')) {
          sendJson(response, 404, { ok: false, code: 'not-found' })
          return
        }

        if (request.headers[MUTATION_HEADER] !== MUTATION_HEADER_VALUE) {
          sendJson(response, 403, { ok: false, code: 'forbidden' })
          return
        }

        const body = await readJson(request)
        if (route === '/preview') {
          if (typeof body.sessionId !== 'string') {
            throw new DeletionError('bad-session-id', 'sessionId must be a string', { status: 400 })
          }
          const preview = await deletion.preview(body.sessionId, peer.id)
          sendJson(response, 200, { ok: true, result: preview })
          return
        }

        if (typeof body.token !== 'string') {
          throw new DeletionError('invalid-preview', 'token must be a string', { status: 400 })
        }
        const result = await deletion.delete(body.token, peer.id)
        sendJson(response, 200, { ok: true, result })
      } catch (error) {
        const mapped = errorResponse(error)
        if (!(error instanceof DeletionError)) {
          ctx.logger?.error?.(`session-manager: request failed: ${error?.stack ?? String(error)}`)
        }
        if (!response.headersSent) sendJson(response, mapped.status, mapped.body)
      }
    },
  }), 'session-manager deletion API')
}
