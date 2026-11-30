import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import vm from 'node:vm'
import ts from 'typescript'

const require = createRequire(import.meta.url)

test('keeps the standard lyric view for old and unknown settings', () => {
  const { lyricStyles, resolveLyricStyle } = require('../../.tmp/autotest/src/screens/PlayDetail/lyricStyles.js')
  assert.deepEqual(lyricStyles, ['standard', 'flow', 'monet', 'cappella'])
  for (const style of lyricStyles) assert.equal(resolveLyricStyle(style), style)
  assert.equal(resolveLyricStyle(undefined), 'standard')
  assert.equal(resolveLyricStyle('blank'), 'standard')
})

test('limits word emphasis to the actual timed characters on each wrapped line', () => {
  const { getWordEmphasis } = require('../../.tmp/autotest/src/screens/PlayDetail/lyricStyles.js')
  const words = [
    { start: 0, end: 4, word: { startTime: 700, time: 400 } },
    { start: 4, end: 5, word: { startTime: 1400, time: 0 } },
    { start: 5, end: 7, word: { startTime: 1700, time: 400 } },
  ]
  assert.deepEqual(getWordEmphasis(words, 2, 6, 5000), [
    { start: 0, end: 2, startMs: 5900, endMs: 6100 },
    { start: 3, end: 4, startMs: 6700, endMs: 6900 },
  ])
})

test('explicit seeks immediately re-anchor playing and paused lyric clocks', () => {
  const frames = []
  const position = { value: 0 }
  const source = readFileSync(new URL('../../src/core/player/lyricClock.ts', import.meta.url), 'utf8')
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText
  const env = {
    exports: {},
    require: () => ({
      makeMutable: () => position,
      cancelAnimation: () => frames.push(['cancel']),
      Easing: { linear: 'linear' },
      withTiming: (target) => {
        frames.push(['animateFrom', position.value, 'to', target])
        return position.value
      },
    }),
  }
  vm.runInNewContext(output, env)
  const { syncLyricClock, seekLyricClock } = env.exports
  syncLyricClock(1000, true, 1)
  syncLyricClock(1300, true, 1)
  assert.deepEqual(frames, [['cancel'], ['animateFrom', 1000, 'to', 61000]])
  seekLyricClock(25000, true, 1.5)
  assert.deepEqual(frames.slice(-2), [['cancel'], ['animateFrom', 25000, 'to', 115000]])
  seekLyricClock(200, false, 1.5)
  assert.deepEqual(frames.at(-1), ['cancel'])
  assert.equal(position.value, 200)
})
