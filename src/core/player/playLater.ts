import { LIST_IDS } from '@/config/constant'
import { appendNextPlayBatch, resetRandomNextMusicInfo } from '@/core/player/player'
import { addTempPlayList } from '@/core/player/tempPlayList'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import { toast } from '@/utils/tools'

const playLaterAnchor = new Map<string, number>()

/**
 * Single entry for "play later" across every surface: the songs are appended to the tail of
 * the pending block of the active queue, so repeated requests keep their order. Random mode
 * ignores queue positions, so the same songs are also queued for the next-play batch.
 * With no active queue (or the download list playing) there is no pending block to insert
 * into, so fall back to the temp play queue instead of appending to the TEMP playlist.
 */
export const addPlayLater = async (list: LX.Music.MusicInfo[], listId: string | null = null) => {
  if (!list.length) return

  const queueFallback = () => {
    addTempPlayList(list.map((musicInfo) => ({ listId, musicInfo })))
    toast(global.i18n.t('added_to_play_later'))
  }

  const playingListId = playerState.playInfo.playerListId
  if (!playingListId || playingListId === LIST_IDS.DOWNLOAD) {
    queueFallback()
    return
  }
  const targetListId = playingListId

  let musics: LX.Music.MusicInfo[] = []
  try {
    await global.list_event.editListMusics(targetListId, current => {
      const existingIds = new Set(current.map((m) => m.id))
      musics = list.filter((m) => !existingIds.has(m.id))
      if (!musics.length) return

      const playIndex = playerState.playInfo.playerPlayIndex
      const anchor = playLaterAnchor.get(targetListId) ?? 0
      const insertAt = Math.max(playIndex + 1, anchor > current.length ? 0 : anchor)
      const next = [...current]
      next.splice(insertAt, 0, ...musics)
      playLaterAnchor.set(targetListId, insertAt + musics.length)
      return next
    })
    if (!musics.length) {
      toast(global.i18n.t('added_to_play_later'))
      return
    }
    if (settingState.setting['player.togglePlayMethod'] === 'random') {
      resetRandomNextMusicInfo()
      appendNextPlayBatch(
        musics.map((musicInfo) => ({ musicInfo, listId: targetListId, isTempPlay: false }))
      )
    }
    toast(global.i18n.t('added_to_play_later'))
  } catch {
    playLaterAnchor.delete(targetListId)
    queueFallback()
  }
}
