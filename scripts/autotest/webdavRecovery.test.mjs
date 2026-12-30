import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import ts from 'typescript'

const require = createRequire(import.meta.url)

function loadModule(path, modules) {
  const source = readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText
  const module = { exports: {} }
  const globals = { app_event: { on() {} }, state_event: { on() {} } }
  new Function('require', 'exports', 'module', 'global', code)(
    id => Object.hasOwn(modules, id) ? modules[id] : id.startsWith('.') || id.startsWith('@/') ? {} : require(id),
    module.exports, module, globals
  )
  return module.exports
}

const log = { error() {}, warn() {} }

test('WebDAV rescan keeps existing index when a subdirectory or the root cannot be read', async () => {
  for (const [status, failedPath] of [[503, '/album'], [404, '/'], [409, '/album']]) {
    const oldConfig = { selectedFolder: null, songs: [] }
    let writes = 0
    const { scanWebDAVSongs } = loadModule('src/core/webdavMusic/drive.ts', {
      '@/store/setting/state': { setting: { 'sync.webdav.url': 'https://dav.invalid', 'sync.webdav.username': 'user' } },
      '@/plugins/storage': { getData: async () => oldConfig, saveData: async () => { writes++ } },
      './logger': { webDAVLog: log },
      webdav: { createClient: () => ({
        async getDirectoryContents(path) {
          if (path === failedPath) throw Object.assign(new Error('server error'), { status })
          return [{ type: 'directory', basename: 'album', filename: '/album' }]
        },
      }) },
    })
    await assert.rejects(scanWebDAVSongs(null), /server error/)
    assert.equal(writes, 0)
  }
})

test('WebDAV favorites keep full paths after changing scan folder and still resolve old basename records', async () => {
  const { getWebDAVDownloadUrl } = loadModule('src/core/webdavMusic/drive.ts', {
    '@/store/setting/state': { setting: { 'sync.webdav.url': 'https://dav.invalid', 'sync.webdav.username': 'user' } },
    '@/plugins/storage': { getData: async () => ({ selectedFolder: { path: '/new' }, songs: [] }) },
    './logger': { webDAVLog: log },
    webdav: { createClient: () => ({ getFileDownloadLink: path => `https://dav.invalid${path}` }) },
  })
  assert.equal(await getWebDAVDownloadUrl({ id: 'webdav_/old/sub/song.flac', meta: { fileName: 'song.flac' } }),
    'https://dav.invalid/old/sub/song.flac')
  assert.equal(await getWebDAVDownloadUrl({ id: 'old-song', meta: { remotePath: '/old/sub/song.flac' } }),
    'https://dav.invalid/old/sub/song.flac')
  assert.equal(await getWebDAVDownloadUrl({ id: 'webdav_song.flac', meta: { fileName: 'song.flac' } }),
    'https://dav.invalid/new/song.flac')
})

// The manifest/part backup layout these cases originally exercised was
// replaced upstream by per-domain files with conditional writes. The cases
// below keep the same guarantees on the current architecture: an interrupted
// upload never replaces the previous committed copy or its baseline, other
// domains are untouched, and a corrupt remote file is refused in both
// directions without writing.
test('WebDAV restores the previous committed backup after an interrupted upload', async () => {
  const quality = 'player.playQuality'
  const number = 'playStats.minListenSeconds'
  const settings = { [quality]: '320k', [number]: 250, 'common.isAutoTheme': false, 'common.isDarkTheme': false }
  const remote = new Map([['/LX/playlists.json', 'other-domain-sentinel']])
  const storage = new Map()
  const storageApi = {
    getData: async key => storage.get(key) ?? null,
    saveData: async (key, value) => { storage.set(key, JSON.parse(JSON.stringify(value))) },
    removeData: async key => { storage.delete(key) },
  }
  let failWrite = false
  let writes = 0
  const transport = {
    readSharedFile: async path => {
      const body = remote.get(path)
      return body === undefined ? { kind: 'missing' } : { kind: 'present', body, etag: body }
    },
    writeSharedFile: async (path, body, before, guard) => {
      if (!await guard()) return { kind: 'precondition_failed' }
      if ((before.kind === 'missing' ? undefined : before.body) !== remote.get(path)) {
        return { kind: 'precondition_failed' }
      }
      if (failWrite) throw new Error('interrupted')
      remote.set(path, body)
      writes++
      return { kind: 'written', current: { kind: 'present', body, etag: body } }
    },
  }
  const syncLog = { info() {}, warn() {}, error() {} }
  const profile = loadModule('src/core/playDetailProfile.ts', {})
  const defaults = loadModule('src/config/defaultSetting.ts', {
    './constant': { SIDEBAR_NAV_IDS: [] }, '@/core/playDetailProfile': profile,
    '@/core/bgTune': { BG_TUNE_REV: 1, cloneOriginalTune: () => ({}) },
  }).default
  const updateSetting = patch => { Object.assign(settings, patch) }
  const helpers = loadModule('src/core/sync/syncHelpers.ts', {
    '@/core/list': {}, '@/store/list/state': {}, '@/store/setting/state': { setting: settings },
    '@/config/defaultSetting': { __esModule: true, default: defaults },
    '@/config/constant': { LIST_IDS: {}, storageDataPrefix: {} }, '@/utils/data': {},
    '@/core/player/playStatsStore': {}, '@/utils/data/download': {}, '@/store/download/state': {},
    '@/core/oneDrive/auth': {}, '@/core/common': { updateSetting }, '@/core/playDetailProfile': profile,
    '@/core/userApi': { getUserApiBackupSnapshot: async () => undefined },
    '@/plugins/storage': storageApi,
    '@/utils/fs': { privateStorageDirectoryPath: '/device/files', existsFile: async () => false,
      mkdir: async () => {}, readDir: async () => [], readFileAsBase64: async () => undefined,
      writeFile: async () => {} },
    '@/utils/nativeModules/musicRecognition': { getRecognitionSource: async () => undefined },
    './playHistoryCompat': {}, './listBackupCompat': {},
    '@/theme/themes': { replaceSyncedThemes: async () => {}, getTheme: async () => undefined },
    '@/core/theme': { applyTheme: async () => {} },
  })
  const shared = loadModule('src/core/sync/webdavSharedState.ts', {
    'crypto-js': require('crypto-js'), '@/plugins/storage': storageApi, '@/utils/webdav': transport,
    '@/core/webdavMusic/logger': { webDAVSyncLog: syncLog },
  })
  const zip = loadModule('src/theme/themes/zipUtils.ts', {})
  const format = loadModule('src/core/sync/webdavBackupFormat.ts', { '@/theme/themes/zipUtils': zip })
  const sync = loadModule('src/core/sync/webdavOrdinarySync.ts', {
    '@/core/webdavMusic/logger': { webDAVSyncLog: syncLog },
    '@/core/common': { updateSetting }, '@/core/playDetailProfile': profile,
    '@/store/setting/action': { __esModule: true, default: { updateSetting, flushSetting: async () => {} } },
    './syncHelpers': helpers, './webdavBackupFormat': format, './webdavSharedState': shared,
  })
  const target = { key: '/LX/settings.json', path: '/LX/settings.json' }
  const run = mode => sync.syncOrdinary({
    domain: 'settings', mode, choices: {}, target, getRevision: () => 0, isCurrent: () => true,
  })
  const cloudData = () => JSON.parse(remote.get(target.path)).data

  await run('upload')
  assert.equal(cloudData()[quality], '320k')
  assert.equal(cloudData()[number], 250)
  const committedBody = remote.get(target.path)
  const committedRecord = structuredClone(await shared.getRecord(target))

  settings[quality] = 'flac'
  settings[number] = 999
  failWrite = true
  await assert.rejects(run('upload'), /interrupted/)
  failWrite = false
  assert.equal(remote.get(target.path), committedBody, 'interrupted upload keeps the previous committed copy')
  assert.deepEqual(await shared.getRecord(target), committedRecord, 'baseline does not advance on a failed upload')
  assert.equal(remote.get('/LX/playlists.json'), 'other-domain-sentinel', 'other domains are not clobbered')

  await run('download')
  assert.equal(settings[quality], '320k', 'download restores the previous committed values')
  assert.equal(settings[number], 250)

  remote.set(target.path, JSON.stringify({ version: '2', lastModified: 1, data: 42 }))
  await assert.rejects(run('download'), /备份格式无效/)
  assert.equal(settings[quality], '320k', 'corrupt remote data is not applied')

  remote.set(target.path, 'bad json')
  const writesBefore = writes
  await assert.rejects(run('upload'), /not valid JSON|Unexpected token/)
  assert.equal(writes, writesBefore, 'upload refuses to overwrite a corrupt remote file')
  assert.equal(remote.get(target.path), 'bad json')

  remote.set(target.path, committedBody)
  await run('download')
  assert.equal(settings[quality], '320k')
})

test('WebDAV backup part upload treats an unsuccessful PUT as a failure', async () => {
  const remote = new Map([['/LX_Music/themes.zip', Buffer.from([1]).toString('base64')]])
  let putStatus = 403
  let putCount = 0
  const response = (status, body) => ({
    status,
    headers: { get: name => name.toLowerCase() === 'etag' ? '"v1"' : null },
    text: async () => body ?? '',
    arrayBuffer: async () => Buffer.from(body ?? '', 'base64'),
  })
  const { readSharedFile, writeSharedFile } = loadModule('src/utils/webdav.ts', {
    '@/store/setting/state': { setting: { 'sync.webdav.url': 'https://dav.invalid', 'sync.webdav.username': 'user' } },
    '@/core/webdavMusic/logger': { webDAVLog: log, webDAVSyncLog: { info() {}, warn() {}, error() {} } },
    'rn-fetch-blob': {},
    webdav: { createClient: () => ({
      exists: async () => true,
      customRequest: async (path, { method, data }) => {
        if (method === 'GET') {
          return remote.has(path) ? response(200, remote.get(path)) : response(404)
        }
        putCount++
        if ([200, 201, 204].includes(putStatus)) remote.set(path, data)
        return response(putStatus)
      },
    }) },
  })

  const missing = await readSharedFile('/LX_Music/settings.json')
  assert.equal(missing.kind, 'missing')
  await assert.rejects(writeSharedFile('/LX_Music/settings.json', '{}', missing), /WebDAV HTTP 403/)
  assert.equal(remote.has('/LX_Music/settings.json'), false, 'a rejected PUT stores nothing')

  // A temporary failure is read back and retried once; if the retry also
  // fails the write still reports failure and the committed copy survives.
  putStatus = 503
  putCount = 0
  const present = await readSharedFile('/LX_Music/themes.zip')
  await assert.rejects(
    writeSharedFile('/LX_Music/themes.zip', Buffer.from([2]).toString('base64'), present),
    /WebDAV HTTP 503/)
  assert.equal(putCount, 2)
  assert.equal(remote.get('/LX_Music/themes.zip'), Buffer.from([1]).toString('base64'))

  putStatus = 201
  const retry = await readSharedFile('/LX_Music/themes.zip')
  const written = await writeSharedFile('/LX_Music/themes.zip', Buffer.from([2]).toString('base64'), retry)
  assert.equal(written.kind, 'written')
  assert.equal(remote.get('/LX_Music/themes.zip').toString('base64'), Buffer.from([2]).toString('base64'))
})
