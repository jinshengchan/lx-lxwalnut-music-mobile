import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { createCacheSaveQueue } = require('../../.tmp/autotest/src/plugins/player/cacheSaveQueue.js')

const first = { key: 'a', url: 'https://audio.example/a?signature=old' }
const second = { key: 'b', url: 'https://audio.example/b?signature=old' }
const deferred = () => {
  let resolve
  const promise = new Promise((r) => { resolve = r })
  return { promise, resolve }
}
const settle = () => new Promise((resolve) => setImmediate(resolve))

test('persists the exact URL before export and restores it with a fresh queue', async () => {
  let saved = []
  const storage = {
    read: async () => saved,
    write: async (items) => { saved = structuredClone(items) },
  }
  const queue = createCacheSaveQueue({
    ...storage, enabled: () => true,
    attempt: async (candidate) => {
      assert.equal(saved[0].url, candidate.url)
      return false
    },
  })
  queue.enqueue(first)
  await settle()
  assert.deepEqual(saved, [first])

  const tried = []
  const restored = createCacheSaveQueue({
    ...storage, enabled: () => true,
    attempt: async (candidate, final) => {
      tried.push([candidate.url, final])
      return true
    },
  })
  await restored.restore()
  assert.deepEqual(tried, [[first.url, true]])
  assert.deepEqual(saved, [])
})

test('an in-flight intermittent check cannot discard the cut or end check', async () => {
  let saved = []
  const initialExport = deferred()
  const attempts = []
  const queue = createCacheSaveQueue({
    read: async () => saved,
    write: async (items) => { saved = structuredClone(items) },
    enabled: () => true,
    attempt: async (candidate, final) => {
      attempts.push([candidate.key, final])
      if (attempts.length === 1) return initialExport.promise
      return true
    },
  })

  queue.enqueue(first)
  await settle()
  queue.enqueue(first)
  queue.enqueue(first, true)
  queue.enqueue(first, true)
  queue.enqueue(second, true)
  await settle()
  assert.deepEqual(saved, [first, second])
  initialExport.resolve(false)
  await settle()
  assert.deepEqual(attempts, [['a', false], ['a', true], ['b', true]])
  assert.deepEqual(saved, [])
})

test('disabling the feature pauses restored exports and keeps the durable candidate', async () => {
  let saved = [first]
  let enabled = false
  let called = 0
  const queue = createCacheSaveQueue({
    read: async () => saved,
    write: async (items) => { saved = structuredClone(items) },
    enabled: () => enabled,
    attempt: async () => { called++; return true },
  })
  await queue.restore()
  assert.equal(called, 0)
  assert.deepEqual(saved, [first])
  enabled = true
  await queue.restore()
  assert.equal(called, 1)
  assert.deepEqual(saved, [])
})
