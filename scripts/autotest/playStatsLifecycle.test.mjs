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
  const player = { playMusicInfo: {}, playInfo: {}, progress: { maxPlayTime: 180 } }
  const deps = {
    'react-native': { AppState: { addEventListener: appState.on.bind(appState) } },
    'react-native-background-timer': {
      setTimeout(handler, delay) {
        timers.set(++nextTimer, { handler, at: now + delay })
        return nextTimer
      },
      clearTimeout(handle) { timers.delete(handle) },
    },
    '@/store/player/state': player,
    '@/store/setting/state': { setting: { 'playStats.enableOnline': true, 'playStats.minListenSeconds': 5 } },
    '@/core/oneDrive/utils': { isOneDriveMusicInfo: () => false },
    '@/core/xiaomusic/xiaoaiCast': { isCastActive: () => false },
    '@/core/player/playStatsStore': {
      addPlayStatsItem(item) { entries.push(item); dirty = true; return item },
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
  return {
    events, stateEvents, appState, entries, writes,
    song(id) {
      player.playMusicInfo.musicInfo = { id, source: 'kw', name: id, singer: 'Artist' }
      events.emit('musicToggled')
    },
    advance(ms) {
      const end = now + ms
      for (;;) {
        const due = [...timers].filter(([, item]) => item.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
        if (!due) break
        timers.delete(due[0])
        now = due[1].at
        due[1].handler()
      }
      now = end
    },
  }
}

test('play stats count background playback without progress ticks and exclude buffering', async () => {
  const player = await setup()
  player.song('first')
  player.events.emit('play')
  player.advance(2000)
  player.appState.emit('change', 'background')
  player.advance(1000)
  player.events.emit('pause') // TrackPlayer.Buffering uses the same event.
  player.advance(20000)
  assert.equal(player.entries.length, 0)
  player.events.emit('play')
  player.advance(2000)
  assert.equal(player.entries[0].playTime, 5)
  player.advance(50000)
  assert.equal(player.entries[0].playTime, 5)
  player.events.emit('pause')
  assert.equal(player.entries[0].playTime, 55)
  assert.equal(player.writes.length, 1)
})

test('cutting between songs settles the current song and waits for the next to actually play', async () => {
  const player = await setup()
  player.song('first')
  player.events.emit('play')
  player.advance(7000)
  player.song('second')
  player.advance(10000)
  assert.equal(player.entries.length, 1)
  assert.equal(player.entries[0].playTime, 7)
  player.events.emit('play')
  player.advance(6000)
  player.events.emit('playerLoadstart')
  assert.equal(player.entries[1].musicId, 'second')
  assert.equal(player.entries[1].playTime, 6)
})
