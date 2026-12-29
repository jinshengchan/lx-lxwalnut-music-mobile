import { LIST_IDS } from '@/config/constant'
import { overwriteListMusics } from '@/core/list'
import { appendNextPlayBatch, resetRandomNextMusicInfo } from '@/core/player/player'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import { getListMusics } from '@/utils/listManage'
import { toast } from '@/utils/tools'

const playLaterAnchor = new Map<string, number>()

let queued: Promise<void> = Promise.resolve()
export const addPlayLater = (list: LX.Music.MusicInfo[], _listId: string | null = null) => {
  const playingListId = playerState.playInfo.playerListId
  // Serialize read/modify/write; two rapid taps must not replace the first addition.
  const work = queued.then(() => appendVisible(list, playingListId))
  queued = work.catch(() => {})
  return work
}
const appendVisible = async (list: LX.Music.MusicInfo[], playingListId: string | null) => {
  if (!list.length) return

  const targetListId =
    playingListId && playingListId !== LIST_IDS.DOWNLOAD ? playingListId : LIST_IDS.TEMP
  const insertByPlayIndex = targetListId === playingListId && playingListId === playerState.playInfo.playerListId

  let current: LX.Music.MusicInfo[] = []
  try {
    current = ((await getListMusics(targetListId)) ?? []) as LX.Music.MusicInfo[]
  } catch {
    // An unread queue is not known to be empty. Never overwrite it on read failure.
    toast(global.i18n.t('op_failed'))
    return
  }

  const existingIds = new Set(current.map((m) => m.id))
  const musics = list.filter(m => { if (!m.id || existingIds.has(m.id)) return false; existingIds.add(m.id); return true })
  if (!musics.length) {
    toast(global.i18n.t('added_to_play_later'))
    return
  }

  let insertAt: number
  if (insertByPlayIndex) {
    const playIndex = playerState.playInfo.playerPlayIndex
    const anchor = playLaterAnchor.get(targetListId) ?? 0
    insertAt = Math.max(playIndex + 1, anchor > current.length ? 0 : anchor)
  } else {
    insertAt = current.length
  }

  const next = [...current]
  next.splice(insertAt, 0, ...musics)
  playLaterAnchor.set(targetListId, insertAt + musics.length)

  try {
    await overwriteListMusics(targetListId, next)
    if (settingState.setting['player.togglePlayMethod'] === 'random') {
      resetRandomNextMusicInfo()
      appendNextPlayBatch(
        musics.map((musicInfo) => ({ musicInfo, listId: targetListId, isTempPlay: false }))
      )
    }
    toast(global.i18n.t('added_to_play_later'))
  } catch {
    playLaterAnchor.delete(targetListId)
    toast(global.i18n.t('op_failed'))
  }
}
