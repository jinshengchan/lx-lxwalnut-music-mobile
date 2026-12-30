import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { createCacheSaveClock, isCacheSaveTrack } = require('../../.tmp/autotest/src/plugins/player/cacheSaveClock.js')

test('counts only actual playing time and preserves time over a pause', () => {
  const clock = createCacheSaveClock()
  clock.setTrack('track')
  clock.setPlaying(true, 100)
  clock.setPlaying(false, 4100)
  assert.equal(clock.elapsed(50100), 4000)
  clock.setPlaying(true, 50100)
  assert.equal(clock.elapsed(56100), 10000)
})

test('a replacement track starts its own clock, including when the song ID is unchanged', () => {
  const clock = createCacheSaveClock()
  clock.setTrack('first-stream')
  clock.setPlaying(true, 0)
  clock.setTrack('second-stream')
  assert.equal(clock.elapsed(17000), 0)
  assert.equal(clock.elapsed(21000), 0)
  clock.setPlaying(true, 21000)
  clock.setTrack('second-stream')
  assert.equal(clock.elapsed(25000), 4000)
})

test('allows direct files independent of their music provider and rejects manifests and local proxies', () => {
  for (const url of ['https://audio.example/track.flac','https://audio.example/get?id=123','http://audio.example/song','https://audio.example/file.aac#hls.m3u8']) {
    assert.equal(isCacheSaveTrack(url), true)
  }
  for (const url of ['file:///sdcard/song.mp3','https://audio.example/hls.m3u8?sig=1','https://audio.example/live.mpd','http://127.0.0.1:5160/play','http://[::1]:5160/play']) {
    assert.equal(isCacheSaveTrack(url), false)
  }
  assert.equal(isCacheSaveTrack('https://audio.example/get?id=123','hls'), false)
})
