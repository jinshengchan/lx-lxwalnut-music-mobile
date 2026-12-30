import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import { test } from 'node:test'

const ts = createRequire(import.meta.url)('typescript')
const read = file => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8')

// 把 musicDetail.js 里的缓存 + fetchActualQualities 原样抽出来，依赖用桩件注入，
// 测的是仓库里的真实实现。
const loadFetchActualQualities = (stubs) => {
  const file = 'src/utils/musicSdk/qs/musicDetail.js'
  const source = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true)
  const names = new Set(['actualQualitiesCache', 'fetchActualQualities'])
  if (!stubs.fetchOfficialSizes) names.add('fetchOfficialSizes')
  const parts = source.statements
    .filter(statement => ts.isVariableStatement(statement) &&
      statement.declarationList.declarations.some(d => names.has(d.name.getText(source))))
    .map(statement => statement.getText(source))
  assert.equal(parts.length, names.size, 'fetchActualQualities statements not found')
  const code = `${parts.join('\n')}\nexports.fetchActualQualities = fetchActualQualities`
  const { outputText } = ts.transpileModule(code, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  })
  const exports = {}
  runInNewContext(outputText, {
    exports,
    CACHE_MAX: 100,
    log: { warn() {} },
    sizeFormate: size => `${size}`,
    resolveQsTrackId: info => info.trackId,
    sizesFromSeoTrack: data => data?.sizes ?? {},
    ...stubs,
  })
  return exports.fetchActualQualities
}

test('failed query falls back to the last verified qualities for the same track', async () => {
  let online = true
  const fetchActualQualities = loadFetchActualQualities({
    fetchOfficialSizes: async () => {
      if (!online) throw new Error('offline')
      return { sizes: { '320k': 7600000, '128k': 3800000 }, original: null, hires: null }
    },
    fetchSeoTrack: async () => {
      if (!online) throw new Error('offline')
      return { sizes: {} }
    },
  })
  const first = await fetchActualQualities({ trackId: 't1' })
  assert.deepEqual(Object.keys(first).sort(), ['128k', '320k'])
  online = false
  const second = await fetchActualQualities({ trackId: 't1' })
  assert.deepEqual(second, first, 'query failure must reuse the cached verified result')
})

test('failed query without cache returns null (real failure)', async () => {
  const fetchActualQualities = loadFetchActualQualities({
    fetchOfficialSizes: async () => { throw new Error('offline') },
    fetchSeoTrack: async () => { throw new Error('offline') },
  })
  assert.equal(await fetchActualQualities({ trackId: 'never-seen' }), null)
})

test('failed tickets preserve verified qualities even with an empty SEO response', async () => {
  let ticketsAvailable = true
  const fetchActualQualities = loadFetchActualQualities({
    fetchVideoId: async () => 'video',
    fetchVideoTicket: async () => {
      if (!ticketsAvailable) throw new Error('ticket timeout')
      return { videoList: [{ size: 7600000 }] }
    },
    fetchFplayList: async () => [],
    sizesFromOfficial: lists => lists.flat().length ? { '320k': 7600000 } : {},
    verifyOriginalTicket: async () => null,
    probeVerifiedClear: async () => null,
    fetchSeoTrack: async () => ({ sizes: {} }),
  })
  const first = await fetchActualQualities({ trackId: 't1' })
  assert.deepEqual(Object.keys(first), ['320k'])
  ticketsAvailable = false
  assert.equal(await fetchActualQualities({ trackId: 't1' }), first)
  assert.equal(await fetchActualQualities({ trackId: 'never-seen' }), null)
})

test('queried-but-empty returns {} and does not poison the cache', async () => {
  let mode = 'empty'
  const fetchActualQualities = loadFetchActualQualities({
    fetchOfficialSizes: async () => {
      if (mode === 'fail') throw new Error('offline')
      return { sizes: {}, original: null, hires: null }
    },
    fetchSeoTrack: async () => {
      if (mode === 'fail') throw new Error('offline')
      return { sizes: {} }
    },
  })
  const empty = await fetchActualQualities({ trackId: 't2' })
  assert.ok(empty && Object.keys(empty).length === 0, 'queried-but-empty must return an empty object')
  mode = 'fail'
  // 空结果不是「验证过的档位」，失败时不能拿它当缓存用
  assert.equal(await fetchActualQualities({ trackId: 't2' }), null)
})

test('re-query that drops master (probe failed) merges it back from cache', async () => {
  let masterProbeOk = true
  const fetchActualQualities = loadFetchActualQualities({
    fetchOfficialSizes: async () => masterProbeOk
      ? { sizes: { master: 41543742, '320k': 7600000 }, original: { format: 'wav' }, hires: null }
      : { sizes: { '320k': 7600000 }, original: null, hires: null },
    fetchSeoTrack: async () => ({ sizes: {} }),
  })
  const first = await fetchActualQualities({ trackId: 't3' })
  assert.deepEqual(Object.keys(first).sort(), ['320k', 'master'])
  masterProbeOk = false
  const second = await fetchActualQualities({ trackId: 't3' })
  assert.deepEqual(Object.keys(second).sort(), ['320k', 'master'], 'verified master must survive a re-query that drops it')
  assert.deepEqual(second.master, first.master, 'master must come from the cached verified entry')
  assert.deepEqual(second['320k'], first['320k'])
})

test('cache merge keeps fresh values and only fills in missing tiers', async () => {
  let round = 1
  const fetchActualQualities = loadFetchActualQualities({
    fetchOfficialSizes: async () => round === 1
      ? { sizes: { master: 41543742, '320k': 7600000 }, original: { format: 'wav' }, hires: null }
      : { sizes: { '320k': 8000000 }, original: null, hires: null },
    fetchSeoTrack: async () => ({ sizes: {} }),
  })
  await fetchActualQualities({ trackId: 't4' })
  round = 2
  const second = await fetchActualQualities({ trackId: 't4' })
  assert.equal(second['320k'].size, '8000000', 'fresh size must win over the cached one')
  assert.equal(second.master.size, '41543742', 'missing master must be filled from cache')
})

test('master probe timeout is relaxed to 6000ms, other tiers stay at 2500ms', () => {
  const detail = read('src/utils/musicSdk/qs/musicDetail.js')
  assert.match(detail, /type === 'master' \? 6000 : 2500/)
  assert.match(detail, /probeAudioRange\(url, playHeaders, probeTimeout, true\)/)
})

test('popup separates query failure (with retry) from checked-but-empty', () => {
  const popup = read('src/screens/PlayDetail/components/QualitySelectPopup.tsx')
  assert.match(popup, /values === null/)
  assert.match(popup, /setQsQueryFailed\(true\)/)
  // 合并后文案：查询中 / 查询失败可重试 / 查到但无档位，三态分开显示
  assert.match(popup, /正在查询实际档位/)
  assert.match(popup, /档位查询失败，点击重试/)
  // 只有查询失败时整行可点重试，查询中/无档位不可点
  assert.match(popup, /onPress=\{qsQueryFailed \? handleRetryQsQualities : undefined\}/)
  // 查到但无档位显示无档位文案；重试走同一个 loadQsQualities（requestId 防过期）
  assert.match(popup, /这首歌没有可展示的档位/)
  assert.match(popup, /const loadQsQualities = useCallback/)
  assert.match(popup, /loadQsQualities\(info\)/)
})
