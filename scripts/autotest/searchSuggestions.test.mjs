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

test('search page submits only explicit selections and filters rerun only the last submitted query', async () => {
  const page = readFileSync(new URL('../../src/screens/Home/Vertical/SearchPage.tsx', import.meta.url), 'utf8')
  const program = ts.transpileModule(page, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText
  const slots = []
  let index = 0
  let effects = []
  let timerId = 0
  const timers = new Map()
  const queries = []
  const suggestionQueries = []
  const historyList = ['稻香']
  const resultList = { loadList: (...args) => queries.push(args) }
  const textInput = { blur() {} }
  const changed = (previous, next) => !previous || next.some((value, i) => !Object.is(value, previous[i]))
  const memoize = (factory, deps) => {
    const current = index++
    if (changed(slots[current]?.deps, deps)) slots[current] = { deps, value: factory() }
    return slots[current].value
  }
  const host = (type, props) => {
    if (type === 'SearchList') props.ref.current = resultList
    if (type === 'RNTextInput') props.ref.current = textInput
    return { type, props }
  }
  const translate = (key) => key
  const deps = {
    react: {
      memo: (component) => component,
      useRef(value) { return slots[index++] ??= { current: value } },
      useState(value) {
        const current = index++
        if (!(current in slots)) slots[current] = value
        return [slots[current], (next) => {
          slots[current] = typeof next === 'function' ? next(slots[current]) : next
        }]
      },
      useMemo: memoize,
      useCallback: (callback, deps) => memoize(() => callback, deps),
      useEffect(effect, deps) {
        const current = index++
        if (!changed(slots[current]?.deps, deps)) return
        effects.push(() => {
          slots[current]?.cleanup?.()
          slots[current] = { deps, cleanup: effect() }
        })
      },
    },
    'react/jsx-runtime': { jsx: host, jsxs: host, Fragment: 'Fragment' },
    'react-native': {
      TextInput: 'RNTextInput', View: 'View', ScrollView: 'ScrollView', TouchableOpacity: 'TouchableOpacity',
      StyleSheet: { hairlineWidth: 1 }, Platform: { OS: 'android' }, useWindowDimensions: () => ({ width: 420 }),
    },
    '@/lang': { useI18n: () => translate },
    '@/store/theme/hook': { useTheme: () => ({}), useSurface: () => ({}) },
    '@/store/common/hook': { useStatusbarHeight: () => 0 },
    '@/store/setting/hook': { useSettingValue: (key) => ['search.isShowHistorySearch', 'search.isShowHotSearch'].includes(key) },
    '@/core/hotSearch': { getList: async () => ['晴天'] },
    '@/core/onlineVisibility': { isOnlinePlatformVisible: () => true },
    '@/store/search/music/state': { sources: ['tx', 'kw'] },
    '@/store/search/state': { historyList },
    '@/core/search/search': {
      getSearchHistory: async () => historyList,
      addHistoryWord: async (word) => historyList.push(word),
    },
    '@/utils/musicSdk': {
      kw: { tipSearch: {
        search: async (word) => {
          suggestionQueries.push(['kw', word])
          return suggestionQueries.length === 1 ? [] : [word + '的歌']
        },
        cancelTipSearch() {},
      } },
      tx: { tipSearch: {
        search: async (word) => { suggestionQueries.push(['tx', word]); return [word + '的企鹅歌'] },
        cancelTipSearch() {},
      } },
      wy: {},
      kg: {},
      bilibili: {},
    },
    '@/utils/tools': { createStyle: (styles) => styles },
    '@/utils/pixelRatio': { setSpText: (size) => size },
    '@/components/common/Text': 'Text',
    '@/screens/Home/Views/Search/List': 'SearchList',
    '@/theme/sectionMetrics': {
      SEARCH: { chip: { font: 12 }, curtain: {}, board: { textSize: 12 }, historyHeader: {} },
    },
    '@/hooks/useBottomPlayerSafePadding': { useBottomPlayerSafePadding: () => 0 },
  }
  const exports = {}
  runInNewContext(program, {
    exports, require: (id) => deps[id] ?? id,
    setTimeout(fn) { timers.set(++timerId, fn); return timerId },
    clearTimeout(id) { timers.delete(id) },
  })
  const render = () => {
    index = 0
    effects = []
    const tree = exports.default()
    for (const effect of effects) effect()
    return tree
  }
  const find = (tree, check) => {
    if (Array.isArray(tree)) {
      for (const child of tree) {
        const hit = find(child, check)
        if (hit) return hit
      }
    } else if (tree && typeof tree === 'object') {
      return check(tree) ? tree : find(tree.props?.children, check)
    }
  }
  const input = () => find(render(), (node) => node.type === 'RNTextInput').props
  const submit = (text) => input().onSubmitEditing({ nativeEvent: { text } })
  const selectChip = (label) => find(render(), ({ props }) => props.label === label).props.onPress()
  const drainTimers = async () => {
    const pending = [...timers.values()]
    timers.clear()
    for (const run of pending) run()
    await new Promise(setImmediate)
  }

  input().onFocus()
  input().onChangeText('你')
  render()
  await drainTimers()
  assert.deepEqual(suggestionQueries, [['kw', '你'], ['tx', '你']])
  assert.deepEqual(queries, [])
  selectChip('酷我')
  render()
  assert.deepEqual(queries, [])
  await drainTimers()
  const suggestion = find(render(), ({ type, props }) => type === 'TouchableOpacity' &&
    props.children?.[1]?.props?.children === '你的歌')
  suggestion.props.onPress()
  render()
  assert.deepEqual(queries, [['你的歌', 'kw', 'music']])
  assert.equal(find(render(), ({ type, props }) => type === 'TouchableOpacity' &&
    props.children?.[1]?.props?.children === '你的歌'), undefined)
  input().onFocus()
  input().onChangeText('草稿')
  render()
  await drainTimers()
  selectChip('企鹅')
  render()
  selectChip('search_type_music')
  selectChip('search_type_songlist')
  render()
  assert.deepEqual(queries, [['你的歌', 'kw', 'music'], ['你的歌', 'tx', 'music'], ['你的歌', 'tx', 'songlist']])
  submit(' 草稿 ')
  render()
  assert.deepEqual(queries.at(-1), ['草稿', 'tx', 'songlist'])
  input().onChangeText('')
  render()
  selectChip('酷我')
  render()
  assert.equal(queries.length, 4)
  const pickDiscovery = (word) => find(render(), ({ props }) => props.words?.includes(word)).props.onSelect(word)
  pickDiscovery('稻香')
  render()
  assert.deepEqual(queries.at(-1), ['稻香', 'kw', 'songlist'])
  const clearButton = find(render(), ({ type, props }) => type === 'TouchableOpacity' &&
    props.children?.props?.name === 'close')
  clearButton.props.onPress()
  render()
  pickDiscovery('晴天')
  render()
  assert.deepEqual(queries.at(-1), ['晴天', 'kw', 'songlist'])
})
