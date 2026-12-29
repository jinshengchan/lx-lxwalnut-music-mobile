import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
const require = createRequire(import.meta.url)
const programs = new Map()
function load(path, mocks, global = {}) {
  let program = programs.get(path)
  if (!program) {
  const source = fs.readFileSync(new URL('../../' + path, import.meta.url), 'utf8')
  const r = ts.transpileModule(source, { fileName: path, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true }, reportDiagnostics: true })
  assert.deepEqual(r.diagnostics.map(d => ts.flattenDiagnosticMessageText(d.messageText, ' ')), [])
    program = new Function('require', 'module', 'exports', 'global', r.outputText)
    programs.set(path, program)
  }
  const m = { exports: {} }
  program(id => Object.hasOwn(mocks, id) ? mocks[id] : id.startsWith('.') || id.startsWith('@/') ? {} : require(id), m, m.exports, global)
  return m.exports
}
const song = id => ({ id, name: id, singer: 'Fixture', source: 'wy', meta: {} })
const list = (id, songId) => ({ id, name: id, locationUpdateTime: null, list: [song(songId)] })
const data = () => ({ defaultList: [], loveList: [], userList: [], tempList: [song('local-temp')] })
const fmt = load('src/core/sync/webdavBackupFormat.ts', {})
const validate = load('src/core/sync/listBackupCompat.ts', {})
const alg = load('src/core/sync/webdavPlaylistMerge.ts', {})
const review = load('src/core/sync/webdavReview.ts', { './listBackupCompat': validate, './webdavPlaylistMerge': alg })
function harness() {
  const local = data(), remote = data(), writes = [], notice = [], puts = [], gets = []
  local.userList.push(list('aaa','from-a'),list('local-only','b'),list('userlist_wy_sync_123','private'))
  remote.userList.push(list('aaa','from-cloud'),list('new','added'),list('userlist_wy_sync_123','cloud-private'))
  const settings = { 'sync.webdav.url': 'https://fixture.invalid', 'sync.webdav.syncLists':true, 'sync.webdav.syncSettings':true,
    'sync.webdav.autoSync':true, 'sync.webdav.autoSyncFrequency':'realtime', 'player.isLyricBold':false, 'player.isShowLyricRoma':true, 'common.wy_cookie':'do-not-read' }
  const rs = { 'player.isLyricBold':true, 'player.isShowLyricRoma':false, 'common.wy_cookie':'remote-secret', 'playDetail.foliaRandom': true }
  const ev = {}, se = {}, tasks = []
  const manifest = { version:1, files: { 'playlists.json':{batch:'100-a',lastModified:100},'settings.json':{batch:'100-b',lastModified:100} } }
  const so = load('src/core/sync/webdavSync.ts', {
    '@/store/setting/state':{setting:settings}, './webdavReview':review, './webdavBackupFormat':fmt,
    '@/utils/webdav':{ readBackupManifest:async()=>({ content:JSON.stringify(manifest),etag:'"1"' }),
      downloadFile:async path=>{gets.push(path); return JSON.stringify({lastModified:100,data:path.endsWith('playlists.json') ? remote : rs})},
      uploadFile:async(path)=>{puts.push(path)},writeBackupManifest:async()=>{} },
    './syncHelpers':{getAllDataForSync:async s=>({...(s.lists?{lists:local}:{}),...(s.settings?{settings}:{} )}),restoreBackupData:async d=>{writes.push(d)}},
    '@/utils/tools':{toast:r=>notice.push(r)},'@/core/common':{updateSetting:v=>Object.assign(settings,v)},
    '@/utils/common':{debounce:f=>()=>{tasks.push(f)}},'@/core/webdavMusic/logger':{webDAVLog:{warn(){},error(){}}},
  },{app_event:{on:(id,cb)=>{ev[id]=cb}},state_event:{on:(id,cb)=>{se[id]=cb}}})
  return {local,remote,settings,rs,so,writes,notice,gets,puts,ev,tasks,manifest}
}
describe('settings → sync: production handler, no network or private media',()=>{
  it('selects one remote playlist; keeps local-only, private, temp and unchecked lists',async()=>{
    const h=harness()
    await h.so.reviewWebDAVBackup('lists',async rows=>{
      assert.deepEqual(rows.map(r=>r.label),['aaa','new'])
      return new Set([rows.find(r=>r.label==='aaa').id])
    })
    assert.equal(h.writes.length,1)
    assert.deepEqual(h.writes[0].lists.userList.map(x=>[x.id,x.list[0].id]),[['aaa','from-cloud'],['local-only','b'],['userlist_wy_sync_123','private']])
    assert.deepEqual(h.writes[0].lists.tempList,h.local.tempList)
    assert.equal(h.puts.length,0)
  })
  it('cancel and empty selections do not write',async()=>{
    for (const pick of [null,new Set()]) { const h=harness(); await h.so.reviewWebDAVBackup('lists',async()=>pick); assert.equal(h.writes.length,0) }
  })
  for (const side of ['local','remote','account']) it('rejects changes during review: '+side,async()=>{
    const h=harness(); await h.so.reviewWebDAVBackup('lists',async rows=>{
      if(side==='local') h.local.loveList.push(song('concurrent')); else if(side==='remote') h.remote.userList.length=0; else h.settings['sync.webdav.username']='other'
      return new Set([rows[0].id])
    }); assert.equal(h.writes.length,0); assert.match(h.notice.at(-1),/重新查看/)
  })
  it('settings review excludes secrets/plugins, preserves unchecked choices', async()=>{
    const h=harness();await h.so.reviewWebDAVBackup('settings',async rows=>{
      assert.deepEqual(rows.map(r=>r.id).sort(),['player.isLyricBold','player.isShowLyricRoma'])
      return new Set(['player.isLyricBold','common.wy_cookie'])
    }); assert.equal(h.settings['player.isLyricBold'],true); assert.equal(h.settings['player.isShowLyricRoma'],true)
    assert.equal(h.settings['common.wy_cookie'],'do-not-read'); assert.equal(h.puts.length,0)
    assert.ok(h.gets.every(s=>s.endsWith('settings.json')))
  })
  it('cold start checks manifest without publishing over another device',async()=>{
    const h=harness(); assert.equal(await h.so.triggerScheduledWebDAVSync(),true); assert.equal(h.puts.length,0); assert.match(h.notice.at(-1),/云端备份有更新/)
  })
  it('edits during a review are dispatched after closing it and upload only that domain',async()=>{
    const h=harness(); await h.so.reviewWebDAVBackup('lists',async()=>{h.ev.webdavSyncChanged('lists');return null})
    assert.equal(h.tasks.length,1);h.tasks.shift()(); await new Promise(r=>setImmediate(r))
    assert.equal(h.puts.length,1);assert.match(h.puts[0],/playlists.json$/)
  })
})
describe('slightly later: visible queue entry point',()=>{
  const make = () => {
    const q = [], opts = { fail:false }, notices = []
    const p = load('src/core/player/playLater.ts', {
      '@/store/player/state':{playInfo:{playerListId:null}},'@/store/setting/state':{setting:{}},
      '@/config/constant':{LIST_IDS:{DOWNLOAD:'downloads',TEMP:'temp'}},'@/utils/listManage':{getListMusics:async()=>{ if(opts.fail) throw new Error(); return [...q] }},
      '@/core/list':{overwriteListMusics:async(id,songs)=>{assert.equal(id,'temp');await new Promise(r=>setImmediate(r));q.splice(0,q.length,...songs)}},
      '@/utils/tools':{toast:m=>notices.push(m)} },{i18n:{t:t=>t}})
    return {q,opts,notices,p}
  }
  it('rapid additions and duplicates keep order and do not disappear',async()=>{const h=make(); await Promise.all([h.p.addPlayLater([song('a'),song('a')]),h.p.addPlayLater([song('b')])]);assert.deepEqual(h.q.map(t=>t.id),['a','b'])})
  it('does not replace an unreadable visible queue',async()=>{const h=make();h.opts.fail=true; h.q.push(song('keep'));await h.p.addPlayLater([song('new')]);assert.deepEqual(h.q.map(t=>t.id),['keep']);assert.deepEqual(h.notices,['op_failed'])})
})
it('Settings → Sync buttons open a searchable chooser; only checked rows are applied; cancel is a no-op', async () => {
  const h = harness()
  let ptr = 0
  const slots = []
  const react = {
    memo: fn => fn, useCallback: fn => fn, useMemo: fn => fn(), useEffect() {},
    useRef(v) { const i = ptr++; return slots[i] ??= {current:v} },
    useState(v) { const i = ptr++; if (!(i in slots)) slots[i] = v
      return [slots[i], next => { slots[i] = typeof next === 'function' ? next(slots[i]) : next }] },
  }
  const jsx = (type, props) => ({type,props})
  const base = { react, 'react/jsx-runtime': {jsx,jsxs:jsx}, 'react-native': Object.fromEntries(['FlatList','Modal','Pressable','SafeAreaView','TextInput','View'].map(k=>[k,k])),
    '@/components/common/Text':'Text','../../components/Button':'Button','@/store/theme/hook':{useTheme:()=>({})} }
  const dialog = load('src/screens/Home/Views/Setting/settings/Sync/WebDAVReviewDialog.tsx',base)
  const screen = load('src/screens/Home/Views/Setting/settings/Sync/index.tsx',{...base, './WebDAVReviewDialog':dialog,'@/core/sync/webdavSync':h.so,
    '@/lang':{useI18n:()=>k=>k},'@/store/setting/hook':{useSettingValue:k=>h.settings[k]},'@/utils/tools':{createStyle:x=>x}})
  function render() { ptr=0; const all=[]; const walk=x=>{if(Array.isArray(x)){x.forEach(walk);return}if(!x?.props)return;all.push(x);walk(x.props.children)};walk(screen.default());return all }
  const button = (all,txt)=>all.find(x=>x.type==='Button' && x.props.children===txt)
  button(render(),'按歌单恢复').props.onPress();await new Promise(r=>setImmediate(r))
  let all=render()
  assert.ok(all.find(x=>x.type==='Modal'))
  const search=all.find(x=>x.type==='TextInput');assert.equal(search.props.style.height,42)
  search.props.onChangeText('AAA'); all=render();const fl=all.find(x=>x.type==='FlatList')
  assert.deepEqual(fl.props.data.map(x=>x.label),['aaa'])
  fl.props.renderItem({item:fl.props.data[0]}).props.onPress()
  all=render(); const apply=all.find(x=>x.type==='Button' && Array.isArray(x.props.children))
  assert.equal(apply.props.disabled,false);apply.props.onPress();await new Promise(r=>setImmediate(r))
  assert.equal(h.writes.length,1);assert.equal(h.writes[0].lists.userList[0].list[0].id,'from-cloud')
  button(render(),'按项恢复常用设置').props.onPress();await new Promise(r=>setImmediate(r));button(render(),'取消').props.onPress()
  await new Promise(r=>setImmediate(r));assert.equal(h.settings['player.isLyricBold'],false)
})
