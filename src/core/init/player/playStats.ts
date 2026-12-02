import { AppState } from 'react-native'
import BackgroundTimer from 'react-native-background-timer'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import { isOneDriveMusicInfo } from '@/core/oneDrive/utils'
import {
  addPlayStatsItem,
  flushPlayStats,
  loadPlayStats,
  markPlayStatsDirty,
} from '@/core/player/playStatsStore'

const CHECKPOINT_MS = 60000

const MODE_ENABLE_KEY: Record<LX.Player.PlayMode, keyof LX.AppSetting> = {
  online: 'playStats.enableOnline',
  local: 'playStats.enableLocal',
  web: 'playStats.enableWeb',
  xiaoai: 'playStats.enableXiaoai',
}

const resolveMode = (musicInfo: { source: string }): LX.Player.PlayMode => {
  return musicInfo.source === 'local' ? 'local' : 'online'
}

const modeEnabled = (mode: LX.Player.PlayMode): boolean => {
  return !!settingState.setting[MODE_ENABLE_KEY[mode]]
}

const getThresholdMs = (): number => {
  const sec = Number(settingState.setting['playStats.minListenSeconds'])
  return (isNaN(sec) ? 5 : Math.max(sec, 1)) * 1000
}

let currentMusicInfo: LX.Music.MusicInfo | null = null
let recordedItem: LX.Player.PlayStatsItem | null = null
let isRecorded = false
let accumulatedMs = 0
let listeningSince: number | null = null
let checkpoint: number | null = null
let isPlaying = false
let thresholdMs = getThresholdMs()
let currentMode: LX.Player.PlayMode = 'online'

const statsFingerprint = (musicInfo: LX.Music.MusicInfo) => {
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')
  const album = 'meta' in musicInfo && musicInfo.meta ? (musicInfo.meta.albumName ?? '') : ''
  return `${norm(musicInfo.name)}|${norm(musicInfo.singer)}|${norm(album)}`
}

const finalizeSession = () => {
  handlePause()
  recordedItem = null
  currentMusicInfo = null
  currentMode = 'online'
  isRecorded = false
  accumulatedMs = 0
}

const handleMusicToggled = () => {
  finalizeSession()
  const { isCastActive } =
    require('@/core/xiaomusic/xiaoaiCast') as typeof import('@/core/xiaomusic/xiaoaiCast')
  if (isCastActive()) return
  const musicInfoRaw = playerState.playMusicInfo.musicInfo
  if (!musicInfoRaw) return
  const musicInfo = 'progress' in musicInfoRaw ? musicInfoRaw.metadata.musicInfo : musicInfoRaw
  console.log(
    '[PlayStats][actualStart]',
    JSON.stringify({
      name: musicInfo?.name,
      singer: musicInfo?.singer,
      source: musicInfo?.source,
      id: musicInfo?.id,
      playMode: settingState.setting['player.togglePlayMethod'],
      listId: playerState.playInfo.playerListId,
    })
  )
  if (isOneDriveMusicInfo(musicInfo)) return
  currentMusicInfo = musicInfo
  currentMode = resolveMode(musicInfo)
  thresholdMs = getThresholdMs()
}

const recordListening = () => {
  if (listeningSince == null || !currentMusicInfo) return
  const now = Date.now()
  accumulatedMs += Math.max(0, now - listeningSince)
  listeningSince = now

  if (!isRecorded && accumulatedMs >= thresholdMs) {
    isRecorded = true
    const playedAt = Date.now()
    const item: LX.Player.PlayStatsItem = {
      id: `${currentMusicInfo.id}_${playedAt}_${Math.random().toString(36).slice(2, 8)}`,
      musicId: currentMusicInfo.id,
      source: currentMusicInfo.source,
      mode: currentMode,
      playedAt,
      playTime: Math.floor(accumulatedMs / 1000),
      maxTime: Math.floor(playerState.progress.maxPlayTime || 0),
      quality: playerState.playQuality ?? null,
      name: currentMusicInfo.name,
      singer: currentMusicInfo.singer,
      album:
        'meta' in currentMusicInfo && currentMusicInfo.meta
          ? (currentMusicInfo.meta.albumName ?? '')
          : '',
      fingerprint: statsFingerprint(currentMusicInfo),
      musicInfo: currentMusicInfo,
    }
    recordedItem = addPlayStatsItem(item)
  } else if (recordedItem && recordedItem.playTime !== Math.floor(accumulatedMs / 1000)) {
    recordedItem.playTime = Math.floor(accumulatedMs / 1000)
    markPlayStatsDirty()
  }
}

const scheduleCheckpoint = () => {
  if (checkpoint != null) BackgroundTimer.clearTimeout(checkpoint)
  if (listeningSince == null) {
    checkpoint = null
    return
  }
  const delay = isRecorded ? CHECKPOINT_MS : Math.min(CHECKPOINT_MS, Math.max(1, thresholdMs - accumulatedMs))
  checkpoint = BackgroundTimer.setTimeout(() => {
    checkpoint = null
    recordListening()
    scheduleCheckpoint()
  }, delay)
}

const handlePlay = () => {
  isPlaying = true
  if (listeningSince != null || !currentMusicInfo || !modeEnabled(currentMode)) return
  listeningSince = Date.now()
  scheduleCheckpoint()
}

const stopListening = () => {
  recordListening()
  listeningSince = null
  scheduleCheckpoint()
  void flushPlayStats()
}

function handlePause() {
  isPlaying = false
  stopListening()
}

export default async () => {
  await loadPlayStats()

  global.app_event.on('musicToggled', handleMusicToggled)
  global.app_event.on('play', handlePlay)
  global.app_event.on('pause', handlePause)
  global.app_event.on('stop', handlePause)
  global.app_event.on('error', handlePause)
  global.app_event.on('playerLoadstart', handlePause)
  global.app_event.on('playerEnded', handlePause)
  global.state_event.on('configUpdated', (keys: Array<keyof LX.AppSetting>) => {
    if (!keys.includes(MODE_ENABLE_KEY[currentMode])) return
    if (!modeEnabled(currentMode)) stopListening()
    else if (isPlaying) handlePlay()
  })

  AppState.addEventListener('change', (next) => {
    if (next === 'background') {
      recordListening()
      void flushPlayStats()
    }
  })
}

export const recordExternalPlay = async (
  musicInfo: LX.Music.MusicInfo,
  mode: LX.Player.PlayMode,
  estimatedSeconds?: number
) => {
  await loadPlayStats()
  if (!mode || !modeEnabled(mode)) return
  const playedAt = Date.now()
  const playSeconds = Math.max(1, Math.floor(estimatedSeconds ?? 0))
  const item: LX.Player.PlayStatsItem = {
    id: `${musicInfo.id}_${playedAt}_${Math.random().toString(36).slice(2, 8)}`,
    musicId: musicInfo.id,
    source: musicInfo.source,
    mode,
    playedAt,
    playTime: playSeconds,
    maxTime: playSeconds,
    quality: playerState.playQuality ?? null,
    name: musicInfo.name,
    singer: musicInfo.singer,
    album: 'meta' in musicInfo && musicInfo.meta ? (musicInfo.meta.albumName ?? '') : '',
    fingerprint: statsFingerprint(musicInfo),
    musicInfo,
  }
  addPlayStatsItem(item)
}
