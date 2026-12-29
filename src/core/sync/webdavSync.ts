import * as webdav from '@/utils/webdav'
import type { ReviewKind, ReviewPicker } from './webdavReview'
import { overwriteListFull } from '@/core/list'
import { filterSensitiveSettingsForSync, getAllDataForSync, restoreBackupData } from './syncHelpers'
import { confirmDialog, toast } from '@/utils/tools'
import { updateSetting } from '@/core/common'
import settingState from '@/store/setting/state'
import defaultSetting from '@/config/defaultSetting'
import { webDAVLog } from '@/core/webdavMusic/logger'
import { debounce } from '@/utils/common'
import { overwriteUserApis } from '@/core/userApi'
import { getPlayStatsList, loadPlayStats, replacePlayStats } from '@/core/player/playStatsStore'
import {
  normalizeDownloadTasksForSync,
  normalizeRemoteSyncedDownloadTasks,
  saveDownloadTasks,
} from '@/utils/data/download'
import downloadState from '@/store/download/state'
import {
  WEBDAV_BACKUP_FILE_ALIASES,
  createWebDAVBackupFiles,
  getSelectedWebDAVBackupFileNames,
  mergeBackupPart,
  parseWebDAVJsonFile,
  parseWebDAVZipFile,
} from './webdavBackupFormat'
import { restoreCompatiblePlayStats } from './playHistoryCompat'
import { validateListBackup } from './listBackupCompat'

interface ListsSyncFile {
  version?: string
  lastModified: number
  data: LX.List.ListDataFull
  playStats?: LX.Player.PlayStatsItem[]
  playHistory?: LX.Player.PlayHistoryItem[]
  downloadTasks?: LX.Download.DownloadTask[]
}

interface ListsSyncExtraData {
  playStats: LX.Player.PlayStatsItem[]
  downloadTasks: LX.Download.DownloadTask[]
}

type WebDAVSyncDomain =
  | 'lists'
  | 'playStats'
  | 'downloadTasks'
  | 'settings'
  | 'themes'
  | 'images'
  | 'cookies'

let listsChanged = false
let isSyncing = false
let suppressAutoSync = false
let nextListsUploadExtraData: ListsSyncExtraData | null = null
const pendingDomains = new Set<WebDAVSyncDomain>()

let pendingVersion = 0

const isAutomaticSyncEnabled = () =>
  settingState.setting['sync.webdav.autoSync'] &&
  !!settingState.setting['sync.webdav.url'] &&
  Object.values(getWebDAVSelection()).some(Boolean)
const withAutoSyncSuppressed = async <T>(task: () => Promise<T>): Promise<T> => {
  const previous = suppressAutoSync
  suppressAutoSync = true
  try {
    return await task()
  } finally {
    suppressAutoSync = previous
  }
}

const debouncedSync = debounce(() => {
  if (settingState.setting['sync.webdav.autoSyncFrequency'] !== 'realtime') return
  if (!pendingDomains.size || isSyncing || !isAutomaticSyncEnabled()) return
  const requestVersion = pendingVersion
  void uploadSelectedBackup(new Set(pendingDomains)).then((success) => {
    if (!success) { if (requestVersion !== pendingVersion && pendingDomains.size) debouncedSync(); return }
    if (requestVersion === pendingVersion) {
      pendingDomains.clear()
      listsChanged = false
    } else if (pendingDomains.size) {
      debouncedSync()
    }
  })
}, 3000)

const markWebDAVSyncChanged = (domain: WebDAVSyncDomain) => {
  if (suppressAutoSync || !isAutomaticSyncEnabled()) return
  if (!getWebDAVSelection()[domain]) return
  if (domain === 'lists') listsChanged = true
  if (settingState.setting['sync.webdav.autoSyncFrequency'] !== 'realtime') return
  pendingDomains.add(domain)
  pendingVersion += 1
  if (isSyncing) return
  debouncedSync()
}

export const markListsChanged = () => markWebDAVSyncChanged('lists')

global.app_event.on('webdavSyncChanged', (domain) => markWebDAVSyncChanged(domain))
global.state_event.on('configUpdated', (keys) => {
  for (const key of keys) {
    const keyName = String(key)
    if (keyName.startsWith('sync.webdav.')) continue
    if (keyName.startsWith('theme.')) {
      markWebDAVSyncChanged('themes')
      continue
    }
    if (
      keyName === 'common.wy_cookie' ||
      keyName === 'common.tx_cookie' ||
      keyName === 'common.kg_cookie' ||
      keyName === 'common.xiaomi_cookie' ||
      keyName === 'common.xiaomi_service_token' ||
      keyName === 'common.wy_serpapi_key'
    ) {
      markWebDAVSyncChanged('cookies')
    } else {
      markWebDAVSyncChanged('settings')
    }
  }
})

function getRemoteListsFilePath(): string {
  const path = settingState.setting['sync.webdav.path'] || '/LX_Music/'
  const cleanPath = '/' + path.replace(/^\/|\/$/g, '')
  return `${cleanPath}/playlists.json`
}

function getRemoteSettingsFilePath(): string {
  const path = settingState.setting['sync.webdav.path'] || '/LX_Music/'
  const cleanPath = '/' + path.replace(/^\/|\/$/g, '')
  return `${cleanPath}/settings.json`
}

function getRemoteUserApisFilePath(): string {
  const path = settingState.setting['sync.webdav.path'] || '/LX_Music/'
  const cleanPath = '/' + path.replace(/^\/|\/$/g, '')
  return `${cleanPath}/user_apis.json`
}

function getRemoteBackupDirectory(): string {
  const path = settingState.setting['sync.webdav.path'] || '/LX_Music/'
  const directory = path.replace(/^\/+|\/+$/g, '')
  return directory ? `/${directory}` : ''
}

const getWebDAVSelection = (): LX.ConfigFile.BackupSelection => ({
  lists: settingState.setting['sync.webdav.syncLists'],
  playStats: settingState.setting['sync.webdav.syncPlayStats'],
  downloadTasks: settingState.setting['sync.webdav.syncDownloadTasks'],
  settings: settingState.setting['sync.webdav.syncSettings'],
  themes: settingState.setting['sync.webdav.syncThemes'],
  images: settingState.setting['sync.webdav.syncImages'],
  cookies: settingState.setting['sync.webdav.syncCookies'],
  webAccounts: false,
})

type BackupManifestPart = { batch: string; lastModified: number }
type BackupManifestParts = Partial<Record<string, BackupManifestPart>>
type BackupManifest = { version: 1; files: BackupManifestParts; previous?: BackupManifestParts }

const getVersionedName = (name: string, part: BackupManifestPart) =>
  `.lx-backup-${part.batch}-${name}`

const parseManifest = (content: string): BackupManifest => {
  let manifest: BackupManifest | null
  try {
    manifest = JSON.parse(content) as BackupManifest | null
  } catch {
    throw new Error('WebDAV 备份清单格式无效')
  }
  const validParts = (files: BackupManifestParts | undefined) =>
    files && typeof files === 'object' && !Array.isArray(files) &&
    Object.entries(files).every(([name, part]) =>
      /^[a-z][a-z_\-]*\.(json|zip)$/.test(name) && part &&
      typeof part.batch === 'string' && /^[0-9]+-[a-z0-9]+$/.test(part.batch) &&
      Number.isSafeInteger(part.lastModified) && part.lastModified > 0
    )
  if (manifest?.version !== 1 || !validParts(manifest.files) ||
      (manifest.previous !== undefined && !validParts(manifest.previous))) {
    throw new Error('WebDAV 备份清单格式无效')
  }
  return manifest
}

const uploadBackup = async (selection: LX.ConfigFile.BackupSelection) => {
  const directory = getRemoteBackupDirectory()
  const manifestPath = `${directory}/backup-manifest.json`
  const saved = await webdav.readBackupManifest(manifestPath)
  const previous = saved ? parseManifest(saved.content) : undefined
  const timestamp = Date.now()
  const part = { batch: `${timestamp}-${Math.random().toString(36).slice(2) || '0'}`, lastModified: timestamp }
  const files: BackupManifestParts = { ...previous?.files }
  const data = await getAllDataForSync(selection)
  const staged: string[] = []
  const removePart = (path: string) => webdav.removeBackupPart(path).catch(() => {
    webDAVLog.warn(`backup_part_cleanup_failed path=${path}`)
  })
  try {
    for await (const file of createWebDAVBackupFiles(data, selection, timestamp)) {
      const path = `${directory}/${getVersionedName(file.name, part)}`
      staged.push(path)
      if (file.binary) await webdav.uploadBinaryFile(path, file.content as Uint8Array)
      else await webdav.uploadFile(path, file.content as string)
      files[file.name] = part
    }
  } catch (error) {
    await Promise.all(staged.map(removePart))
    throw error
  }
  const manifest: BackupManifest = { version: 1, files, previous: previous?.files }
  await webdav.writeBackupManifest(manifestPath, JSON.stringify(manifest), saved)
  // Keep the current and prior parts. Only prune when an ETag guarded publication.
  if (saved?.etag) {
    await Promise.all(Object.entries(previous?.previous ?? {}).map(([name, oldPart]) => {
      if (!oldPart || oldPart.batch === files[name]?.batch || oldPart.batch === previous?.files[name]?.batch)
        return
      return removePart(`${directory}/${getVersionedName(name, oldPart)}`)
    }))
  }
  return timestamp
}

const uploadSelectedBackup = async (changed?: ReadonlySet<WebDAVSyncDomain>): Promise<boolean> => {
  if (isSyncing || !isAutomaticSyncEnabled()) return false
  const selection = getWebDAVSelection()
  if (changed) for (const key of Object.keys(selection) as Array<keyof typeof selection>)
    if (key === 'webAccounts' || !changed.has(key as WebDAVSyncDomain)) selection[key] = false
  if (!Object.values(selection).some(Boolean)) return false

  isSyncing = true
  try {
    const timestamp = await uploadBackup(selection)
    suppressAutoSync = true
    try {
      updateSetting({ 'sync.webdav.lastSyncTimeLists': timestamp })
    } finally {
      suppressAutoSync = false
    }
    return true
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    webDAVLog.error(`auto_backup_failed reason=${message}`)
    toast(`自动同步失败: ${message}`, 'long')
    return false
  } finally {
    isSyncing = false
  }
}

export const triggerScheduledWebDAVSync = async () => {
  const frequency = settingState.setting['sync.webdav.autoSyncFrequency']
  if (!settingState.setting['sync.webdav.autoSync'] || !settingState.setting['sync.webdav.url'])
    return false
  if (!isAutomaticSyncEnabled()) return false
  if (frequency === 'realtime') {
    // A cold launch is not a local edit. Never publish an empty/new device
    // over another device's backup merely because the home screen mounted.
    if (isSyncing) return false
    const key = reviewConnection()
    try {
      const saved = await webdav.readBackupManifest(getRemoteBackupDirectory() + '/backup-manifest.json')
      if (key !== reviewConnection() || !isAutomaticSyncEnabled()) return false
      if (saved) {
        const seen = Number(settingState.setting['sync.webdav.lastSyncTimeLists'] || 0)
        const files = parseManifest(saved.content).files
        const selected = getSelectedWebDAVBackupFileNames(getWebDAVSelection())
        if (selected.some(name => (files[name]?.lastModified ?? 0) > seen))
          toast('云端备份有更新，可在设置 → 同步中查看后恢复', 'long')
      }
      if (pendingDomains.size) debouncedSync()
      return true
    } catch { webDAVLog.warn('realtime_startup_check_failed'); return false }
  }

  const now = new Date()
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const thursday = new Date(now)
  thursday.setDate(now.getDate() + (4 - (now.getDay() || 7)))
  const weekYear = thursday.getFullYear()
  const weekOne = new Date(weekYear, 0, 4)
  const weekOneMonday = new Date(weekOne)
  weekOneMonday.setDate(4 - (weekOne.getDay() || 7) + 1)
  const weekNumber = Math.floor((thursday.getTime() - weekOneMonday.getTime()) / 604800000) + 1
  const week = `${weekYear}-W${String(weekNumber).padStart(2, '0')}`
  const shouldRun =
    frequency === 'startup' ||
    (frequency === 'daily' && settingState.setting['sync.webdav.lastAutoSyncDay'] !== day) ||
    (frequency === 'weekly' && settingState.setting['sync.webdav.lastAutoSyncWeek'] !== week)
  if (!shouldRun || isSyncing) return false
  const success = await uploadSelectedBackup()
  if (!success) return false
  suppressAutoSync = true
  try {
    updateSetting({
      ...(frequency === 'daily' ? { 'sync.webdav.lastAutoSyncDay': day } : {}),
      ...(frequency === 'weekly' ? { 'sync.webdav.lastAutoSyncWeek': week } : {}),
    })
  } finally {
    suppressAutoSync = false
  }
  return true
}

interface WebDAVBackupFile extends LX.ConfigFile.AllDataV3 {
  lastModified: number
}

async function uploadLists(path: string, listsData: LX.List.ListDataFull): Promise<number> {
  const timestamp = Date.now()
  const { playStats, downloadTasks } = nextListsUploadExtraData ?? (await getAllDataForSync())
  nextListsUploadExtraData = null
  const dataObject: Record<string, any> = {
    version: '2',
    lastModified: timestamp,
    data: listsData,
  }
  if (settingState.setting['sync.webdav.syncPlayStats']) {
    dataObject.playStats = playStats
  }
  if (settingState.setting['sync.webdav.syncDownloadTasks']) {
    dataObject.downloadTasks = downloadTasks
  }
  await webdav.uploadFile(path, JSON.stringify(dataObject))
  updateSetting({ 'sync.webdav.lastSyncTimeLists': timestamp })
  return timestamp
}

async function uploadSettings(path: string): Promise<number> {
  const timestamp = Date.now()
  const { settings, privateFiles, themesData } = await getAllDataForSync()
  const completeSettings = filterSensitiveSettingsForSync({ ...defaultSetting, ...settings })
  const payload: Record<string, any> = {
    version: '2',
    lastModified: timestamp,
    data: completeSettings,
  }
  if (settingState.setting['sync.webdav.syncThemes']) {
    payload.privateFiles = privateFiles
    payload.themesData = themesData
  }
  await webdav.uploadFile(path, JSON.stringify(payload))
  return timestamp
}

async function uploadUserApis(path: string): Promise<number> {
  const timestamp = Date.now()
  const { userApis } = await getAllDataForSync()
  await webdav.uploadFile(
    path,
    JSON.stringify({ version: '2', lastModified: timestamp, data: userApis })
  )
  return timestamp
}

const normalizeRemoteListsData = (value: unknown): ListsSyncFile => {
  const remoteData = value && typeof value === 'object' ? (value as Partial<ListsSyncFile>) : {}
  return {
    lastModified:
      typeof remoteData.lastModified === 'number' && Number.isFinite(remoteData.lastModified)
        ? remoteData.lastModified
        : 0,
    data: validateListBackup(remoteData.data),
    playStats: restoreCompatiblePlayStats(remoteData.playStats, remoteData.playHistory),
    playHistory: Array.isArray(remoteData.playHistory) ? remoteData.playHistory : undefined,
    downloadTasks: Array.isArray(remoteData.downloadTasks) ? remoteData.downloadTasks : undefined,
  }
}

const mergePlayStats = (
  localStats: LX.Player.PlayStatsItem[],
  remoteStats?: LX.Player.PlayStatsItem[]
) => {
  const statsMap = new Map<string, LX.Player.PlayStatsItem>()
  for (const item of remoteStats ?? []) statsMap.set(item.id, item)
  for (const item of localStats) statsMap.set(item.id, item)
  return [...statsMap.values()].sort((a, b) => b.playedAt - a.playedAt).slice(0, 30000)
}

const mergeDownloadTasks = (
  localTasks: LX.Download.DownloadTask[],
  remoteTasks?: LX.Download.DownloadTask[]
) => {
  const taskMap = new Map<string, LX.Download.DownloadTask>()
  for (const task of remoteTasks ?? []) taskMap.set(task.id, task)
  for (const task of localTasks) taskMap.set(task.id, task)
  return normalizeDownloadTasksForSync(
    [...taskMap.values()].sort((a, b) => b.createdAt - a.createdAt)
  )
}

const mergeDownloadTasksForLocal = (
  localTasks: LX.Download.DownloadTask[],
  remoteTasks?: LX.Download.DownloadTask[]
) => {
  const taskMap = new Map<string, LX.Download.DownloadTask>()
  for (const task of normalizeRemoteSyncedDownloadTasks(remoteTasks ?? []))
    taskMap.set(task.id, task)
  for (const task of localTasks) taskMap.set(task.id, task)
  return [...taskMap.values()].sort((a, b) => b.createdAt - a.createdAt)
}

const getRemoteDownloadTasksForLocal = (remoteTasks: LX.Download.DownloadTask[]) => {
  const localTaskMap = new Map(downloadState.tasks.map((task) => [task.id, task]))
  return normalizeRemoteSyncedDownloadTasks(remoteTasks)
    .map((task) => {
      const localTask = localTaskMap.get(task.id)
      if (!localTask) return task
      return {
        ...task,
        status: localTask.status,
        errorMsg: localTask.errorMsg,
        progress: localTask.progress,
        metadataStatus: localTask.metadataStatus,
        isRemoteSynced: localTask.isRemoteSynced,
      }
    })
    .sort((a, b) => b.createdAt - a.createdAt)
}

const getMergedExtraData = async (remoteData: ListsSyncFile): Promise<ListsSyncExtraData> => {
  await loadPlayStats()
  const localStats = settingState.setting['sync.webdav.syncPlayStats'] ? getPlayStatsList() : []
  return {
    playStats: settingState.setting['sync.webdav.syncPlayStats']
      ? mergePlayStats(localStats, remoteData.playStats)
      : [],
    downloadTasks: settingState.setting['sync.webdav.syncDownloadTasks']
      ? mergeDownloadTasks(downloadState.tasks, remoteData.downloadTasks)
      : [],
  }
}

const getLocalExtraDataForSync = async (): Promise<ListsSyncExtraData> => {
  await loadPlayStats()
  return {
    playStats: settingState.setting['sync.webdav.syncPlayStats'] ? getPlayStatsList() : [],
    downloadTasks: settingState.setting['sync.webdav.syncDownloadTasks']
      ? normalizeDownloadTasksForSync(downloadState.tasks)
      : [],
  }
}

const hasLocalExtraDataChanges = async (remoteData: ListsSyncFile) => {
  const localExtra = await getLocalExtraDataForSync()
  const remoteStats = settingState.setting['sync.webdav.syncPlayStats']
    ? (remoteData.playStats ?? [])
    : []
  const remoteDownloads = settingState.setting['sync.webdav.syncDownloadTasks']
    ? normalizeDownloadTasksForSync(remoteData.downloadTasks ?? [])
    : []
  return (
    JSON.stringify({ playStats: localExtra.playStats, downloadTasks: localExtra.downloadTasks }) !==
    JSON.stringify({ playStats: remoteStats, downloadTasks: remoteDownloads })
  )
}

async function applySyncedExtraData(remoteData: ListsSyncFile) {
  if (settingState.setting['sync.webdav.syncPlayStats'] && Array.isArray(remoteData.playStats)) {
    await replacePlayStats(remoteData.playStats)
  }
  if (
    settingState.setting['sync.webdav.syncDownloadTasks'] &&
    Array.isArray(remoteData.downloadTasks)
  ) {
    const tasks = getRemoteDownloadTasksForLocal(remoteData.downloadTasks)
    downloadState.tasks = tasks
    await saveDownloadTasks(tasks)
    global.app_event.download_list_changed()
  }
}

async function applyMergedExtraData(remoteData: ListsSyncFile) {
  if (settingState.setting['sync.webdav.syncPlayStats']) {
    await loadPlayStats()
    await replacePlayStats(mergePlayStats(getPlayStatsList(), remoteData.playStats))
  }

  if (settingState.setting['sync.webdav.syncDownloadTasks']) {
    const tasks = mergeDownloadTasksForLocal(downloadState.tasks, remoteData.downloadTasks)
    downloadState.tasks = tasks
    await saveDownloadTasks(tasks)
    global.app_event.download_list_changed()
  }
}

export async function manualUploadBackup() {
  if (isSyncing) {
    toast('正在同步中，请稍后...')
    return
  }
  if (!settingState.setting['sync.webdav.url']) {
    toast('请先配置 WebDAV 同步')
    return
  }
  const selection = getWebDAVSelection()
  if (!Object.values(selection).some(Boolean)) {
    toast('请至少选择一项同步内容')
    return
  }
  const confirm = await confirmDialog({
    title: '确认上传',
    message: '这将使用所选本地数据覆盖 WebDAV 云端备份，确定要继续吗？',
    confirmButtonText: '上传',
  })
  if (!confirm || isSyncing) return
  isSyncing = true
  toast('开始上传备份...')

  try {
    const timestamp = await uploadBackup(selection)
    updateSetting({ 'sync.webdav.lastSyncTimeLists': timestamp })
    toast('WebDAV 备份上传成功！')
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    webDAVLog.error(`manual_backup_upload_failed reason=${message}`)
    toast(`上传失败: ${message}`, 'long')
  } finally {
    isSyncing = false
    if (pendingDomains.size) debouncedSync()
  }
}

export async function manualDownloadBackup() {
  if (isSyncing) {
    toast('正在同步中，请稍后...')
    return
  }
  if (!settingState.setting['sync.webdav.url']) {
    toast('请先配置 WebDAV 同步')
    return
  }
  const selection = getWebDAVSelection()
  if (!Object.values(selection).some(Boolean)) {
    toast('请至少选择一项同步内容')
    return
  }
  const confirm = await confirmDialog({
    title: '确认下载',
    message: '这将使用 WebDAV 云端备份覆盖所选本地数据，确定要继续吗？',
    confirmButtonText: '下载',
  })
  if (!confirm || isSyncing) return
  isSyncing = true
  toast('开始下载备份...')

  try {
    const directory = getRemoteBackupDirectory()
    const saved = await webdav.readBackupManifest(`${directory}/backup-manifest.json`)
    const manifest = saved ? parseManifest(saved.content) : undefined
    const parts = []
    for (const name of getSelectedWebDAVBackupFileNames(selection)) {
      const committed = manifest?.files[name]
      if (committed) {
        const path = `${directory}/${getVersionedName(name, committed)}`
        const binary = name.endsWith('.zip')
        const content = binary ? await webdav.downloadBinaryFile(path) : await webdav.downloadFile(path)
        if (!content) throw new Error(`WebDAV 备份缺少 ${name}，已保留本地数据`)
        const part = binary ? parseWebDAVZipFile(name, content) : parseWebDAVJsonFile(name, content)
        if (part.lastModified !== committed.lastModified) {
          throw new Error(`WebDAV 备份中的 ${name} 与清单不符，已保留本地数据`)
        }
        parts.push(part)
        continue
      }
      const candidates = [name, WEBDAV_BACKUP_FILE_ALIASES[name]].filter(
        (candidate): candidate is string => !!candidate
      )
      let content: string | null = null
      let resolvedName = name
      for (const candidate of candidates) {
        const isZip = candidate.endsWith('.zip')
        content = isZip
          ? await webdav.downloadBinaryFile(`${directory}/${candidate}`)
          : await webdav.downloadFile(`${directory}/${candidate}`)
        if (content) {
          resolvedName = candidate
          break
        }
      }
      if (!content) continue
      parts.push(
        resolvedName.endsWith('.zip')
          ? parseWebDAVZipFile(resolvedName, content)
          : parseWebDAVJsonFile(resolvedName, content)
      )
    }

    let data: LX.ConfigFile.AllDataV3['data'] | null = null
    let lastModified = 0
    if (parts.length) {
      data = { selection }
      for (const part of parts) {
        data = mergeBackupPart(data, part)
        lastModified = Math.max(lastModified, part.lastModified)
      }
    } else {
      const legacyContent = await webdav.downloadFile(`${directory}/backup.json`)
      if (!legacyContent) {
        toast('云端未找到备份文件')
        return
      }
      const backup = JSON.parse(legacyContent) as WebDAVBackupFile
      if (backup.type !== 'allData_v3' || !backup.data) throw new Error('云端备份格式无效')
      data = backup.data
      lastModified = backup.lastModified
    }
    await withAutoSyncSuppressed(() => restoreBackupData(data, selection))
    updateSetting({ 'sync.webdav.lastSyncTimeLists': lastModified || Date.now() })
    resetClientAfterRestore(selection)
    toast('WebDAV 备份下载成功，部分设置需要重启后生效')
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    webDAVLog.error(`manual_backup_download_failed reason=${message}`)
    toast(`下载失败: ${message}`, 'long')
  } finally {
    isSyncing = false
    if (pendingDomains.size) debouncedSync()
  }
}

const resetClientAfterRestore = (selection: LX.ConfigFile.BackupSelection) => {
  if (selection.webAccounts) webdav.resetClient()
}

// Reviewed restore intentionally uses the current fork's versioned manifest,
// not a second incompatible remote store. Never sends user changes to WebDAV.
const reviewConnection = () => JSON.stringify(['sync.webdav.url', 'sync.webdav.username', 'sync.webdav.password', 'sync.webdav.path']
  .map(k => settingState.setting[k as keyof LX.AppSetting]))
const readReviewData = async (kind: ReviewKind) => {
  const name = kind === 'lists' ? 'playlists.json' : 'settings.json'
  const dir = getRemoteBackupDirectory()
  const saved = await webdav.readBackupManifest(dir + '/backup-manifest.json')
  const part = saved && parseManifest(saved.content).files[name]
  const names = part ? [getVersionedName(name, part)] : kind === 'lists' ? [name, 'lists.json'] : [name]
  for (const path of names) {
    const content = await webdav.downloadFile(dir + '/' + path)
    if (content === null && !part) continue
    if (!content) throw new Error('备份清单中的文件缺失，已保留本机数据')
    const view = parseWebDAVJsonFile(name, content)
    if (part && view.lastModified !== part.lastModified) throw new Error('备份文件与清单不一致')
    return view.data[kind]
  }
  throw new Error('没有找到可逐项恢复的备份，请检查 WebDAV 目录')
}
const listSelection: LX.ConfigFile.BackupSelection = {
  lists: true, settings: false, cookies: false, images: false, themes: false,
  webAccounts: false, playStats: false, downloadTasks: false,
}
export async function reviewWebDAVBackup(kind: ReviewKind, pick: ReviewPicker) {
  if (isSyncing || !settingState.setting['sync.webdav.url']) { toast('请先配置 WebDAV 或等待当前同步结束'); return }
  const { fingerprint, playlistReview, settingsReview } = require('./webdavReview') as typeof import('./webdavReview')
  const conn = reviewConnection()
  const selectKey = kind === 'lists' ? 'sync.webdav.syncLists' : 'sync.webdav.syncSettings'
  const current = () => conn === reviewConnection() && settingState.setting[selectKey]
  if (!current()) { toast('请先勾选此类同步内容'); return }
  isSyncing = true
  try {
    const remote = await readReviewData(kind)
    if (!current()) throw new Error('同步配置已变化，请重新查看')
    const local = kind === 'lists' ? (await getAllDataForSync(listSelection)).lists : settingState.setting
    const plan = kind === 'lists' ? playlistReview(local, remote) : settingsReview(settingState.setting, remote)
    if (!plan.rows.length) { toast('没有需要恢复的差异'); return }
    const rev = fingerprint(kind === 'lists' ? local : plan.rows)
    const selected = await pick(plan.rows)
    if (!selected?.size) return
    if (!current()) throw new Error('同步配置已变化，请重新查看')
    const again = await readReviewData(kind)
    if (!current() || fingerprint(remote) !== fingerprint(again)) throw new Error('云端备份已变化，请重新查看')
    if (kind === 'lists') {
      const now = (await getAllDataForSync(listSelection)).lists
      if (!current() || rev !== fingerprint(now)) throw new Error('本机歌单已变化，请重新查看')
      const lists = playlistReview(now, remote).apply(selected)
      await withAutoSyncSuppressed(() => restoreBackupData({ lists }, listSelection))
    } else {
      const next = settingsReview(settingState.setting, remote)
      if (!current() || rev !== fingerprint(next.rows)) throw new Error('本机设置已变化，请重新查看')
      await withAutoSyncSuppressed(async () => updateSetting(next.apply(selected)))
    }
    toast('已恢复所选项目，其他内容保持不变')
  } catch (err: unknown) {
    toast('未完成恢复：' + (err instanceof Error ? err.message : String(err)), 'long')
  } finally {
    isSyncing = false
    if (pendingDomains.size) debouncedSync()
  }
}
