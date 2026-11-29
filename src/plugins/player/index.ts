import TrackPlayer from 'react-native-track-player'
import {
  updateOptions,
  setVolume,
  setVolumeRaw,
  setPlaybackRate,
  migratePlayerCache,
  onStateChange,
} from './utils'
import { applySavedEq } from '@/utils/equalizer'
import { applySavedAudioFx } from '@/utils/audioFx'
import settingState from '@/store/setting/state'
import {
  hasCacheSaveCandidates,
  restoreCacheSaveCandidates,
  setCacheSaveAvailable,
} from './cacheAutoSave'

let initialization: Promise<void> | undefined

const getConfiguredCacheSize = () => parseInt(settingState.setting['player.cacheSize'] || '0', 10) || 0

const initial = () => {
  if (initialization) return initialization
  if (global.lx.playerStatus.isInitialized) return Promise.resolve()
  global.lx.playerStatus.isIniting = true
  const setting = settingState.setting
  const cacheSize = getConfiguredCacheSize()
  initialization = (async () => {
    await migratePlayerCache()
    await TrackPlayer.setupPlayer({
      maxCacheSize: cacheSize * 1024,
      maxBuffer: 60,
      waitForBuffer: true,
      handleAudioFocus: setting['player.isHandleAudioFocus'],
      audioOffload: false,
      autoUpdateMetadata: false,
    })
    global.lx.playerStatus.isInitialized = true
    setCacheSaveAvailable(cacheSize > 0)
    console.log(`[PLAYER][cache] config cache_size=${cacheSize}MB cache_enabled=${cacheSize > 0} max_buffer=60s`)
    await updateOptions()
    await setVolume(setting['player.volume'])
    await setPlaybackRate(setting['player.playbackRate'])
    onStateChange((state) => {
      if (state === 'Playing' || state === 'Paused') {
        safeApply(() => applySavedEq())
        safeApply(() => applySavedAudioFx())
      }
    })
  })().finally(() => {
    global.lx.playerStatus.isIniting = false
    initialization = undefined
  })
  return initialization
}

export const restorePlaybackCacheSaves = async () => {
  try {
    if (getConfiguredCacheSize() <= 0 || !(await hasCacheSaveCandidates())) return
    await initial()
    await restoreCacheSaveCandidates()
  } catch (error) {
    console.warn('[CACHE_SAVE] recovery failed', error)
  }
}

const safeApply = (fn: (() => void) | undefined) => {
  if (typeof fn !== 'function') {
    console.warn('[AUDIOFX][apply] skipped reason=module_not_ready')
    return
  }
  try {
    void fn()
  } catch (e) {
    console.error(
      '[AUDIOFX][apply] failed ignored=true player_init_unaffected:',
      e instanceof Error ? e.message : e
    )
  }
}

const isInitialized = () => global.lx.playerStatus.isInitialized

export { initial, isInitialized, setVolume, setVolumeRaw, setPlaybackRate }

export {
  setResource,
  setPause,
  setPlay,
  setCurrentTime,
  getDuration,
  setStop,
  resetPlay,
  getPosition,
  updateMetaData,
  onStateChange,
  isEmpty,
  useBufferProgress,
  initTrackInfo,
  updateOptions,
} from './utils'
