import assert from 'node:assert/strict'
import test from 'node:test'

test('the browser module registers a client plugin factory', async (t) => {
  let definition
  const previousWindow = globalThis.window
  globalThis.window = {
    __ModuleLoader__: {
      load(value) { definition = value },
    },
  }
  t.after(() => {
    if (previousWindow === undefined) delete globalThis.window
    else globalThis.window = previousWindow
  })

  const url = new URL('../client.js', import.meta.url)
  url.searchParams.set('test', String(Date.now()))
  await import(url.href)

  assert.equal(definition.id, '@xk8k/dsh-session-manager')
  const react = {
    createElement() {},
    useEffect() {},
    useRef() {},
    useState() {},
  }
  const plugin = definition.factory((name) => {
    if (name === 'react') return react
    throw new Error(`unexpected Client module: ${name}`)
  })
  assert.equal(typeof plugin.apply, 'function')
  assert.ok(plugin.inject.includes('sessions'))
  assert.ok(plugin.inject.includes('uiWorkspace'))
})
