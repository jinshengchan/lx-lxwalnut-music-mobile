import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import vm from 'node:vm'

const require = createRequire(import.meta.url)
const load = () => require('../../.tmp/autotest/src/screens/PlayDetail/lyricPv.js')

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
  const html = makeLyricPvHtml('const text = "</script>";', '/* local host */')
  assert.match(html, /default-src 'none'/)
  assert.match(html, /connect-src 'none'/)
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
  assert.match(readFileSync(new URL('LICENSE-JIZURA.txt', root), 'utf8'), /MIT License/)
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
      defaultProject: () => ({ timing: {}, fx: {}, enabled: {} }),
      FXE_ORDER: [],
      LAYOUT_ORDER: [],
      plan: () => ({ W: 640, H: 480, duration: 30 }),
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
  assert.equal(draws - firstFrame, 24)

  send({ type: 'clock', time: -3, playing: true, force: true })
  for (let i = 0; i < 60; i++) {
    clock += 1000 / 60
    frame(clock)
  }
  assert.equal(drawnTime, 0)
})
