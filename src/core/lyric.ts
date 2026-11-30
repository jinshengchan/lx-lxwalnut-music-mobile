import {
  play as lrcPlay,
  setLyric as lrcSetLyric,
  pause as lrcPause,
  setPlaybackRate as lrcSetPlaybackRate,
  toggleTranslation as lrcToggleTranslation,
  toggleRoma as lrcToggleRoma,
  init as lrcInit,
} from '@/plugins/lyric'
import {
  playDesktopLyric,
  setDesktopLyric,
  pauseDesktopLyric,
  setDesktopLyricPlaybackRate,
  toggleDesktopLyricTranslation,
  toggleDesktopLyricRoma,
} from '@/core/desktopLyric'
import { getPosition } from '@/plugins/player'
import playerState from '@/store/player/state'

let playbackRevision = 0

/**
 * init lyric
 */
export const init = async () => {
  return lrcInit()
}

/**
 * set lyric
 * @param lyric lyric str
 * @param translation lyric translation
 */
const handleSetLyric = async (
  lyric: string,
  translation = '',
  romalrc = '',
  wordLyric?: string
) => {
  lrcSetLyric(lyric, translation, romalrc, wordLyric)
  await setDesktopLyric(lyric, translation, romalrc, wordLyric)
}

/**
 * play lyric
 * @param time play time
 */
export const handlePlay = (time: number) => {
  lrcPlay(time)
  void playDesktopLyric(time)
}

export const seekLyric = (time: number) => {
  playbackRevision++
  handlePlay(time)
  if (!playerState.isPlay) {
    lrcPause()
    void pauseDesktopLyric()
  }
}

const readPlayingPosition = async (revision: number, playbackId: number) => {
  const isCurrent = () =>
    revision === playbackRevision && playerState.isPlay &&
    playerState.playMusicInfo.playbackId === playbackId
  if (!isCurrent()) return false
  const position = await getPosition().catch(() => NaN)
  if (!isCurrent() || !Number.isFinite(position)) return false
  handlePlay(position * 1000)
  return true
}

/**
 * pause lyric
 */
export const pause = () => {
  playbackRevision++
  lrcPause()
  void pauseDesktopLyric()
}

/**
 * stop lyric
 */
export const stop = () => {
  playbackRevision++
  void handleSetLyric('')
}

/**
 * set playback rate
 * @param playbackRate playback rate
 */
export const setPlaybackRate = async (playbackRate: number) => {
  const revision = ++playbackRevision
  const playbackId = playerState.playMusicInfo.playbackId
  lrcSetPlaybackRate(playbackRate)
  await setDesktopLyricPlaybackRate(playbackRate)
  if (revision === playbackRevision && playerState.isPlay) {
    setTimeout(() => {
      void readPlayingPosition(revision, playbackId)
    })
  }
}

/**
 * toggle show translation
 * @param isShowTranslation is show translation
 */
export const toggleTranslation = async (isShowTranslation: boolean) => {
  lrcToggleTranslation(isShowTranslation)
  await toggleDesktopLyricTranslation(isShowTranslation)
  if (playerState.isPlay) play()
}

/**
 * toggle show roma lyric
 * @param isShowLyricRoma is show roma lyric
 */
export const toggleRoma = async (isShowLyricRoma: boolean) => {
  lrcToggleRoma(isShowLyricRoma)
  await toggleDesktopLyricRoma(isShowLyricRoma)
  if (playerState.isPlay) play()
}

export const play = () => {
  const revision = ++playbackRevision
  const playbackId = playerState.playMusicInfo.playbackId
  void readPlayingPosition(revision, playbackId).then((applied) => {
    if (!applied) return
    setTimeout(() => {
      void readPlayingPosition(revision, playbackId)
    }, 500)
  })
}

export const setLyric = async () => {
  if (!playerState.musicInfo.id) return
  const revision = ++playbackRevision
  const playbackId = playerState.playMusicInfo.playbackId
  if (playerState.musicInfo.lrc) {
    const tlrc = playerState.musicInfo.tlrc ?? ''
    const rlrc = playerState.musicInfo.rlrc ?? ''
    const lxlrc = playerState.musicInfo.lxlrc ?? ''
    await handleSetLyric(playerState.musicInfo.lrc, tlrc, rlrc, lxlrc)
  }

  if (revision !== playbackRevision || playbackId !== playerState.playMusicInfo.playbackId) return
  if (playerState.isPlay) play()
  else if (playerState.progress.nowPlayTime > 0) seekLyric(playerState.progress.nowPlayTime * 1000)
}
