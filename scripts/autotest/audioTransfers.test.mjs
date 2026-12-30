import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import { runInNewContext } from 'node:vm'

const require = createRequire(import.meta.url)
const ts = require('typescript')
const compile = (source) => ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
}).outputText
const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8')
const load = (program, context) => {
  const exports = {}
  runInNewContext(program, { exports, console: { log() {}, warn() {} }, Buffer, ...context })
  return exports
}

test('bounded range probes distinguish full size, partial size and unknown size', async () => {
  let response
  const { probeAudioRange } = load(compile(read('src/utils/urlProbe.ts')), {
    require: () => ({ NativeModules: { UtilsModule: { probeAudioRange: async () => response } } }),
  })
  response = { status: 206, headers: { 'content-range': 'bytes 0-0/5242880', 'content-length': '1' }, hasBody: true }
  assert.equal((await probeAudioRange('https://audio.invalid')).totalBytes, 5242880)
  response = { status: 206, headers: { 'content-length': '1' }, hasBody: true }
  assert.equal((await probeAudioRange('https://audio.invalid')).totalBytes, 0)
  response = { status: 200, headers: { 'content-length': '5242880' }, hasBody: true }
  assert.equal((await probeAudioRange('https://audio.invalid')).totalBytes, 5242880)
  response = { status: 200, headers: {}, hasBody: true }
  const unknown = await probeAudioRange('https://audio.invalid')
  assert.equal(unknown.totalBytes, 0)
  assert.equal(unknown.hasBody, true)
})

const downloadSource = ts.createSourceFile('download.ts', read('src/core/download.ts'), ts.ScriptTarget.Latest, true)
// startDownload/savePlaybackCache 依赖的模块级声明一并抽出（reuploadPaths、
// 唯一路径选择、缓存保存的元数据队列），测的仍是仓库里的真实实现。
const downloadProgram = compile([
  'reuploadPaths', 'isDownloadPathTaken', 'getUniqueDownloadFilePath',
  'startDownload', 'cacheSaveMetadata', 'savePlaybackCache',
].map((name) =>
  downloadSource.statements.find((node) => ts.isVariableStatement(node) &&
    node.declarationList.declarations.some((declaration) => declaration.name.getText(downloadSource) === name))
    .getText(downloadSource).replace(/^export /, '')
).join('\n') + '\nexports.startDownload = startDownload\nexports.savePlaybackCache = savePlaybackCache')

const setup = (target, existing = 'waiting') => {
  const files = new Map([['/music/song.mp3', 'old copy']])
  const song = { id: 'song', name: 'Song', source: 'kw' }
  const task = {
    id: `song-128k-${target}`, musicInfo: song, status: existing, target, quality: '128k',
    fileName: 'song', filePath: target === 'local' ? '/music/song.mp3' : '/cache/song.mp3',
    progress: {}, metadataStatus: {},
  }
  const tasks = [task]
  let status = 200
  let uploadError
  let downloads = 0
  let exports = 0
  const update = (id, fields) => Object.assign(tasks.find((item) => item.id === id), fields)
  const program = load(downloadProgram, {
    getTaskTarget: (task) => task.target,
    getLocalDownloadDir: () => '/music',
    getDownloadFileName: () => 'song',
    getDownloadHeaders: () => ({}),
    isWebDavConfigured: () => true,
    getMusicUrl: async () => 'https://audio.invalid/song.mp3',
    requestStoragePermission: async () => {},
    extractAudioExtensionFromUrl: () => 'mp3',
    existsFile: async (path) => files.has(path),
    unlink: async (path) => files.delete(path),
    taskQueue: [],
    activeDownloadTasks: new Map(),
    currentDownloadTask: null,
    toMD5: (input) => input,
    readFileHeader: async (path) => Buffer.from(files.get(path) ?? ''),
    detectAudioExtension: () => 'mp3',
    handleMetadata: async (_task, path) => path,
    toast: () => {},
    removeTask: () => {},
    sizeFormate: (size) => `${size}`,
    saveDownloadTasks: async () => {},
    getTaskAudioFileName: () => 'song.mp3',
    uploadWebDavFile: async ({ localPath }) => {
      assert.equal(files.get(localPath), 'new copy')
      if (uploadError) throw new Error('HTTP 507')
      return { remotePath: '/dav/song.mp3' }
    },
    RNFetchBlob: {
      fs: {
        dirs: { CacheDir: '/cache', MusicDir: '/music' },
        stat: async () => ({ size: 8 }),
        scanFile: async () => {},
        exists: async (path) => files.has(path),
        mv: async (from, to) => { files.set(to, files.get(from)); files.delete(from) },
        cp: async (from, to) => { files.set(to, files.get(from)) },
      },
      config: ({ path }) => ({
        fetch() {
          downloads++
          files.set(path, status === 200 ? 'new copy' : 'HTTP error response')
          return Object.assign(Promise.resolve({ info: () => ({ status, headers: {} }), path: () => path }), { progress() {} })
        },
      }),
    },
    settingState: { setting: { 'player.savePlaybackCache': true, 'download.writeLyric': false, 'download.path': '/music' } },
    downloadState: { tasks },
    downloadActions: {
      updateTask: update,
      addTask: (task) => tasks.push(task),
      removeTask: (id) => tasks.splice(tasks.findIndex((item) => item.id === id), 1),
    },
    NativeModules: { TrackPlayerModule: { async exportCachedAudio() {
      exports++
      files.set('/music/.cached', 'new copy')
      return '/music/.cached'
    } } },
  })
  return {
    task, files, song, program,
    failDownload() { status = 403 },
    failUpload(value) { uploadError = value },
    get downloads() { return downloads },
    get exports() { return exports },
  }
}

test('a normal source returning 403 removes only its staging file', async () => {
  const fixture = setup('local')
  fixture.failDownload()
  await assert.rejects(fixture.program.startDownload(fixture.task), /HTTP 403/)
  assert.equal(fixture.task.status, 'downloading')
  assert.deepEqual([...fixture.files], [['/music/song.mp3', 'old copy']])
})

test('WebDAV failure retains the staged audio and retry sends it without a second download', async () => {
  const fixture = setup('webdav')
  fixture.failUpload(true)
  await fixture.program.startDownload(fixture.task)
  assert.equal(fixture.task.status, 'error')
  assert.equal(fixture.files.get(fixture.task.localFilePath), 'new copy')
  fixture.task.status = 'waiting'
  fixture.failUpload(false)
  await fixture.program.startDownload(fixture.task)
  assert.equal(fixture.downloads, 1)
  assert.equal(fixture.task.status, 'completed')
  assert.equal(fixture.files.has(fixture.task.localFilePath), false)
})

test('cache save can replace failed or missing downloads and defers paused downloads', async () => {
  for (const status of ['error', 'completed', 'paused']) {
    const fixture = setup('local', status)
    fixture.task.filePath = '/music/missing.mp3'
    const saved = await fixture.program.savePlaybackCache(fixture.song, '128k', 'https://audio.invalid/song.mp3')
    assert.equal(saved, status !== 'paused')
    assert.equal(fixture.exports, status === 'paused' ? 0 : 1)
    assert.equal(fixture.files.get('/music/song.mp3'), 'old copy')
    if (saved) assert.equal(fixture.files.get(fixture.task.filePath), 'new copy')
  }
})

test('WebDAV PUT reports success only after a successful response', async () => {
  const source = ts.createSourceFile('webdav.ts', read('src/utils/webdav.ts'), ts.ScriptTarget.Latest, true)
  const upload = source.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === 'uploadWebDavFile')
  let status = 403
  const progress = []
  const { uploadWebDavFile } = load(compile(upload.getText(source)), {
    getClient: () => ({}),
    ensureDirectoryExists: async () => {},
    settingState: { setting: { 'sync.webdav.url': 'https://dav.invalid' } },
    RNFetchBlob: {
      fs: { stat: async () => ({ size: 12 }) },
      wrap: (path) => path,
      // 合并后 uploadWebDavFile 用 RNFetchBlob.fetch('PUT', ...) 直传
      fetch: async () => ({ info: () => ({ status }) }),
    },
  })
  const args = { localPath: '/cache/song.mp3', fileName: 'song.mp3', onProgress: (...values) => progress.push(values) }
  await assert.rejects(uploadWebDavFile(args), /HTTP 403/)
  status = 507
  await assert.rejects(uploadWebDavFile(args), /HTTP 507/)
  assert.deepEqual(progress, [])
  status = 201
  assert.equal((await uploadWebDavFile(args)).remotePath, '/LX_Music/song.mp3')
  assert.deepEqual(progress, [[12, 12]])
})
