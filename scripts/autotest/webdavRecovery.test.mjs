import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import ts from 'typescript'

const require = createRequire(import.meta.url)

function loadModule(path, modules) {
  const source = readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true },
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

test('WebDAV restores the previous committed backup after an interrupted upload', async () => {
  const remote = new Map()
  const output = []
  const notices = []
  let writeCount = 0
  let failWrite = Infinity
  let local = { lists: { snapshot: 'previous' }, playStats: [{ id: 'previous' }] }
  const settingState = { setting: {
    'sync.webdav.url': 'https://dav.invalid',
    'sync.webdav.syncLists': true,
    'sync.webdav.syncPlayStats': true,
  } }
  const format = loadModule('src/core/sync/webdavBackupFormat.ts', {})
  const upload = async (path, data) => {
    if (++writeCount === failWrite) throw new Error('interrupted')
    remote.set(path, data)
  }
  const { manualUploadBackup, manualDownloadBackup } = loadModule('src/core/sync/webdavSync.ts', {
    '@/utils/webdav': {
      uploadFile: upload, uploadBinaryFile: upload,
      downloadFile: async path => remote.get(path) ?? null,
      downloadBinaryFile: async path => remote.get(path) ?? null,
      readBackupManifest: async path => remote.has(path) ? { content: remote.get(path), etag: '"current"' } : null,
      writeBackupManifest: upload,
      removeBackupPart: async path => { remote.delete(path) },
    },
    './syncHelpers': {
      getAllDataForSync: async () => local,
      restoreBackupData: async data => { output.push(data) },
    },
    '@/utils/tools': { confirmDialog: async () => true, toast: msg => { notices.push(msg) } },
    '@/core/common': { updateSetting() {} },
    '@/store/setting/state': settingState,
    '@/core/webdavMusic/logger': { webDAVLog: log },
    '@/utils/common': { debounce: fn => fn },
    './webdavBackupFormat': format,
  })

  await manualUploadBackup()
  local = { lists: { snapshot: 'new' }, playStats: [{ id: 'new' }] }
  failWrite = writeCount + 2
  await manualUploadBackup()
  assert.match(notices.at(-1), /interrupted/)
  await manualDownloadBackup()
  assert.deepEqual(output.at(-1).lists, { snapshot: 'previous' })
  assert.deepEqual(output.at(-1).playStats, [{ id: 'previous' }])

  failWrite = Infinity
  settingState.setting['sync.webdav.syncPlayStats'] = false
  await manualUploadBackup()
  settingState.setting['sync.webdav.syncPlayStats'] = true
  await manualDownloadBackup()
  assert.deepEqual(output.at(-1).lists, { snapshot: 'new' })
  assert.deepEqual(output.at(-1).playStats, [{ id: 'previous' }])

  const manifestPath = '/LX_Music/backup-manifest.json'
  const manifest = JSON.parse(remote.get(manifestPath))
  const part = manifest.files['play-stats.json']
  const partPath = `/LX_Music/.lx-backup-${part.batch}-play-stats.json`
  remote.set(partPath, JSON.stringify({ lastModified: 1, data: { playStats: [] } }))
  const restores = output.length
  await manualDownloadBackup()
  assert.equal(output.length, restores)
  assert.match(notices.at(-1), /与清单不符/)

  remote.set(manifestPath, 'bad json')
  await manualDownloadBackup()
  assert.equal(output.length, restores)
  assert.match(notices.at(-1), /备份清单格式无效/)
  const writes = writeCount
  await manualUploadBackup()
  assert.equal(writeCount, writes)
  assert.match(notices.at(-1), /备份清单格式无效/)

  remote.delete(manifestPath)
  remote.set('/LX_Music/lists.json', JSON.stringify({ lastModified: 1, data: { snapshot: 'legacy' } }))
  await manualDownloadBackup()
  assert.deepEqual(output.at(-1).lists, { snapshot: 'legacy' })

  remote.delete('/LX_Music/lists.json')
  remote.set('/LX_Music/backup.json', JSON.stringify({
    type: 'allData_v3', lastModified: 2, data: { lists: { snapshot: 'all-data' } },
  }))
  await manualDownloadBackup()
  assert.deepEqual(output.at(-1).lists, { snapshot: 'all-data' })
})

test('WebDAV backup part upload treats an unsuccessful PUT as a failure', async () => {
  const { uploadFile, uploadBinaryFile } = loadModule('src/utils/webdav.ts', {
    '@/store/setting/state': { setting: { 'sync.webdav.url': 'https://dav.invalid', 'sync.webdav.username': 'user' } },
    '@/core/webdavMusic/logger': { webDAVLog: log },
    'rn-fetch-blob': {},
    webdav: { createClient: () => ({ exists: async () => true, putFileContents: async () => false }) },
  })
  await assert.rejects(uploadFile('/LX_Music/playlists.json', '{}'), /未保存文件/)
  await assert.rejects(uploadBinaryFile('/LX_Music/themes.zip', new Uint8Array([1])), /未保存文件/)
})
