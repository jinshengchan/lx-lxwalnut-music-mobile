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
    'sonnet', 'diorama', 'hanabi', 'lumiere', 'machi',
    'metaphor', 'nebbia', 'pendolo', 'prompt', 'tempera', 'kinetic',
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
test('gives all ten scene styles bounded, distinct artwork for phone and landscape layouts', () => {
  const { lyricSceneStyles, buildLyricScene, isLyricSceneStyle } =
    require('../../.tmp/autotest/src/screens/PlayDetail/lyricScenes.js')
  assert.equal(lyricSceneStyles.length, 10)
  assert.equal(isLyricSceneStyle('standard'), false)
  for (const [width, height] of [[320, 560], [504, 280]]) {
    const fingerprints = new Set()
    for (const mode of lyricSceneStyles) {
      const scene = buildLyricScene(mode, width, height, 0)
      assert.ok(scene.back.length > 0 && scene.front.length > 0, mode)
      assert.ok(scene.back.length + scene.front.length <= 40, mode)
      fingerprints.add(JSON.stringify(scene))
    }
    assert.equal(fingerprints.size, 10)
  }
})

test('drives fireworks and lighting by real lyric cues and is deterministic after seeking', () => {
  const { getLyricSceneFrame, getSceneWordStarts, makeLyricSceneCue } =
    require('../../.tmp/autotest/src/screens/PlayDetail/lyricScenes.js')
  const words = [{ startTime: 900, time: 400 }, { startTime: 300, time: 200 }, { startTime: -1, time: 20 }]
  const wordStarts = getSceneWordStarts(words, 2000, 4000)
  assert.deepEqual(wordStarts, [2300, 2900])
  const lastLine = makeLyricSceneCue(8, 9000, undefined, [{ startTime: 5600, time: 900 }])
  assert.deepEqual(lastLine, { line: 8, start: 9000, end: 15500, wordStarts: [14600] })
  assert.equal(makeLyricSceneCue(8, 9000, 12500, null).end, 12500)
  const fixture = { line: 5, start: 2000, end: 4000, wordStarts }
  const first = getLyricSceneFrame('hanabi', 2310, fixture)
  const quiet = getLyricSceneFrame('hanabi', 2850, fixture)
  assert.ok(first.opacity > quiet.opacity)
  assert.deepEqual(getLyricSceneFrame('hanabi', 2310, fixture), first)
  assert.equal(getLyricSceneFrame('hanabi', 4100, fixture).opacity, 0)
  assert.ok(getLyricSceneFrame('lumiere', 2910, fixture).opacity >
    getLyricSceneFrame('lumiere', 2800, fixture).opacity)
  const plain = { ...fixture, wordStarts: [] }
  assert.ok(getLyricSceneFrame('hanabi', 2030, plain).opacity >
    getLyricSceneFrame('hanabi', 2880, plain).opacity)
  assert.notEqual(getLyricSceneFrame('pendolo', 2500, fixture).rotation,
    getLyricSceneFrame('pendolo', 2500, { ...fixture, line: 6 }).rotation)
})

test('uses compact prompt blocks and keeps long text on the normal lyric renderer', () => {
  const { isLyricBlockStyle } = require('../../.tmp/autotest/src/screens/PlayDetail/lyricStyles.js')
  assert.equal(isLyricBlockStyle('prompt', '春天来信'), true)
  assert.equal(isLyricBlockStyle('prompt', '山'.repeat(100)), false)
  assert.equal(isLyricBlockStyle('cadenza', '山'.repeat(100)), true)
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
