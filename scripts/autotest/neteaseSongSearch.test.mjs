import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import { runInNewContext } from 'node:vm'

const require = createRequire(import.meta.url)
const ts = require('typescript')
const source = readFileSync(new URL('../../src/utils/musicSdk/wy/musicSearch.js', import.meta.url), 'utf8')
const program = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
}).outputText

const mobile = '/api/search/song/list/page'
const backup = '/api/cloudsearch/pc'
const ok = body => ({ statusCode: 200, body: { code: 200, ...body } })
const badRoute = { statusCode: 200, body: { code: 400, message: '搜索结果空，请稍后重试', data: null } }
const track = (id, name) => ({ id, name, ar: [{ name: '测试歌手' }], al: { id: 9, name: '测试专辑' }, dt: 180000, l: { size: 1024 } })
const dataFor = (...songs) => ({ data: { resources: songs.map(simpleSongData => ({ baseInfo: { simpleSongData } })), totalCount: songs.length } })

function load(next, getList = async () => ({ list: [] }), setting = { 'common.wy_cookie': 'MUSIC_U=test' }) {
  const calls = []
  const exports = {}
  const deps = {
    '../../request': { httpFetch() { throw Error('Unexpected external request') } },
    '../../index': { sizeFormate: String, formatPlayTime: String },
    './utils/index': {
      eapiRequest(route, data) {
        calls.push({ route, data })
        return { promise: Promise.resolve().then(() => next(route, data)) }
      },
    },
    // Upstream routing is cookie-aware: the mobile primary route only runs with a
    // saved NetEase cookie, otherwise search goes straight to cloudsearch.
    '@/store/setting/state': { setting },
    './musicDetail': { getList },
  }
  runInNewContext(program, { exports, require: name => deps[name] })
  return { sdk: exports.default, calls }
}

test('网易歌曲搜索 keeps the primary route and raw rows if details return empty', async () => {
  const { sdk, calls } = load(() => ok(dataFor(track(12, '伞'))))
  const r = await sdk.search('伞')
  assert.equal(r.list[0].songmid, 12)
  assert.equal(r.list[0].name, '伞')
  assert.deepEqual(calls.map(c => c.route), [mobile])
})

test('网易歌曲搜索 uses the same provider fallback for the reproduced code 400 and preserves pagination', async () => {
  const { sdk, calls } = load(route => route === mobile ? badRoute : ok({
    result: { songCount: 21, songs: [track(12, '伞'), track(13, '另一首'), null] },
  }), async () => ({ list: [{ songmid: 13, name: '补充后的名称' }] }))
  const r = await sdk.search('伞', 2, 10)
  assert.deepEqual(calls.map(c => c.route), [mobile, backup])
  assert.equal(calls[1].data.s, '伞')
  assert.equal(calls[1].data.offset, 10)
  assert.equal(calls[1].data.type, 1)
  assert.equal(r.total, 21)
  assert.equal(r.allPage, 3)
  assert.deepEqual(Array.from(r.list, t => t.name), ['伞', '补充后的名称'])
})

test('网易歌曲搜索 treats an empty fallback as no matches, not a network failure', async () => {
  const { sdk, calls } = load(route => route === mobile ? badRoute : ok({ result: { songCount: 0 } }))
  const r = await sdk.search('no results')
  assert.equal(r.list.length, 0)
  assert.equal(r.allPage, 0)
  assert.equal(calls.length, 2)
})

test('网易歌曲搜索 does not use alternate routing for access failures and does not retry recursively', async () => {
  const { sdk, calls } = load(() => ({ statusCode: 403, body: {} }))
  await assert.rejects(sdk.search('伞'), /HTTP 403/)
  assert.deepEqual(calls.map(c => c.route), [mobile, mobile, mobile])
})

test('网易歌曲搜索 propagates a useful failure after the fallback attempt budget', async () => {
  const { sdk, calls } = load(route => route === mobile ? badRoute : ({ statusCode: 200, body: { code: 500 } }))
  await assert.rejects(sdk.search('伞'), /备用搜索失败.*500/)
  assert.deepEqual(calls.map(c => c.route), [mobile, backup, mobile, backup, mobile, backup])
})

test('网易歌曲搜索 without a cookie goes straight to cloudsearch', async () => {
  const { sdk, calls } = load(
    () => ok({ result: { songCount: 1, songs: [track(12, '伞')] } }),
    async () => ({ list: [] }),
    {}
  )
  const r = await sdk.search('伞')
  assert.deepEqual(calls.map(c => c.route), [backup])
  assert.equal(r.list[0].songmid, 12)
  assert.equal(r.total, 1)
})
