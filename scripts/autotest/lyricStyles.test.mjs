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

test('provides a PV preset for every native effect style while keeping the standard and auto choices', () => {
  const { lyricStyles } = require('../../.tmp/autotest/src/screens/PlayDetail/lyricStyles.js')
  const { lyricPvPresets } = require('../../.tmp/autotest/src/screens/PlayDetail/lyricPvPresets.js')
  assert.deepEqual(Object.keys(lyricPvPresets), lyricStyles.filter((style) =>
    style !== 'standard' && style !== 'kinetic'
  ))
})

test('routes the first three Folia styles to the native renderer in both layouts', () => {
  const { lyricStyles, shouldUseLyricPv } = require('../../.tmp/autotest/src/screens/PlayDetail/lyricStyles.js')
  assert.deepEqual(lyricStyles.filter((style) => !shouldUseLyricPv(style)), [
    'standard', 'flow', 'monet', 'cappella',
  ])
  assert.ok(shouldUseLyricPv('kinetic'))
  const pane = readFileSync(new URL('../../src/screens/PlayDetail/components/LyricPvPane.tsx', import.meta.url), 'utf8')
  assert.match(pane, /if \(!enabled \|\| !shouldUseLyricPv\(styleId\) \|\| Platform\.OS !== 'android'\) return null/)
})

test('flow previews a word, keeps a short afterglow, and recalculates on backward seek', () => {
  const { getFlowWordFrame } = require('../../.tmp/autotest/src/screens/PlayDetail/lyricStyles.js')
  const first = { start: 0, end: 2, startMs: 1000, endMs: 1400 }
  const second = { start: 2, end: 4, startMs: 1400, endMs: 1900 }
  const ranges = [first, second]
  const waiting = getFlowWordFrame(ranges, 930)
  assert.equal(waiting.focus.range, first)
  assert.ok(waiting.focus.amount > 0 && waiting.focus.amount < 0.45)
  const nextWord = getFlowWordFrame(ranges, 1350)
  assert.equal(nextWord.focus.range, first)
  assert.equal(nextWord.preview.range, second)
  const singing = getFlowWordFrame(ranges, 1550)
  assert.equal(singing.focus.range, second)
  assert.ok(singing.focus.amount >= 0.6)
  assert.equal(singing.trail.range, first)
  assert.ok(singing.trail.amount < singing.focus.amount)
  assert.equal(getFlowWordFrame(ranges, 1760).trail, null)
  assert.equal(getFlowWordFrame(ranges, 1050).focus.range, first)
  assert.equal(getFlowWordFrame(ranges, 1050).trail, null)
})

test('Monet emphasizes the active row and Cappella keeps future bubbles hidden', () => {
  const { lyricRowOffset, lyricRowPose, getLyricScrollAnchor, getLyricRowLayout, isCappellaMessageVisible, getCappellaReveal } =
    require('../../.tmp/autotest/src/screens/PlayDetail/lyricStyles.js')
  assert.equal(lyricRowOffset('monet', 12, 10), 2)
  assert.ok(lyricRowPose('monet', 0, false).scale > lyricRowPose('monet', 2, false).scale)
  assert.ok(lyricRowPose('monet', 0, false).opacity > lyricRowPose('monet', -1, false).opacity)
  assert.ok(getLyricScrollAnchor('cappella') > getLyricScrollAnchor('monet'))
  assert.equal(getLyricScrollAnchor('standard'), 0.42)
  assert.equal(getLyricRowLayout('monet'), getLyricRowLayout('flow'))
  assert.notEqual(getLyricScrollAnchor('monet'), getLyricScrollAnchor('flow'))
  assert.notEqual(getLyricRowLayout('cappella'), getLyricRowLayout('flow'))
  assert.equal(isCappellaMessageVisible('cappella', lyricRowOffset('cappella', 8, 7)), false)
  assert.equal(isCappellaMessageVisible('cappella', lyricRowOffset('cappella', 7, 7)), true)
  assert.equal(isCappellaMessageVisible('cappella', lyricRowOffset('cappella', 0, -1)), false)
  assert.equal(isCappellaMessageVisible('standard', 1), true)
  assert.equal(getCappellaReveal(990, 1000, true), 0)
  assert.ok(getCappellaReveal(1080, 1000, true) < 1)
  assert.equal(getCappellaReveal(1200, 1000, true), 1)
  assert.equal(getCappellaReveal(1000, 1000, false), 1)
})

test('Cappella rejects the parser’s early first row until the sampled lyric time reaches it', () => {
  const player = { progress: { nowPlayTime: 8 } }
  let subscribed = false
  const { default: useCappellaLineIndex } = loadWithMocks('src/screens/PlayDetail/useCappellaLineIndex.ts', {
    '@/plugins/lyric': { getLyricOffsetMs: (rate) => -100 * rate },
    '@/store/player/hook': {
      useProgress: (watch) => {
        subscribed = watch
        return { nowPlayTime: 24 }
      },
    },
    '@/store/player/state': { default: player },
    '@/store/setting/state': { default: { setting: { 'player.playbackRate': 1.5 } } },
  })
  assert.equal(useCappellaLineIndex('cappella', 0, 10000, true), -1)
  assert.equal(subscribed, true)
  player.progress.nowPlayTime = 10.16
  assert.equal(useCappellaLineIndex('cappella', 0, 10000, true), 0)
  assert.equal(useCappellaLineIndex('cappella', 4, 10000, true), 4)
  assert.equal(subscribed, false)
  player.progress.nowPlayTime = 8
  assert.equal(useCappellaLineIndex('cappella', 0, 10000, true), -1)
  assert.equal(useCappellaLineIndex('monet', 0, 10000, true), 0)
  assert.equal(subscribed, false)
  player.progress.nowPlayTime = 0
  assert.equal(useCappellaLineIndex('cappella', 0, 0, true), -1)
  assert.equal(useCappellaLineIndex('cappella', 0, undefined, true), 0)
  assert.equal(subscribed, false)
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

function loadWithMocks(path, modules, globals = {}) {
  const source = readFileSync(new URL('../../' + path, import.meta.url), 'utf8')
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText
  const env = { exports: {}, require: (id) => {
    assert.ok(Object.hasOwn(modules, id), 'Missing mock for ' + id)
    return modules[id]
  }, ...globals }
  vm.runInNewContext(output, env)
  return env.exports
}

test('seeking ignores in-flight progress from before the seek and accepts a new zero sample', async () => {
  const app = {}
  const reads = []
  const clock = []
  let finishSeek
  let poll
  const player = {
    musicInfo: { id: 'song' },
    playMusicInfo: { playbackId: 1, isTempPlay: true },
    progress: {},
    isPlay: true,
  }
  loadWithMocks('src/core/init/player/playProgress.ts', {
    '@/core/list': {},
    '@/core/player/progress': {
      setNowPlayTime: (time) => { player.progress.nowPlayTime = time },
      setMaxplayTime() {},
    },
    '@/plugins/player': {
      getPosition: () => new Promise((resolve) => reads.push(resolve)),
      setCurrentTime: () => new Promise((resolve) => { finishSeek = resolve }),
      getDuration: async () => 120,
    },
    '@/utils/common': {},
    '@/utils/data': {},
    '@/utils/tools': { throttleBackgroundTimer: () => () => {} },
    'react-native-background-timer': {
      default: { setInterval: (fn) => { poll = fn; return 1 }, clearInterval() {} },
    },
    '@/store/player/state': { default: player },
    '@/store/setting/state': { default: { setting: { 'player.playbackRate': 1 } } },
    '@/utils/nativeModules/utils': { onScreenStateChange() {} },
    'react-native': { AppState: { addEventListener() {} } },
    '@/core/player/scrobble': { updateScrobblePlayTime() {}, updateScrobbleTotalTime() {} },
    '@/config/constant.ts': {},
    '@/store/list/state': {},
    '@/core/player/lyricClock': {
      seekLyricClock: (time) => clock.push(time), syncLyricClock: (time) => clock.push(time), stopLyricClock() {},
    },
    '@/core/player/playHistory': {},
    '@/plugins/lyric': { getLyricOffsetMs: () => 0 },
    '@/core/lyric': { seekLyric() {} },
  }, { global: {
    app_event: { on: (event, fn) => { app[event] = fn } },
    state_event: { on() {} },
  } }).default()

  app.play()
  app.setProgress(60)
  reads.shift()(10)
  await Promise.resolve()
  assert.equal(player.progress.nowPlayTime, 60)
  assert.deepEqual(clock, [60000])
  poll()
  assert.equal(reads.length, 0)
  finishSeek()
  await Promise.resolve()
  if (!reads.length) poll()
  reads.shift()(0)
  await Promise.resolve()
  assert.equal(player.progress.nowPlayTime, 0)
  assert.deepEqual(clock, [60000, 0])

  poll()
  player.playMusicInfo.playbackId++
  reads.shift()(119)
  await Promise.resolve()
  assert.equal(player.progress.nowPlayTime, 0)
  assert.deepEqual(clock, [60000, 0])
})

test('paused seeks update the on-screen lyric row and discard late playback reads', async (t) => {
  globalThis.window = {
    requestAnimationFrame: (callback) => setTimeout(callback, 16),
    cancelAnimationFrame: clearTimeout,
  }
  t.after(() => { delete globalThis.window })
  const { default: Lyric } = await import('lrc-file-parser')
  const reads = []
  let currentLine
  const desktopUpdates = []
  const plugin = loadWithMocks('src/plugins/lyric.ts', {
    react: { useState: () => [null, (value) => { currentLine = value }], useEffect: (effect) => effect() },
    'lrc-file-parser': { default: Lyric },
    './lyricWord': {},
    '@/utils/debugLog': { getLogFilter: () => false },
  })
  await plugin.init()
  plugin.setLyric('[00:00.00]Intro\n[01:00.00]Second\n[01:10.00]Third')
  plugin.useLrcPlay()
  const player = {
    isPlay: true,
    musicInfo: { id: 'song' },
    playMusicInfo: { playbackId: 1 },
    progress: { nowPlayTime: 65 },
  }
  const lyric = loadWithMocks('src/core/lyric.ts', {
    '@/plugins/lyric': plugin,
    '@/core/desktopLyric': {
      playDesktopLyric: (time) => desktopUpdates.push(time),
      pauseDesktopLyric: () => desktopUpdates.push('pause'),
      setDesktopLyric: async () => {},
    },
    '@/plugins/player': { getPosition: () => new Promise((resolve) => reads.push(resolve)) },
    '@/store/player/state': { default: player },
  }, { setTimeout() {} })
  lyric.play()
  player.isPlay = false
  lyric.seekLyric(65000)
  assert.equal(currentLine.text, 'Second')
  reads.shift()(5)
  await new Promise(setImmediate)
  assert.equal(currentLine.text, 'Second')
  assert.deepEqual(desktopUpdates, [65000, 'pause'])

  player.musicInfo.lrc = '[00:00.00]Intro\n[01:00.00]Updated second\n[01:10.00]Third'
  await lyric.setLyric()
  assert.equal(currentLine.text, 'Updated second')
})

test('the lyric offset matches the parser adjustment at each playback rate', async () => {
  const { default: Lyric } = await import('lrc-file-parser')
  const lyric = loadWithMocks('src/plugins/lyric.ts', {
    react: {},
    'lrc-file-parser': { default: Lyric },
    './lyricWord': {},
    '@/utils/debugLog': { getLogFilter: () => false },
  })
  await lyric.init()
  lyric.setLyric('[offset:2000]\n[00:00.00]Intro\n[00:02.00]Second\n[00:04.00]Third')
  assert.equal(lyric.getLyricOffsetMs(0.75), 1425)
  assert.equal(lyric.getLyricOffsetMs(1.5), 2850)
  assert.equal(lyric.getLyricSeekTime(1000, 0.75, 10), 0)
  assert.equal(lyric.getLyricSeekTime(4500, 1.5, 10), 1.65)
  lyric.setLyric('[00:00.00]Next song')
  assert.equal(lyric.getLyricOffsetMs(1), -100)
  assert.equal(lyric.getLyricSeekTime(10000, 1, 10), 10)
})
