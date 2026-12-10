import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'
const { createFoliaEdgeSampleBurst, resolveFoliaEdgeTones } = createRequire(import.meta.url)('../../.tmp/autotest/src/screens/PlayDetail/folia/playback.js')

function harness(read) {
  let id = 0, count = 0
  const queue = new Map()
  const schedule = (cb) => { queue.set(++id, cb); return id }
  const burst = createFoliaEdgeSampleBurst(() => { count++; return read(count) }, {
    frame: schedule, cancelFrame: (id) => queue.delete(id),
    delay: schedule, cancelDelay: (id) => queue.delete(id),
  })
  const step = () => {
    const [key, cb] = queue.entries().next().value
    queue.delete(key)
    cb()
  }
  const drain = () => { for (let i = 0; queue.size && i < 50; i++) step(); assert.equal(queue.size, 0) }
  return { burst, step, drain, get count() { return count }, get pending() { return queue.size } }
}

test('static or nearly static edge stops after three good samples, with no idle timer', () => {
  for (const read of [() => '#282828', n => [n % 2 ? '#222222' : '#232323', '#181818', '#696969']]) {
    const h = harness(read)
    h.burst.restart(); h.drain()
    assert.equal(h.count, 3)
  }
})
test('dynamic backgrounds, missing frames and read failures never poll forever', () => {
  for (const read of [n => n % 2 ? '#111111' : '#888888', () => null,
    n => ['#111111', '#111111', n % 2 ? '#111111' : '#888888']]) {
    const h = harness(read)
    h.burst.restart(); h.drain()
    assert.equal(h.count, 6)
  }
})
test('late canvas and transparent frames cannot cause a false stable result', () => {
  const h = harness(n => n % 3 === 0 ? null : '#222222')
  h.burst.restart(); h.drain()
  assert.equal(h.count, 6)
})
test('hidden/unmount cancels timers and frames; resize and foreground restart a fresh burst', () => {
  const h = harness(() => '#202020')
  h.burst.restart(); h.burst.cancel(); h.drain(); assert.equal(h.count, 0)
  h.burst.restart(); h.step(); assert.equal(h.count, 1)
  h.burst.cancel(); h.drain(); assert.equal(h.count, 1)
  h.burst.restart(150); h.burst.restart(150); assert.equal(h.pending, 1)
  h.step(); h.burst.cancel(); h.drain(); assert.equal(h.count, 1)
  h.burst.restart(); h.drain(); assert.equal(h.count, 4)
})

test('transparent landscape RGBA does not settle on the fallback before canvas presentation', () => {
  const rgba = new Uint8ClampedArray(8 * 9 * 4)
  const h = harness(n => {
    if (n === 4) rgba.fill(255)
    const raw = resolveFoliaEdgeTones(rgba, false, '#272727')
    if (n < 4) assert.equal(raw, null)
    else assert.equal(raw.length, 3)
    return raw
  })
  h.burst.restart()
  h.drain()
  assert.equal(h.count, 6)
})
