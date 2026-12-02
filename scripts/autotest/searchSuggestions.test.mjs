import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import { runInNewContext } from 'node:vm'

const require = createRequire(import.meta.url)
const ts = require('typescript')
const source = readFileSync(new URL('../../src/utils/musicSdk/kw/tipSearch.js', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText

test('the suggestion SDK cancels old requests and extracts only usable keyword suggestions', async () => {
  const requests = []
  const exports = {}
  runInNewContext(compiled, {
    exports,
    require: () => ({
      httpFetch(url, options) {
        const request = { url, options, cancelled: false }
        requests.push(request)
        return {
          promise: new Promise((resolve) => { request.resolve = resolve }),
          cancelHttp: () => { request.cancelled = true },
        }
      },
    }),
  })
  const tips = exports.default
  const first = tips.search('周')
  const current = tips.search('周杰伦 & live')
  assert.equal(requests[0].cancelled, true)
  assert.equal(new URL(requests[1].url).searchParams.get('w'), '周杰伦 & live')
  assert.equal(requests[1].options.headers.Referer, 'http://www.kuwo.cn/')
  requests[1].resolve({
    statusCode: 200, body: { WORDITEMS: [{ RELWORD: ' 周杰伦 晴天 ' }, null, { RELWORD: '' }] },
  })
  assert.deepEqual(Array.from(await current), ['周杰伦 晴天'])
  requests[0].resolve({ statusCode: 503 })
  await assert.rejects(first, /请求失败/)
  tips.cancelTipSearch()
  assert.equal(requests[1].cancelled, true)
})
