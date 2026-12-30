import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import { runInNewContext } from 'node:vm'

const require = createRequire(import.meta.url)
const ts = require('typescript')
const source = readFileSync(new URL('../../src/core/init/player/playStats.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
}).outputText

// Upstream playStats accumulates from playback-position deltas sampled on a
// 1s BackgroundTimer interval (getPosition), driven by state_event
// playStateChanged. The harness simulates a position that advances only
// while actually playing, so buffering (position frozen) must not count.
const setup = async () => {
  const events = new EventEmitter()
  const stateEvents = new EventEmitter()
  const appState = new EventEmitter()
  const entries = []
  const writes = []
  const timers = new Map()
  let now = 0
  let nextTimer = 0
  let dirty = false
  let playing = false
  let position = 0
  const player = { playMusicInfo: {}, playInfo: {}, progress: { maxPlayTime: 180 } }
  const deps = {
    'react-native': { AppState: { addEventListener: appState.on.bind(appState) } },
    'react-native-background-timer': {
      setTimeout(handler, delay) {
        timers.set(++nextTimer, { handler, at: now + delay, interval: 0 })
        return nextTimer
      },
      clearTimeout(handle) { timers.delete(handle) },
      setInterval(handler, delay) {
        timers.set(++nextTimer, { handler, at: now + delay, interval: delay })
        return nextTimer
      },
      clearInterval(handle) { timers.delete(handle) },
    },
    '@/store/player/state': player,
    '@/store/setting/state': { setting: { 'playStats.enableOnline': true, 'playStats.minListenSeconds': 5 } },
    '@/plugins/player': { getPosition: async () => position },
    '@/core/oneDrive/utils': { isOneDriveMusicInfo: () => false },
    '@/core/xiaomusic/xiaoaiCast': { isCastActive: () => false },
    '@/core/player/playStatsStore': {
      addPlayStatsItem(item) { entries.push(item); dirty = true; return item },
      finishPlayStatsItem() {},
      loadPlayStats: async () => [],
      markPlayStatsDirty() { dirty = true },
      async flushPlayStats() {
        if (dirty) writes.push(entries.map((entry) => entry.playTime))
        dirty = false
      },
    },
  }
  const exports = {}
  runInNewContext(compiled, {
    exports, require: (id) => deps[id], Date: { now: () => now },
    global: { app_event: events, state_event: stateEvents }, console: { log() {} },
  })
  await exports.default()
  const flushMicrotasks = async () => { await Promise.resolve(); await Promise.resolve() }
  return {
    events, stateEvents, appState, entries, writes,
    song(id) {
      player.playMusicInfo.musicInfo = { id, source: 'kw', name: id, singer: 'Artist' }
      position = 0
      playing = false
      events.emit('musicToggled')
    },
    play() {
      playing = true
      stateEvents.emit('playStateChanged', true)
    },
    pause() {
      // TrackPlayer.Buffering surfaces as not-playing; position stays frozen.
      playing = false
      stateEvents.emit('playStateChanged', false)
    },
    async advance(ms) {
      const end = now + ms
      for (;;) {
        const due = [...timers].filter(([, item]) => item.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
        if (!due) break
        const [handle, item] = due
        if (playing) position += (item.at - now) / 1000
        now = item.at
        if (item.interval) item.at += item.interval
        else timers.delete(handle)
        item.handler()
        await flushMicrotasks()
      }
      if (playing) position += (end - now) / 1000
      now = end
      await flushMicrotasks()
    },
  }
}

test('play stats count background playback without progress ticks and exclude buffering', async () => {
  const player = await setup()
  player.song('first')
  player.play()
  await player.advance(2000)
  player.appState.emit('change', 'background')
  await player.advance(1000)
  player.pause() // Buffering: position frozen while not playing.
  await player.advance(20000)
  assert.equal(player.entries.length, 0)
  player.play()
  await player.advance(2000)
  assert.equal(player.entries[0].playTime, 5)
  await player.advance(50000)
  // Upstream updates the recorded item live on each tick (marking it dirty);
  // it is only flushed to storage on pause/background.
  assert.equal(player.entries[0].playTime, 55)
  assert.equal(player.writes.length, 0)
  player.pause()
  await Promise.resolve()
  assert.equal(player.entries[0].playTime, 55)
  assert.equal(player.writes.length, 1)
})

test('cutting between songs settles the current song and waits for the next to actually play', async () => {
  const player = await setup()
  player.song('first')
  player.play()
  await player.advance(7000)
  player.song('second')
  await player.advance(10000)
  assert.equal(player.entries.length, 1)
  assert.equal(player.entries[0].playTime, 7)
  player.play()
  await player.advance(6000)
  assert.equal(player.entries[1].musicId, 'second')
  assert.equal(player.entries[1].playTime, 6)
})
