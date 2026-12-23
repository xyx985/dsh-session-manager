import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import test from 'node:test'
import {
  inspectSessionDirectory,
  removeArtifacts,
  removeLockAndEmptyDirectory,
  resolveArtifactDirectory,
} from '../lib/session-files.js'

async function fixture(t) {
  const root = await fs.mkdtemp(join(tmpdir(), 'dsh-session-manager-test-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const directory = join(root, '--project--', 'session-a')
  await fs.mkdir(directory, { recursive: true })
  const file = join(directory, 'session.v4.jsonl.zstd')
  await fs.writeFile(file, 'test')
  await fs.writeFile(join(directory, 'session.lock'), '')
  return { root, directory, file }
}

test('invalid session ids do not reach path construction', async (t) => {
  const { root, file } = await fixture(t)
  const persistence = {
    root,
    async stat(id) {
      return { header: { id }, location: { kind: 'jsonl', path: file } }
    },
  }
  for (const id of ['', '.', '..', 'a/b', 'a\\b', 'a\0b']) {
    await assert.rejects(() => resolveArtifactDirectory(persistence, id), { code: 'bad-session-id' })
  }
})

test('only known regular artifacts are accepted and removable', async (t) => {
  const { root, directory, file } = await fixture(t)
  const persistence = {
    root,
    async stat(id) {
      return { header: { id }, location: { kind: 'jsonl', path: file } }
    },
  }
  const info = await resolveArtifactDirectory(persistence, 'session-a')
  assert.equal(info.directory, await fs.realpath(directory))
  assert.deepEqual((await inspectSessionDirectory(directory)).artifacts, ['session.v4.jsonl.zstd'])
  await removeArtifacts(directory, ['session.v4.jsonl.zstd'])
  await assert.rejects(() => fs.lstat(file), { code: 'ENOENT' })
  await removeLockAndEmptyDirectory(directory)
  await assert.rejects(() => fs.lstat(directory), { code: 'ENOENT' })
})

test('unknown files make the directory refuse deletion', async (t) => {
  const { directory } = await fixture(t)
  await fs.writeFile(join(directory, 'notes.txt'), 'keep')
  await assert.rejects(() => inspectSessionDirectory(directory), { code: 'unknown-session-files' })
})

test('a symlinked child cannot redirect artifact deletion', async (t) => {
  const { root, file } = await fixture(t)
  const persistence = {
    root,
    async stat(id) {
      return { header: { id }, location: { kind: 'jsonl', path: file } }
    },
  }
  const info = await resolveArtifactDirectory(persistence, 'session-a')
  assert.equal(info.file.endsWith('session.v4.jsonl.zstd'), true)

  const badProject = join(root, '--bad--')
  await fs.symlink('--project--', badProject)
  const fakePath = join(badProject, 'session-a', 'session.v4.jsonl.zstd')
  const badPersistence = {
    root,
    async stat(id) {
      return { header: { id }, location: { kind: 'jsonl', path: fakePath } }
    },
  }
  await assert.rejects(() => resolveArtifactDirectory(badPersistence, 'session-a'), { code: 'unsafe-artifact-path' })
})
