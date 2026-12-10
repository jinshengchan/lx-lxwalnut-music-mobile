import assert from 'node:assert/strict'
import { test } from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'
import { readFileSync } from 'node:fs'
import { adaptKineticSource, replaceJizuraMarker } from '../folia-renderer/jizuraBuild.mjs'

test('JIZURA adapter refuses to patch a missing or duplicated upstream marker', () => {
  assert.equal(replaceJizuraMarker('abc', 'b', '$&'), 'a$&c')
  assert.throws(() => replaceJizuraMarker('abc', 'd', 'x'), /anchor changed/)
  assert.throws(() => replaceJizuraMarker('abbc', 'b', 'x'), /anchor changed/)
  assert.throws(() => adaptKineticSource('export default Something;', 'VisualizerKinetic.tsx'), /anchor changed/)
})

test('JIZURA extra effects are opt-in, persist, and update from the other WebView', () => {
  const source = readFileSync(new URL('../folia-renderer/jizuraPreference.ts', import.meta.url), 'utf8')
  const js = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
  } }).outputText
  const values = new Map()
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  }
  function webView() {
    const window = new EventTarget()
    const api = {}
    let read, cleanup, signals = 0
    vm.runInNewContext(js, {
      exports: api, Event, window, localStorage: storage,
      require: () => ({ useSyncExternalStore: (subscribe, get) => {
        cleanup ??= subscribe(() => { signals++ })
        read = get
        return get()
      } }),
    })
    assert.equal(api.useJizuraExtraEffects(), storage.getItem('lx_folia_jizura_extra_effects') === '1')
    return { api, window, read, signals: () => signals, cleanup }
  }
  function storageEvent(window, key) {
    const event = new Event('storage')
    Object.defineProperty(event, 'key', { value: key })
    window.dispatchEvent(event)
  }
  const player = webView(), settings = webView()
  assert.equal(player.read(), false)
  settings.api.setJizuraExtraEffects(true)
  assert.equal(settings.read(), true)
  assert.equal(settings.signals(), 1)
  storageEvent(player.window, 'unrelated')
  assert.equal(player.signals(), 0)
  storageEvent(player.window, 'lx_folia_jizura_extra_effects')
  assert.equal(player.read(), true)
  assert.equal(player.signals(), 1)
  assert.equal(webView().read(), true)
  settings.api.setJizuraExtraEffects(false)
  storageEvent(player.window, 'lx_folia_jizura_extra_effects')
  assert.equal(player.read(), false)
  player.cleanup()
  settings.cleanup()
})
