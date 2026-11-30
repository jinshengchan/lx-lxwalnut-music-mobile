import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import vm from 'node:vm'
import ts from 'typescript'

const require = createRequire(import.meta.url)

test('keeps the standard lyric view for old and unknown settings', () => {
  const { lyricStyles, resolveLyricStyle } = require('../../.tmp/autotest/src/screens/PlayDetail/lyricStyles.js')
  assert.deepEqual(lyricStyles, [
    'standard', 'flow', 'monet', 'cappella', 'claddagh', 'partita', 'tilt', 'cadenza', 'fume',
  ])
  for (const style of lyricStyles) assert.equal(resolveLyricStyle(style), style)
  assert.equal(resolveLyricStyle(undefined), 'standard')
  assert.equal(resolveLyricStyle('blank'), 'standard')
})


test('tracks nearby rows and reduces tilt on a narrow view or long line', () => {
  const { lyricRowOffset, lyricRowPose } = require('../../.tmp/autotest/src/screens/PlayDetail/lyricStyles.js')
  assert.equal(lyricRowOffset('standard', 11, 10), 0)
  assert.equal(lyricRowOffset('claddagh', 11, 10), 1)
  assert.equal(lyricRowOffset('claddagh', 20, 10), 3)
  assert.equal(lyricRowOffset('partita', 1, 10), -3)
  assert.equal(lyricRowOffset('tilt', 0, -1), 3)
  assert.ok(lyricRowPose('claddagh', 1, false).opacity > lyricRowPose('claddagh', 2, false).opacity)
  assert.ok(lyricRowPose('partita', 1, false).x > lyricRowPose('partita', -1, false).x)
  assert.ok(Math.abs(lyricRowPose('tilt', 1, true).rotation) < Math.abs(lyricRowPose('tilt', 1, false).rotation))
})

test('groups real timed words into a bounded set of blocks', () => {
  const { makeLyricBlocks } = require('../../.tmp/autotest/src/screens/PlayDetail/lyricStyles.js')
  const words = [...'一二三四五六七八九十'].map((text, i) => ({ text, startTime: i * 300, time: 200 }))
  const text = words.map((word) => word.text).join('')
  const blocks = makeLyricBlocks(text, words, 2000)
  assert.equal(blocks.length, 6)
  assert.equal(blocks.map((block) => block.text).join(''), text)
  assert.deepEqual(blocks[0], { text: '一', startMs: 2000, endMs: 2200 })
  assert.deepEqual(blocks.at(-1), { text: '九十', startMs: 4400, endMs: 4900 })
  words[8].time = 900
  assert.equal(makeLyricBlocks(text, words, 2000).at(-1).endMs, 5300)
})

test('preserves plain, mixed and wrapped text without inventing word timing', () => {
  const { makeLyricBlocks } = require('../../.tmp/autotest/src/screens/PlayDetail/lyricStyles.js')
  const text = ' 夜空下 café 👨‍👩‍👧‍👦  Moon '
  const blocks = makeLyricBlocks(text, [{ text: 'wrong', startTime: 0, time: 100 }], 10000)
  assert.equal(blocks.map((block) => block.text).join(''), text)
  assert.ok(blocks.some((block) => block.text.includes('👨‍👩‍👧‍👦')))
  assert.ok(blocks.every((block) => block.startMs == null && block.endMs == null))
  assert.deepEqual(makeLyricBlocks('  ', null, 10000), [])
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
