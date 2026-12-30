import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

// MusicMultiAddModal is now a re-export shim; the unified MusicAddModal
// implements the multi-song flow (multi-select target mode), so load it
// directly and adapt its panel props to the assertions below.
const source = readFileSync(new URL('../../src/components/MusicAddModal/MusicAddModal.tsx', import.meta.url), 'utf8')
const code = ts.transpile(source, {
  module: ts.ModuleKind.CommonJS,
  target: ts.ScriptTarget.ES2020,
  jsx: ts.JsxEmit.ReactJSX,
  esModuleInterop: true,
})
const from = { id: 'local-from' }
const local = { id: 'local-to' }
const tx = { id: 'tx__42' }
const song = { id: 'tx-song', source: 'tx', name: 'song', singer: 'singer', meta: { songId: '123' } }
const tick = () => new Promise((resolve) => setImmediate(resolve))
const PLATFORMS = ['local', 'wy', 'tx', 'kg']

const fixture = ({ addResult } = {}) => {
  let preference
  let added = 0
  const cachedPreference = new Promise((resolve) => (preference = resolve))
  const states = []
  const refs = []
  let stateIndex = 0
  let refIndex = 0
  let mounted = false
  const listeners = new Set()
  const version = { tx: 1, wy: 1, kg: 1 }
  const writes = []
  const toasts = []
  const lists = { allList: [from, local] }
  const ref = {}
  const jsx = (type, props) => ({ type, props })
  const exports = {}
  const record = (name) => async (...args) => {
    writes.push([name, ...args])
    return { success: true, confirmedIds: ['123'], fixedSongs: [], addedCount: 1, song: { fileid: 1, hash: 'h' } }
  }
  const mocks = {
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    react: {
      forwardRef: (component) => component,
      useState(initial) {
        const index = stateIndex++
        if (!Object.hasOwn(states, index)) {
          states[index] = typeof initial === 'function' ? initial() : initial
        }
        return [states[index], (value) => {
          states[index] = typeof value === 'function' ? value(states[index]) : value
        }]
      },
      useRef(initial) {
        const index = refIndex++
        return (refs[index] ??= { current: initial })
      },
      useCallback: (fn) => fn,
      useMemo: (create) => create(),
      useEffect(fn) {
        if (!mounted) fn()
      },
      useImperativeHandle: (value, factory) => (value.current = factory()),
    },
    '@/components/common/AnimatedSlideUpPanel': 'sheet',
    '@/components/common/Text': 'text',
    '@/screens/Home/Views/Setting/prts/useAk': { useAk: () => ({ ak: {}, s: (value) => value }) },
    './List': 'playlist-list',
    './AddMusicPanelV2': 'add-music-panel',
    '@/utils/hooks': {
      useKeyboard: () => ({ keyboardShown: false, keyboardHeight: 0 }),
      useWindowSize: () => ({ height: 800 }),
    },
    '@/utils/tools': { toast: (message) => toasts.push(message) },
    '@/store/setting/action': { updateSetting() {} },
    '@/lang': { useI18n: () => (key) => key },
    '@/core/list': {
      addListMusics: async (...args) => {
        writes.push(['local add', ...args])
        await addResult?.()
      },
      removeListMusics: record('local remove'),
    },
    '@/store/list/state': lists,
    '@/store/setting/state': { default: { setting: {} } },
    '@/store/setting/hook': { useSettingValue: () => 'bottom' },
    '@/utils/data': { getPlaylistType: () => cachedPreference, savePlaylistType() {} },
    '@/utils/musicSdk/wy/user': { manipulatePlaylistTracks: record('wy add') },
    '@/utils/musicSdk/tx/user': { addSongToPlaylist: record('tx add') },
    '@/utils/musicSdk/tx/qqTrackIdentity': {
      resolveQQTrack: () => ({ songId: '123' }),
      getQQLikedSongKey: () => '123',
    },
    '@/utils/musicSdk/kg/utils/api': {
      addSongToPlaylist: record('kg add'),
      addSongsToPlaylist: record('kg add'),
    },
    '@/store/user/action.ts': { updateWySubscribedPlaylistTrackCount() {} },
    '@/core/playlistTrackChanges': { publishPlaylistTrackChanges() {} },
    '@/core/platformPlaylists': {
      commitPlatformTracksWrite: () => true,
      isOwnFavoriteList: () => false,
    },
    '@/core/platformPlaylistSession': {
      capturePlaylistAccount: (platform) => ({ source: platform, version: version[platform], cookie: 'fake' }),
      isCurrentPlaylistAccount: (account) => version[account.source] === account.version,
    },
    'react-native': { View: 'view', Pressable: 'pressable' },
    '@/utils/log': { log: { error() {} } },
    '@/utils/txSongMetaFix': { applyTxSongMetaFix: () => 0 },
  }
  const global = {
    state_event: {
      on(name, listener) {
        assert.equal(name, 'configUpdated')
        listeners.add(listener)
      },
      off(_, listener) {
        listeners.delete(listener)
      },
    },
  }
  runInNewContext(code, {
    exports,
    global,
    Error,
    require(id) {
      assert.ok(Object.hasOwn(mocks, id), 'Missing mock: ' + id)
      return mocks[id]
    },
    requestAnimationFrame: (callback) => callback(),
  })
  const render = () => {
    stateIndex = 0
    refIndex = 0
    const sheet = exports.default({ onAdded: () => added++ }, ref).props
    mounted = true
    const panel = sheet.children?.props
    if (!panel) return null
    const tabButtons = panel.tabs.props.children
    const listProps = panel.children('').props
    return {
      tabs: {
        activeId: PLATFORMS[tabButtons.findIndex((b) => b.props.accessibilityState.selected)],
        onSelect: (id) => tabButtons[PLATFORMS.indexOf(id)].props.onPress(),
      },
      list: {
        selectedId: listProps.selectedIds[0],
        onPress: (target) => listProps.onPress(target),
      },
      // AddMusicPanelV2 enables its confirm button iff selectedCount > 0.
      confirmDisabled: !(panel.selectedCount > 0),
      onConfirm: panel.onConfirm,
      onToggleMulti: panel.onToggleMulti,
    }
  }
  render()
  ref.current.show({ selectedList: [song], listId: from.id, isMove: true })
  // The unified modal selects targets in multi-select mode, then confirms.
  render().onToggleMulti()
  return { render, preference, listeners, version, writes, toasts, lists, get added() { return added } }
}

test('a selected QQ row cannot confirm as local, even using its pre-render callback', async () => {
  const f = fixture()
  f.render().tabs.onSelect('tx')
  const oldRows = f.render().list
  oldRows.onPress(tx)
  const beforeSwitch = f.render()
  assert.equal(beforeSwitch.list.selectedId, tx.id)
  assert.equal(beforeSwitch.confirmDisabled, false)

  beforeSwitch.tabs.onSelect('local')
  beforeSwitch.onConfirm()
  oldRows.onPress(tx)
  const localPanel = f.render()
  assert.equal(localPanel.confirmDisabled, true)
  assert.equal(localPanel.list.selectedId, undefined)
  localPanel.onConfirm()
  assert.equal(f.writes.length, 0)
  assert.equal(f.added, 0)

  localPanel.list.onPress(local)
  f.render().onConfirm()
  await tick()
  assert.deepEqual(f.writes.map((entry) => entry.slice(0, 2)), [
    ['local add', local.id],
    ['local remove', from.id],
  ])
  assert.deepEqual(Array.from(f.writes[1][2]), [song.id])
  assert.equal(f.added, 1)
})

test('changing account clears the target and rejects stale confirm/row callbacks', () => {
  const f = fixture()
  f.render().tabs.onSelect('tx')
  const oldRows = f.render().list
  oldRows.onPress(tx)
  const beforeSwitch = f.render()
  f.version.tx++
  beforeSwitch.onConfirm()
  for (const listener of f.listeners) listener(['common.tx_cookie'])
  oldRows.onPress(tx)
  assert.equal(f.render().confirmDisabled, true)
  assert.equal(f.writes.length, 0)
  assert.equal(f.added, 0)
})

test('an asynchronously restored preference clears an incompatible local row', async () => {
  const f = fixture()
  f.render().list.onPress(local)
  const beforePreference = f.render()
  f.preference('tx')
  await tick()
  beforePreference.onConfirm()
  assert.equal(f.render().tabs.activeId, 'tx')
  assert.equal(f.render().confirmDisabled, true)
  assert.equal(f.writes.length, 0)
})

test('a tab picked by the user is not overwritten by a late preference', async () => {
  const f = fixture()
  f.render().tabs.onSelect('wy')
  f.preference('tx')
  await tick()
  assert.equal(f.render().tabs.activeId, 'wy')
})

test('a missing target or the same local source never calls move or reports success', async () => {
  for (const destination of [from, local]) {
    const f = fixture()
    f.render().list.onPress(destination)
    if (destination === local) f.lists.allList.pop()
    f.render().onConfirm()
    await tick()
    assert.equal(f.writes.length, 0)
    assert.equal(f.added, 0)
    assert.deepEqual(f.toasts, [
      destination === local ? '目标本地歌单不存在' : '请选择与原歌单不同的目标',
    ])
  }
})

test('a rejected local add never removes the source or reports move success', async () => {
  const f = fixture({ addResult: async () => { throw new Error('disk write failed') } })
  f.render().list.onPress(local)
  f.render().onConfirm()
  await tick()
  assert.deepEqual(f.writes.map(([operation]) => operation), ['local add'])
  assert.deepEqual(f.toasts, ['disk write failed'])
  assert.equal(f.added, 0)
})

test('a destination deleted while adding does not remove the source', async () => {
  let finish
  const f = fixture({ addResult: () => new Promise((resolve) => (finish = resolve)) })
  f.render().list.onPress(local)
  f.render().onConfirm()
  assert.deepEqual(f.writes.map(([operation]) => operation), ['local add'])
  f.lists.allList.pop()
  finish()
  await tick()
  assert.deepEqual(f.writes.map(([operation]) => operation), ['local add'])
  assert.deepEqual(f.toasts, ['list_edit_action_tip_move_failed'])
  assert.equal(f.added, 0)
})
