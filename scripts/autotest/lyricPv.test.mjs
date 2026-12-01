import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import vm from 'node:vm'

const require = createRequire(import.meta.url)
const load = () => require('../../.tmp/autotest/src/screens/PlayDetail/lyricPv.js')
const assets = new URL('../../android/app/src/main/assets/lyric-pv/', import.meta.url)

const loadEngine = () => {
  const window = {}
  const document = { createElement: () => ({ getContext: () => ({}) }) }
  vm.runInNewContext(readFileSync(new URL('jizura.js', assets), 'utf8'), { window, document, console })
  return window.J
}

test('uses real timestamps, keeps literal punctuation and groups coincident lyric lines', () => {
  const { makeLyricPvLines } = load()
  const lines = makeLyricPvLines([
    { time: 2100, text: '雨 / 光 | *明*！', extendedLyrics: ['Rain'] },
    { time: 500, text: '开头', extendedLyrics: [] },
    { time: 2100, text: '和声', extendedLyrics: ['Rain', 'Harmony'] },
    { time: 5600, text: '', extendedLyrics: [] },
    { time: NaN, text: '无效', extendedLyrics: [] },
  ])
  assert.deepEqual(lines, [
    { time: 500, text: '开头', subtitles: [] },
    { time: 2100, text: '雨 / 光 | *明*！', subtitles: ['Rain', '和声', 'Harmony'] },
    { time: 5600, text: '', subtitles: [] },
  ])
  assert.deepEqual(makeLyricPvLines([{ time: 0, text: '', extendedLyrics: [] }]), [])
})

test('falls back for oversized lyrics without truncating them in the PV', () => {
  const { makeLyricPvLines } = load()
  assert.deepEqual(makeLyricPvLines([
    { time: 0, text: '长'.repeat(1024), extendedLyrics: [] },
  ]), [])
})

test('the embedded page starts with a network-blocking CSP and embeds only packaged scripts', () => {
  const { makeLyricPvHtml, lyricPvBaseUrl, isLyricPvNavigation } = load()
  const html = makeLyricPvHtml('const text = "</script>";', '/* local host */', { sc: 'd09GMg==' })
  const [, csp] = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/) ?? []
  assert.equal(csp, "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; " +
    "connect-src 'none'; base-uri 'none'; form-action 'none'; font-src https://lx-lyric-pv.invalid/ data:")
  assert.match(html, /font-family:"LX PV sc";font-weight:600;src:url\(data:font\/woff2;base64,d09GMg==\)/)
  assert.throws(() => makeLyricPvHtml('', '', { sc: '/* non-base64 */' }), /Invalid bundled PV font/)
  assert.match(html, /<\\\/script>/)
  assert.ok(isLyricPvNavigation(lyricPvBaseUrl))
  assert.equal(isLyricPvNavigation(lyricPvBaseUrl + 'elsewhere'), false)
  assert.equal(isLyricPvNavigation('https://example.com'), false)
})

test('ships the render-only JIZURA snapshot with its MIT notice', () => {
  const root = new URL('../../android/app/src/main/assets/lyric-pv/', import.meta.url)
  const engine = readFileSync(new URL('jizura.js', root), 'utf8')
  assert.match(engine, /4c8278cef161b38b132055e7b5efa112a5d41790/)
  assert.match(engine, /J\.plan = \(project, audio, suppliedLyrics\)/)
  assert.doesNotMatch(engine, /mp4-muxer|navigator\.mediaDevices/)
  for (const asset of ['jizura.js', 'player.js']) {
    assert.doesNotMatch(readFileSync(new URL(asset, root), 'utf8'),
      /\bfetch\s*\(|XMLHttpRequest|WebSocket|https?:\/\//, asset)
  }
  assert.match(readFileSync(new URL('LICENSE-JIZURA.txt', root), 'utf8'), /MIT License/)
})

test('registers every base group and validates the 18 distinct PV presets', () => {
  const J = loadEngine()
  assert.equal(typeof J.omakase, 'function')
  assert.equal(J.GROUP_KEYS.length, 10)
  const counts = Object.fromEntries(J.GROUP_KEYS.map((group) => [group, J.order(group).length]))
  for (const [group, count] of Object.entries(counts)) assert.ok(count > 0, group)
  assert.ok(Object.values(counts).reduce((sum, count) => sum + count, 0) >= 300)
  assert.equal(J.BASE_STYLES.length, 12)
  for (const style of J.BASE_STYLES) assert.ok(J.STYLES[style], style)
  const { lyricPvPresets, lyricPvFonts } = require('../../.tmp/autotest/src/screens/PlayDetail/lyricPvPresets.js')
  assert.equal(Object.keys(lyricPvPresets).length, 18)
  const visualProfiles = Object.values(lyricPvPresets)
  for (const [id, preset] of Object.entries(lyricPvPresets)) {
    const project = { ...J.defaultProject(), extra: true, wa: false, ...preset.sets }
    assert.ok(J.STYLES[preset.style], id + ' style')
    assert.ok(lyricPvFonts[preset.font], id + ' offline font')
    assert.ok(J.FONTS[preset.font] || preset.font === 'sc', id + ' catalogue font')
    for (const [group, keys] of Object.entries(preset.groups)) {
      const available = J.order(group)
      for (const key of keys) {
        assert.ok(available.includes(key), id + ' ' + group + '.' + key)
        assert.ok(J.randomOk(project, group, key), id + ' disables ' + group + '.' + key)
      }
    }
    for (const other of visualProfiles) {
      if (other === preset) continue
      const visualDifferences = [
        preset.style !== other.style, preset.font !== other.font,
        JSON.stringify(preset.groups.layout) !== JSON.stringify(other.groups.layout),
        JSON.stringify([preset.groups.fx, preset.fx]) !== JSON.stringify([other.groups.fx, other.fx]),
      ]
      assert.ok(visualDifferences.filter(Boolean).length >= 2, id + ' must be distinct')
    }
  }
  for (const { file, license } of Object.values(lyricPvFonts)) {
    assert.equal(readFileSync(new URL('fonts/' + file, assets)).toString('ascii', 0, 4), 'wOF2')
    assert.match(readFileSync(new URL('fonts/' + license, assets), 'utf8'), /SIL OPEN FONT LICENSE/i)
  }
})

test('emphasized text keeps the bundled display face and Chinese fallback', () => {
  const J = loadEngine()
  Object.assign(J.FONTS.reggae, { user: true, family: '"LX PV reggae"' })
  const css = J.varFontCSS('reggae', 40, 0.5)
  assert.match(css, /"LX PV reggae","LX PV sc"/)
})

test('PV clears stale subtitles and keeps its frame cadence on a 60 Hz clock', () => {
  const root = new URL('../../android/app/src/main/assets/lyric-pv/', import.meta.url)
  const listeners = {}
  const subtitle = { textContent: '', hidden: true }
  let clock = 0
  let frame
  let draws = 0
  let drawnTime
  const context = {
    J: {
      defaultProject: () => ({ timing: {}, fx: {}, enabled: { fx: {}, trans: {} } }),
      omakase: () => ({}),
      rng: () => () => 0,
      plan: () => ({ W: 640, H: 480, duration: 30, events: [] }),
      Renderer: class { frame(_, __, time) { draws++; drawnTime = time } },
      cutAt: (_, time) => time < 5
        ? { line: 0, layout: 'center' }
        : time < 20 ? { line: 0, layout: 'interlude' } : { line: 1, layout: 'interlude' },
    },
    document: {
      getElementById: (id) => id === 'subtitle' ? subtitle : { getContext: () => ({}) },
      documentElement: { clientWidth: 640, clientHeight: 480 },
      addEventListener: (event, fn) => { listeners[event] = fn },
    },
    window: { addEventListener() {} },
    performance: { now: () => clock },
    requestAnimationFrame: (callback) => { frame = callback; return 1 },
    cancelAnimationFrame: () => { frame = undefined },
  }
  vm.runInNewContext(readFileSync(new URL('player.js', root), 'utf8'), context)
  const send = (message) => listeners.message({ data: JSON.stringify({ revision: 1, ...message }) })
  send({ type: 'load', lines: [
    { time: 1000, text: '短句', subtitles: ['Short line'] },
    { time: 20000, text: '', subtitles: ['Translation only'] },
  ], clock: { time: 2 } })
  assert.equal(subtitle.textContent, 'Short line')
  send({ type: 'clock', time: 10, force: true })
  assert.equal(subtitle.hidden, true)
  send({ type: 'clock', time: 22, force: true })
  assert.equal(subtitle.textContent, 'Translation only')
  send({ type: 'clock', time: 2, force: true })
  assert.equal(subtitle.textContent, 'Short line')
  send({ type: 'clock', time: 2, playing: true, force: true })
  clock += 1000 / 60
  frame(clock)
  const firstFrame = draws
  for (let i = 0; i < 60; i++) {
    clock += 1000 / 60
    frame(clock)
  }
  assert.equal(draws - firstFrame, 30)

  send({ type: 'clock', time: -3, playing: true, force: true })
  for (let i = 0; i < 60; i++) {
    clock += 1000 / 60
    frame(clock)
  }
  assert.equal(drawnTime, 0)
})
