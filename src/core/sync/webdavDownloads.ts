import { webDAVSyncLog } from '@/core/webdavMusic/logger'
import settingState from '@/store/setting/state'
import downloadState from '@/store/download/state'
import {
  normalizeDownloadTasksForSync,
  normalizeRemoteSyncedDownloadTasks,
  saveDownloadTasks,
} from '@/utils/data/download'
import { parseWebDAVJsonFile } from './webdavBackupFormat'
import {
  contentTarget, digest, getRecord, objectRecord, readTarget, saveRecord, writeTarget,
  WebDAVSyncFailure, type SharedTarget, type WebDAVMode,
} from './webdavSharedState'

type Task = LX.Download.DownloadTask
type Options = {
  target: SharedTarget
  mode: WebDAVMode
  isCurrent: () => boolean
  onProgress?: (done: number, total: number) => void
}

const changed = () => new WebDAVSyncFailure('同步内容已变化，请重新查看')
const ordered = (tasks: Task[]) => [...tasks].sort((a, b) => b.createdAt - a.createdAt)

// Fork merge semantics: union by task id, the local copy wins, deletions do
// not propagate. Like play stats this needs no conflict UI.
const mergeForCloud = (local: Task[], remote: Task[]): Task[] => {
  const taskMap = new Map<string, Task>()
  for (const task of remote) taskMap.set(task.id, task)
  for (const task of local) taskMap.set(task.id, task)
  return ordered(normalizeDownloadTasksForSync([...taskMap.values()]))
}

const mergeForLocal = (local: Task[], remote: Task[]): Task[] => {
  const taskMap = new Map<string, Task>()
  for (const task of normalizeRemoteSyncedDownloadTasks(remote)) taskMap.set(task.id, task)
  for (const task of local) taskMap.set(task.id, task)
  return ordered([...taskMap.values()])
}

// Download direction replaces the local list with the cloud copy, but a task
// that also exists locally keeps its local status/progress (fork semantics).
const remoteForLocal = (remote: Task[]): Task[] => {
  const localTaskMap = new Map(downloadState.tasks.map(task => [task.id, task]))
  return ordered(normalizeRemoteSyncedDownloadTasks(remote).map(task => {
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
  }))
}

const parseTasks = (body: string): Task[] => {
  const { data } = parseWebDAVJsonFile('download-tasks.json', body)
  const tasks = data.downloadTasks
  if (!Array.isArray(tasks) ||
      !tasks.every(task => objectRecord(task) && typeof task.id === 'string'))
    throw new WebDAVSyncFailure('下载记录备份格式无效，已保留原数据')
  return tasks
}

// Fork builds piggybacked download tasks in the playlists.json envelope and
// also wrote download-tasks.json in manual backups. Read the envelope as a
// legacy source so an old cloud backup migrates on the first sync.
const fromLegacy = async (): Promise<Task[] | undefined> => {
  const file = await readTarget(contentTarget(settingState.setting, 'playlists.json'))
  if (file.kind !== 'present') return undefined
  const { data } = parseWebDAVJsonFile('playlists.json', file.body)
  return Array.isArray(data.downloadTasks) ? data.downloadTasks : undefined
}

export const syncDownloadTasks = async ({ target, mode, isCurrent, onProgress }: Options) => {
  const current = () => { if (!isCurrent()) throw changed() }
  const record = await getRecord(target)
  const file = await readTarget(target, mode === 'resolve' || mode === 'inspect')
  current()
  const legacy = file.kind === 'missing' ? await fromLegacy() : undefined
  current()
  const remote = file.kind === 'present' ? parseTasks(file.body) : legacy
  if (mode === 'download' && remote === undefined) throw new WebDAVSyncFailure('未找到对应备份')
  if (mode === 'inspect') return []

  const local = ordered(normalizeDownloadTasksForSync(downloadState.tasks))
  const planned = mode === 'upload' ? local
    : mode === 'download' ? ordered(normalizeDownloadTasksForSync(remote ?? []))
      : mergeForCloud(local, remote ?? [])
  const nextLocal = mode === 'download' ? remoteForLocal(remote ?? [])
    : mergeForLocal(downloadState.tasks, remote ?? [])

  const shouldWrite = mode !== 'download' &&
    (mode === 'upload' || legacy !== undefined ||
      (file.kind === 'missing' ? planned.length > 0 : digest(planned) !== digest(ordered(normalizeDownloadTasksForSync(remote ?? [])))))
  webDAVSyncLog.info(`event=sync_plan status=planned domain=downloadTasks mode=${mode} upload=${shouldWrite} local=${local.length} remote=${remote?.length ?? 0} planned=${planned.length} legacy=${legacy !== undefined}`)
  onProgress?.(0, 1)
  if (shouldWrite) {
    current()
    const body = JSON.stringify({ version: '3', lastModified: Date.now(), data: { downloadTasks: planned } })
    const result = await writeTarget(target, body, file, isCurrent, mode === 'upload')
    if (result !== 'written') {
      if (result === 'precondition_failed') await readTarget(target, true)
      throw new WebDAVSyncFailure(result === 'missing_validator'
        ? '云端没有可用的写入版本，未覆盖' : '云端已变化，请重新同步')
    }
  }
  current()
  if (digest(nextLocal) !== digest(downloadState.tasks)) {
    downloadState.tasks = nextLocal
    await saveDownloadTasks(nextLocal)
    global.app_event.download_list_changed()
  }
  current()
  const nextRecord = {
    local: digest(ordered(normalizeDownloadTasksForSync(downloadState.tasks))),
    ...(file.kind === 'present' || shouldWrite ? { remote: digest(planned) } : {}),
  }
  if (digest(record) !== digest(nextRecord)) await saveRecord(target, nextRecord)
  onProgress?.(1, 1)
  return []
}
