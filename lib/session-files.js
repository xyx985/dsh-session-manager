import { promises as fs } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { DeletionError } from './errors.js'

/**
 * A strict name allowlist. Only logs DSH itself creates for this session are
 * removed; anything else in the session directory makes the operation stop.
 */
const CANONICAL_ARTIFACT = /^session(?:\.v\d+)?\.jsonl(?:\.zstd)?$/
const TEMP_ARTIFACT = /^(?:session(?:\.v\d+)?\.jsonl(?:\.zstd)?\.[0-9a-f]{8,64}\.tmp|session\.migration\.[0-9a-f]{8,64}\.jsonl(?:\.zstd)?\.tmp)$/
const SESSION_LOCK = 'session.lock'

export function assertSessionId(value) {
  if (
    typeof value !== 'string'
    || value.length === 0
    || value.length > 256
    || value === '.'
    || value === '..'
    || /[\0\r\n\t/\\]/.test(value)
  ) {
    throw new DeletionError('bad-session-id', 'A safe session id is required', { status: 400 })
  }
  return value
}

function isKnownName(name) {
  return name === SESSION_LOCK || CANONICAL_ARTIFACT.test(name) || TEMP_ARTIFACT.test(name)
}

async function lstatOrThrow(path, code) {
  try {
    return await fs.lstat(path)
  } catch (error) {
    throw new DeletionError(code, `Cannot inspect session path: ${String(error)}`, { status: 409, cause: error })
  }
}

/**
 * Resolve the one directory DSH reports for a session and make sure its
 * lexical path is a strict descendant of the live JSONL root. The trusted
 * configured root may itself be a link; every child below it must be a real
 * directory or file, not a link that could redirect deletion elsewhere.
 *
 * @param {object} persistence the live sessionPersistence service
 * @param {string} sessionId
 * @returns {Promise<{ snapshot: object, directory: string, file: string }>}
 */
export async function resolveArtifactDirectory(persistence, sessionId) {
  assertSessionId(sessionId)
  if (typeof persistence?.root !== 'string' || typeof persistence?.stat !== 'function') {
    throw new DeletionError('unsupported-storage', 'Only DSH JSONL session storage is supported', { status: 409 })
  }

  const snapshot = await persistence.stat(sessionId)
  if (snapshot === undefined) {
    throw new DeletionError('session-not-found', 'The stored session no longer exists', { status: 404 })
  }
  if (snapshot.header?.id !== sessionId) {
    throw new DeletionError('artifact-mismatch', 'The stored header does not match the requested session', { status: 409 })
  }
  if (snapshot.location?.kind !== 'jsonl' || typeof snapshot.location.path !== 'string') {
    throw new DeletionError('unsupported-storage', 'The session is not stored as a DSH JSONL artifact', { status: 409 })
  }

  const root = resolve(persistence.root)
  const candidate = resolve(snapshot.location.path)
  const rel = relative(root, candidate)
  const parts = rel.split(sep)
  if (
    rel === ''
    || isAbsolute(rel)
    || rel === '..'
    || rel.startsWith(`..${sep}`)
    || parts.length !== 3
    || parts.some(part => part === '' || part === '.' || part === '..')
  ) {
    throw new DeletionError('unsafe-artifact-path', 'The session artifact is outside the expected session directory', { status: 409 })
  }

  let realRoot
  try {
    realRoot = await fs.realpath(root)
  } catch (error) {
    throw new DeletionError('unsafe-artifact-path', `Cannot resolve the session root: ${String(error)}`, { status: 409, cause: error })
  }

  let current = realRoot
  for (let index = 0; index < parts.length; index += 1) {
    current = join(current, parts[index])
    const information = await lstatOrThrow(current, 'unsafe-artifact-path')
    if (information.isSymbolicLink()) {
      throw new DeletionError('unsafe-artifact-path', 'The session path contains a symbolic link', { status: 409 })
    }
    if (index < parts.length - 1 ? !information.isDirectory() : !information.isFile()) {
      throw new DeletionError('unsafe-artifact-path', 'The session path is not a regular file in a regular directory', { status: 409 })
    }
  }

  return { snapshot, directory: dirname(current), file: current }
}

/**
 * Return only the known DSH artifacts for this session. Unknown entries are
 * a refusal, not something to blindly delete or ignore.
 */
export async function inspectSessionDirectory(directory) {
  let entries
  try {
    entries = await fs.readdir(directory, { withFileTypes: true })
  } catch (error) {
    throw new DeletionError('artifact-unreadable', `Cannot list session directory: ${String(error)}`, { status: 409, cause: error })
  }

  const artifacts = []
  let hasLock = false
  for (const entry of entries) {
    if (!isKnownName(entry.name)) {
      throw new DeletionError('unknown-session-files', 'The session directory contains files outside the supported DSH set', { status: 409 })
    }
    if (entry.isSymbolicLink()) {
      throw new DeletionError('unsafe-artifact-path', 'A known session file is a symbolic link', { status: 409 })
    }
    const information = await lstatOrThrow(join(directory, entry.name), 'unsafe-artifact-path')
    if (information.isSymbolicLink() || !information.isFile()) {
      throw new DeletionError('unsafe-artifact-path', 'A known session artifact is not a regular file', { status: 409 })
    }
    if (entry.name === SESSION_LOCK) hasLock = true
    else artifacts.push(entry.name)
  }
  return { artifacts: artifacts.sort(), hasLock }
}

/**
 * Remove the already-inspected regular files one at a time. The lock file is
 * deliberately left for after the replacement writer lock has been released.
 */
export async function removeArtifacts(directory, names) {
  const removed = []
  for (const name of names) {
    const path = join(directory, name)
    try {
      const information = await fs.lstat(path)
      if (information.isSymbolicLink() || !information.isFile()) {
        throw new Error('artifact is no longer a regular file')
      }
      await fs.unlink(path)
      removed.push(name)
    } catch (error) {
      throw new DeletionError('artifact-delete-failed', `Could not remove a session artifact: ${String(error)}`, {
        status: 500,
        details: { removed },
        cause: error,
      })
    }
  }
  return removed
}

/** Remove the lock file and then the now-empty session directory, never recursively. */
export async function removeLockAndEmptyDirectory(directory) {
  try {
    const lock = join(directory, SESSION_LOCK)
    const information = await fs.lstat(lock)
    if (!information.isSymbolicLink() && information.isFile()) await fs.unlink(lock)
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }
  try {
    await fs.rmdir(directory)
  } catch (error) {
    if (error?.code !== 'ENOENT' && error?.code !== 'ENOTEMPTY') throw error
  }
}

/** The directory is allowed to contain only the known set. */
export function knownArtifactNamesForTest() {
  return { CANONICAL_ARTIFACT, TEMP_ARTIFACT, SESSION_LOCK }
}
