import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import { test } from 'node:test'

const ts = createRequire(import.meta.url)('typescript')
const read = file => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8')
const loadVariable = (file, name, globals = {}) => {
  const source = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true)
  const node = source.statements.find(statement => ts.isVariableStatement(statement) &&
    statement.declarationList.declarations.some(declaration => declaration.name.getText(source) === name))
  const code = `${node.getText(source)}\nexports.value = ${name}`
  const exports = {}
  const { outputText } = ts.transpileModule(code, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  })
  runInNewContext(outputText, { exports, ...globals })
  return exports.value
}

test('completed downloads use the native rename binding', () => {
  const source = read('src/core/download.ts')
  assert.match(source, /import\s*\{\s*renameDownloadFile\s*\}\s*from\s*'@\/utils\/nativeModules\/utils'/)
})

test('a changed extension keeps the old file when re-downloading', async () => {
  const files = new Set(['/music/song.mp3'])
  const old = { id: 'song-128k-local', status: 'completed', filePath: '/music/song.mp3' }
  const tasks = [old]
  const queue = []
  const song = { id: 'song', name: 'Song', source: 'qs' }
  const addTask = loadVariable('src/core/download.ts', 'addTask', {
    getFileExtension: () => 'm4a', getDownloadFileName: () => 'song', toMD5: value => value,
    getLocalDownloadDir: () => '/music', downloadState: { tasks }, taskQueue: queue,
    activeDownloadTasks: new Map(), runningTasks: new Set(),
    removeTaskInternal: async () => { tasks.pop() },
    reserveDownloadFilePath: async () => '/music/song.m4a',
    unlink: async path => files.delete(path),
    downloadActions: { addTask(task) { tasks.push(task) } },
    reservedDownloadPaths: new Set(), batchTaskIds: [], processQueue() {},
  })
  await addTask(song, '128k', false, 'local', 'replace')
  assert.equal(queue[0].filePath, '/music/song.m4a')
  assert.ok(files.has(old.filePath))
})

test('downloaded playback unwraps music info and uses its saved quality', () => {
  const player = read('src/core/player/player.ts')
  const body = player.slice(player.indexOf('const result: MusicPlayUrlResult'), player.indexOf('const qualitySizes =', player.indexOf('const result: MusicPlayUrlResult')))
  assert.match(body, /'progress' in resolvedMusicInfo/)
  assert.match(body, /resolvedMusicInfo\.metadata\.quality/)
  assert.match(body, /resolvedMusicInfo\.metadata\.musicInfo/)
})

test('Qishui AAC fallback only accepts the requested standard tier', () => {
  const pick = loadVariable('src/utils/musicSdk/qs/musicDetail.js', 'selectVideo', {
    parseVideoModel: value => typeof value === 'string' ? JSON.parse(value) : value,
  })
  const high = { main_url: 'https://audio.invalid/high.m4a', video_meta: { quality: 'highest' } }
  const standard = { main_url: 'https://audio.invalid/standard.m4a', video_meta: { quality: 'higher' } }
  assert.equal(pick([standard, high], '320k'), high)
  assert.equal(pick([standard, high], '128k'), standard)
  assert.equal(pick([standard, high], 'master'), null)
  assert.equal(pick([high], '128k'), null)
})

test('Qishui direct original WAV needs a trusted URL and a PCM header', async () => {
  const calls = []
  let prefix = 'pcm'
  const pick = loadVariable('src/utils/musicSdk/qs/musicDetail.js', 'probeVerifiedClear', {
    Buffer,
    parseVideoModel: value => value,
    playHeaders: {},
    hasPcmWavHeader: value => value === 'pcm',
    readHiResFormat: () => undefined,
    probeAudioRange: async url => {
      calls.push(url)
      return {
        hasBody: true, status: 206, totalBytes: 41543742, prefixBase64: prefix,
        headers: { get: () => 'bytes 0-4095/41543742' },
      }
    },
  })
  const direct = { main_url: 'https://v1-hscy.ixigua.com/original.wav', definition: '240p' }
  const record = await pick([{ main_url: 'https://untrusted.invalid/original.wav' }, direct], 'master')
  assert.equal(record.format, 'wav')
  assert.equal(record.bytes, 41543742)
  assert.deepEqual(calls, [direct.main_url])
  calls.length = 0
  const encoded = url => Buffer.from(url).toString('base64')
  const original = { quality: 'original', vtype: 'wav', encryption_method: '' }
  const vehicleCdn = 'https://v26-hscy.volcautovod.com/original.wav'
  const result = await pick([
    { ...original, main_url: encoded('https://volcautovod.com.evil.invalid/original.wav') },
    { ...original, main_url: encoded('http://v26-hscy.volcautovod.com/original.wav') },
    { ...original, encryption_method: 'cenc-aes-ctr', main_url: encoded(vehicleCdn) },
    { ...original, main_url: encoded(vehicleCdn) },
  ], 'master')
  assert.equal(result?.url, vehicleCdn)
  assert.deepEqual(calls, [vehicleCdn])
  assert.equal(await pick([{ quality: 'hi_res', main_url: vehicleCdn }], 'hires'), null)
  assert.equal((await pick([{ ...original, main_url: encoded(direct.main_url) }], 'master'))?.url, direct.main_url)
  prefix = 'aac'
  assert.equal(await pick([direct], 'master'), null)
  assert.equal(await pick([direct], 'hires'), null)
})

test('a failed original WAV probe can retry the same cached ticket', async () => {
  const result = { url: 'https://v1-hscy.ixigua.com/original.wav', format: 'wav' }
  let calls = 0
  const verify = loadVariable('src/utils/musicSdk/qs/musicDetail.js', 'verifyOriginalTicket', {
    probeVerifiedClear: async () => ++calls === 1 ? null : result,
  })
  const ticket = { directVideoList: [], videoList: [] }
  const first = verify(ticket)
  assert.equal(verify(ticket), first)
  assert.equal(await first, null)
  assert.equal(await verify(ticket), result)
  assert.equal(await verify(ticket), result)
  assert.equal(calls, 2)
})
