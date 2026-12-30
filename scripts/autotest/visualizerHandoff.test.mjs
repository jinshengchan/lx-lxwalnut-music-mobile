import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'

const src = readFileSync(new URL('../../src/screens/PlayDetail/Visualizer/WebViewSyncManager.ts', import.meta.url), 'utf8')
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText
const turn = () => new Promise(resolve => setImmediate(resolve))
function deferred() { let resolve; const promise = new Promise(r => { resolve = r }); return { promise, resolve } }
function harness(playing = true) {
  const log = [], msg = []
  const songs = ['a','b','c'].map(id => ({ id, name: '同名歌', singer: id, interval:'3:05', meta:{} }))
  const state = { isPlay:playing, progress:{ nowPlayTime:11 }, playMusicInfo:{ musicInfo:songs[0],listId:'list' } }
  const bridge = { setWebViewRef(){}, setReady(){}, send(type, d={}) { msg.push({type, ...d}) }, getSongUrl:async()=>'https://example.test/song', initProxy:async()=>1, getLrc:async()=>'', getPlaylist:async()=>songs }
  const player = { getPlayIntent:()=>state.isPlay, pause:async()=>{ state.isPlay=false;log.push('pause') }, play:()=>log.push('play'), setMusicUrl:s=>log.push('reload:'+s.id) }
  const mocks = { '@/config/constant':{ MUSIC_TOGGLE_MODE:{} }, '@/core/common':{}, '@react-native-async-storage/async-storage':{ default:{ getItem:async()=>null } }, '@/store/player/state':{ default:state }, '@/store/setting/state':{ default:{ setting:{} } }, '@/core/visualizer/LxmHeadlessServer':{ lxmHeadlessServer:bridge }, '@/core/init/player/playStats':{ recordExternalPlay:s=>log.push('stats:'+s.id) }, '@/core/player/player':player, '@/core/player/progress':{setNowPlayTime:v=>log.push('newseek:'+v)}, '@/utils/webPlayerLog':{ webPlayerLog(){} } }
  const exports = {}
  vm.runInNewContext(js, { exports, require:k=>mocks[k], setTimeout, clearTimeout, global:{ app_event:{setProgress:v=>log.push('seek:'+v)} } })
  const manager = new exports.WebViewSyncManager({current:{}})
  const event = (type, data={})=>manager.handleWebViewMessage({nativeEvent:{data:JSON.stringify({id:data.id,token:data.token,...(type==='audioPosition'||type==='audioPaused'?{position:data.position}:{}),type})}})
  function start() { manager.activate(); event('ready');manager.onTrackChanged() }
  const last = type => msg.filter(m=>m.type===type).at(-1)
  return { manager, bridge, player, log, msg, state, songs, start, event, last }
}

test('page ready / slow lyrics keep native playing until media really plays; exit seeks and resumes', async()=>{
  const h=harness(), lyrics=deferred()
  h.bridge.getLrc=()=>lyrics.promise
  h.start();await turn()
  const a=h.last('prepareAudio')
  assert.equal(a.position,11);assert.equal(a.autoplay,true)
  h.event('audioReady',a);assert.deepEqual(h.log,[])
  h.event('audioPlaying',a);await turn()
  assert.deepEqual(h.log,['pause','stats:a']);assert.equal(h.last('commitAudio').id,'a')
  h.event('audioPosition',{...a,position:27});h.manager.destroy();await turn()
  assert.deepEqual(h.log,['pause','stats:a','seek:27','play'])
  lyrics.resolve('late');await turn();assert.equal(h.last('setLyrics'),undefined)
})

test('initially paused: no autoplay; manual web play resumes native on exit, manual pause stays paused',async()=>{
  for(const keepPlaying of [true,false]) {
    const h=harness(false);h.start();await turn()
    const a=h.last('prepareAudio');assert.equal(a.autoplay,false)
    h.event('audioReady',a);h.event('audioPlaying',a);await turn()
    h.event('audioPosition',{...a,position:44})
    if(!keepPlaying) h.event('audioPaused',{...a,position:44})
    h.manager.destroy();await turn()
    assert.deepEqual(h.log,keepPlaying?['stats:a','seek:44','play']:['stats:a'])
  }
})

test('stale URLs, lyrics and errors cannot take over a new same-title song',async()=>{
  const h=harness(), url=deferred(), lyrics=deferred()
  h.bridge.getSongUrl=()=>h.state.playMusicInfo.musicInfo.id==='a'?url.promise:Promise.resolve('good')
  h.bridge.getLrc=()=>h.state.playMusicInfo.musicInfo.id==='b'?lyrics.promise:Promise.resolve('lyrics c')
  h.start()
  h.state.playMusicInfo.musicInfo=h.songs[1];h.manager.onTrackChanged();await turn()
  const b=h.last('prepareAudio');assert.equal(b.id,'b');assert.equal(h.last('loadPlaylist').currentIndex,1)
  h.state.playMusicInfo.musicInfo=h.songs[2];h.manager.onTrackChanged();await turn()
  url.resolve('wrong');lyrics.resolve('wrong');h.event('audioFailed',b);await turn()
  assert.deepEqual(h.msg.filter(x=>x.type==='prepareAudio').map(x=>x.id),['b','c'])
  assert.deepEqual(h.msg.filter(x=>x.type==='setLyrics').map(x=>x.lrc),['lyrics c'])
  const c=h.last('prepareAudio');h.event('audioPlaying',c);await turn()
  h.event('audioPosition',{...c,position:39});h.manager.destroy();await turn()
  assert.deepEqual(h.log,['pause','stats:c','newseek:39','reload:c'])
})

test('unplayable URL and decoder errors never interrupt native sound; late pause completion restores once',async()=>{
  for(const failure of ['url','media','during-pause']) {
    const h=harness(), pending=deferred()
    if(failure==='url') h.bridge.getSongUrl=async()=>''
    if(failure==='during-pause') h.player.pause=()=>{h.log.push('pause');return pending.promise}
    h.start();await turn()
    const a=h.last('prepareAudio')
    if(failure==='media') h.event('audioFailed',a)
    if(failure==='during-pause') h.event('audioPlaying',a)
    h.manager.destroy();pending.resolve();await turn()
    assert.deepEqual(h.log,failure==='during-pause'?['pause','play']:[])
    assert.equal(h.last('commitAudio'),undefined)
  }
})
