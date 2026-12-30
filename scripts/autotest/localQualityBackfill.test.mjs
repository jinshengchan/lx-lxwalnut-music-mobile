import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import { test } from 'node:test'

const ts = createRequire(import.meta.url)('typescript')
const read = file => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8')

// 从 utils.ts 里把注册表相关的几个声明原样抽出来拼成一个可执行模块，
// 这样测的是仓库里的真实实现而不是复制品。
const loadRegistry = () => {
  const file = 'src/core/music/utils.ts'
  const source = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true)
  const names = new Set([
    'QUALITY_RANK',
    'declaredQualityByUrl',
    'recordDeclaredMusicUrlQuality',
    'getDeclaredMusicUrlQuality',
  ])
  const parts = source.statements
    .filter(statement => ts.isVariableStatement(statement) &&
      statement.declarationList.declarations.some(d => names.has(d.name.getText(source))))
    .map(statement => statement.getText(source))
  assert.equal(parts.length, names.size, 'registry statements not found in utils.ts')
  const code = `${parts.join('\n')}\nexports.record = recordDeclaredMusicUrlQuality\nexports.get = getDeclaredMusicUrlQuality`
  const { outputText } = ts.transpileModule(code, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  })
  const exports = {}
  runInNewContext(outputText, { exports })
  return exports
}

test('declared quality from the fetch layer is returned for the same url', () => {
  const registry = loadRegistry()
  // qs hires 降标场景：取流层声明实际档位是 320k，url 是解密后的 file://
  registry.record('file:///cache/qs_cenc_dec_1.m4a', '320k')
  assert.equal(registry.get('file:///cache/qs_cenc_dec_1.m4a'), '320k')
  registry.record('file:///cache/qs_cenc_dec_2.flac', 'hires')
  assert.equal(registry.get('file:///cache/qs_cenc_dec_2.flac'), 'hires')
})

test('no confirmed source leaves the quality unknown', () => {
  const registry = loadRegistry()
  assert.equal(registry.get('file:///music/never_declared.m4a'), undefined)
  // 未知档位名不许进注册表，避免脏数据冒充已确认档位
  registry.record('file:///music/bogus.m4a', '999k')
  assert.equal(registry.get('file:///music/bogus.m4a'), undefined)
})

test('player file:// branch uses download record, then declared quality, else stays unknown', () => {
  const player = read('src/core/player/player.ts')
  const start = player.indexOf("if (isCloudDriveMusic || !/^https?:")
  const branch = player.slice(start, player.indexOf('const resolvedSong', start))
  // ① 下载记录里保存的档位，并标记 confirmed
  assert.match(branch, /resolvedMusicInfo\.metadata\.quality/)
  assert.match(branch, /qualityConfidence: downloadedQuality \? 'confirmed' : undefined/)
  // ② 取流层声明的档位
  assert.match(branch, /getDeclaredMusicUrlQuality\(url\)/)
  assert.match(branch, /actualQuality: declaredQuality/)
  // ③ 没有可信来源时返回裸 result，绝不拿请求档位冒充实际档位
  assert.match(branch, /\n    return result\r?\n/)
  assert.doesNotMatch(branch, /actualQuality:\s*(selectedQuality|requestedQuality)/)
})

test('online and local fetch chains record declared quality by url', () => {
  const online = read('src/core/music/online.ts')
  assert.match(online, /if \(declaredQuality\) recordDeclaredMusicUrlQuality\(result\.url, declaredQuality\)/)
  const local = read('src/core/music/local.ts')
  assert.match(local, /recordDeclaredMusicUrlQuality\(url, targetQuality\)/)
})

test('file playback keeps unknown quality out of the badge and clears it on a confirmed track', async () => {
  const player = read('src/core/player/player.ts')
  const component = read('src/screens/PlayDetail/components/PlaybackSourceQuality.tsx')
  const resolve = player.slice(player.indexOf('  const getResolvedUrl ='), player.indexOf('  void getResolvedUrl()'))
  const submit = player.slice(player.indexOf('      if (!result || !isCurrentRequest())'), player.indexOf("      global.lx.gettingUrlId = ''"))
  // handlePlay 合并后在 canReuseUrl 与 globalDefaultQuality 之间插入了初始化/
  // 投屏等 await 步骤，只抽这两段纯判定，避免把 await 拼进同步函数。
  const canReuse = player.slice(player.indexOf('  const canReuseUrl ='), player.indexOf('  // Set intent before any await'))
  const defaultQuality = player.slice(player.indexOf('  const globalDefaultQuality ='), player.indexOf('  if (playerState.playQuality !== globalDefaultQuality)'))
  const reuse = `${canReuse}\n${defaultQuality}`
  const badge = component.slice(component.indexOf('  const qualityBadge ='), component.indexOf('  const sourceKey ='))
  const code = `
    let lastResolvedUrl, lastResolvedMusicId, lastResolvedWasLocalMatch
    let lastResolvedOnlineQuality, lastResolvedActualQuality
    ${resolve}
    exports.play = async () => { const result = await getResolvedUrl(); ${submit} }
    exports.badge = () => { const playQuality = playerState.playQuality; ${badge} return qualityBadge.text }
    exports.replayQuality = () => { ${reuse} return globalDefaultQuality }
  `
  const { outputText } = ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2020 } })
  const exports = {}
  const playerState = { playQuality: 'hires' }
  const playMusicInfo = {}
  const musicInfo = { id: 'song' }
  let resolved = { url: 'file:///music/audio.m4a', musicInfo }
  runInNewContext(outputText, {
    exports,
    playerState,
    playMusicInfo,
    QUALITY_RANK: ['hires', '320k'],
    QUALITY_BADGES: { hires: { text: 'Hi-Res' }, '320k': { text: 'HQ' } },
    onlineQuality: undefined,
    preferLocal: false,
    isRefresh: false,
    allowToggleSource: true,
    isLoading: false,
    isLocal: false,
    restoreInfo: null,
    selected: musicInfo,
    musicInfo,
    global: { lx: {} },
    console: { log() {} },
    isCurrentRequest: () => true,
    resolveRelayMusic: async () => null,
    getMusicPlayUrl: async () => resolved,
    getPreferredQuality: () => 'hires',
    playerAction: {
      setPlayQuality: value => { playerState.playQuality = value },
      setActualSource: (_, _matchedLocal, isFileQualityUnknown) => {
        playMusicInfo.isFileQualityUnknown = isFileQualityUnknown
      },
    },
  })
  await exports.play()
  assert.equal(exports.badge(), '未知')
  assert.equal(playerState.playQuality, 'hires')
  resolved = { ...resolved, actualQuality: '320k' }
  await exports.play()
  assert.equal(exports.badge(), 'HQ')
  assert.equal(exports.replayQuality(), '320k')
})
