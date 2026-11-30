import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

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
