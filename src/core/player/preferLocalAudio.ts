import { LIST_IDS } from '@/config/constant'
import downloadState from '@/store/download/state'
import listState from '@/store/list/state'
import settingState from '@/store/setting/state'
import { stat } from '@/utils/fs'
import { isOnlineSearchList, matchLocalSongs } from './localMatch'

const getReadableFile = async (path?: string) => {
  if (!path || !/^(?:\/|file:\/\/\/|content:\/\/)/.test(path)) return null
  try {
    const file = await stat(path)
    if (file.isFile && file.canRead && file.size > 0) {
      return path.startsWith('file://') ? decodeURIComponent(path.slice('file://'.length)) : path
    }
  } catch {
    return null
  }
}

export const shouldPreferLocalAudio = (musicInfo: LX.Player.PlayMusic, listId: string | null) =>
  settingState.setting['player.preferLocalAudio'] &&
  isOnlineSearchList(listId === LIST_IDS.TEMP ? listState.tempListMeta.id : listId) &&
  !('progress' in musicInfo) &&
  musicInfo.source !== 'local'

export const findPreferredLocalAudio = async (
  musicInfo: LX.Player.PlayMusic,
  listId: string | null
): Promise<string | null> => {
  if ('progress' in musicInfo || !shouldPreferLocalAudio(musicInfo, listId)) return null

  for (const task of downloadState.tasks) {
    if (
      task.status !== 'completed' ||
      (task.target && task.target !== 'local') ||
      task.musicInfo.id !== musicInfo.id
    ) continue
    const path = await getReadableFile(task.localFilePath || task.filePath)
    if (path) return path
    if (task.localFilePath && task.localFilePath !== task.filePath) {
      const fallbackPath = await getReadableFile(task.filePath)
      if (fallbackPath) return fallbackPath
    }
  }

  const library = await import('@/screens/Home/Views/LocalMusic/store')
    .then(({ loadLibraryFromCache }) => loadLibraryFromCache())
    .catch(() => null)
  for (const song of matchLocalSongs(musicInfo, library?.songs ?? [])) {
    const path = await getReadableFile(song.path)
    if (path) return path
  }
  return null
}
