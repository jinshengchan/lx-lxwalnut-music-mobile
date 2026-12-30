import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { matchLocalSongs, isOnlineSearchList } = require('../../.tmp/autotest/src/core/player/localMatch.js')

const song = { name: '晴天', singer: '周杰伦', interval: '4:29' }

test('matches the same title and singer with compatible playback length', () => {
  const correct = { name: ' 晴天 ', singer: '周杰伦', duration: 269.9 }
  const live = { name: '晴天（现场版）', singer: '周杰伦', duration: 269 }
  const shorter = { name: '晴天', singer: '周杰伦', duration: 222 }
  const cover = { name: '晴天', singer: '其他歌手', duration: 269 }
  assert.deepEqual(matchLocalSongs(song, [live, shorter, cover, correct]), [correct])
})

test('rejects unknown singers and ambiguous versions without a duration', () => {
  const a = { name: '晴天', singer: '周杰伦', duration: 269 }
  const b = { name: '晴天', singer: '周杰伦', duration: 275 }
  assert.deepEqual(matchLocalSongs({ ...song, interval: '' }, [a, b]), [])
  assert.deepEqual(matchLocalSongs({ ...song, singer: '' }, [a]), [])
  assert.deepEqual(matchLocalSongs(song, [b]), [])
})

test('only treats search result lists as online search playback', () => {
  assert.equal(isOnlineSearchList('search__wy__晴天'), true)
  assert.equal(isOnlineSearchList('search'), true)
  assert.equal(isOnlineSearchList('board__wy__20'), false)
  assert.equal(isOnlineSearchList(null), false)
})
