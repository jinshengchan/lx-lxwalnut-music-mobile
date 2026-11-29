import TrackPlayer, { State as TPState } from 'react-native-track-player'
import BackgroundTimer from 'react-native-background-timer'
import { NativeModules } from 'react-native'
import settingState from '@/store/setting/state'
import { CACHE_SAVE_DELAYS, createCacheSaveClock, isCacheSaveTrack } from './cacheSaveClock'

interface SaveTrack {
  id: string
  url: string
  musicInfo: LX.Music.MusicInfo
  quality: LX.Quality
  finished: boolean
  played: boolean
}

const recentTracks = new Map<string, SaveTrack>()
const clock = createCacheSaveClock()
let current: SaveTrack | undefined
let syncRevision = 0
let timer: number | null = null
let saving = false

export const canExportPlaybackCache =
  typeof NativeModules.TrackPlayerModule?.exportCachedAudio === 'function'
const getNow = () => performance.now()
const isEnabled = () => canExportPlaybackCache && settingState.setting['player.savePlaybackCache']

export const registerCacheSaveTrack = (
  track: LX.Player.Track,
  musicInfo: LX.Player.PlayMusic,
  quality: LX.Quality
) => {
  if (
    !canExportPlaybackCache ||
    'progress' in musicInfo ||
    typeof track.id !== 'string' ||
    typeof track.url !== 'string' ||
    !isCacheSaveTrack(track.url, track.type, track.isLiveStream)
  ) return
  if (recentTracks.size >= 4) {
    const oldest = recentTracks.keys().next().value
    if (oldest) recentTracks.delete(oldest)
  }
  recentTracks.set(track.id, {
    id: track.id,
    url: track.url,
    musicInfo,
    quality,
    finished: false,
    played: false,
  })
}

const trySave = async (now: number) => {
  const track = current
  const setting = settingState.setting['player.savePlaybackCacheDelay']
  const delay = CACHE_SAVE_DELAYS.includes(setting) ? Number(setting) : 10
  if (
    !isEnabled() ||
    !track?.played ||
    track.finished ||
    saving ||
    clock.elapsed(now) < delay * 1000
  ) return
  saving = true
  try {
    const { savePlaybackCache } = await import('@/core/download')
    if (isEnabled()) {
      track.finished = await savePlaybackCache(track.musicInfo, track.quality, track.url)
    }
  } catch (error) {
    console.warn('[CACHE_SAVE] export failed', error)
    // A storage or decoder error must not interrupt playback or repeatedly copy this track.
    track.finished = true
  } finally {
    saving = false
    if (current === track && track.finished) clearTimer()
  }
}

const clearTimer = () => {
  if (timer === null) return
  BackgroundTimer.clearInterval(timer)
  timer = null
}

export const updateCacheSavePlayback = async (
  change: 'track' | 'state' | 'setting',
  playing?: boolean
) => {
  const revision = ++syncRevision
  const now = getNow()
  if (!isEnabled()) {
    clock.setTrack(null)
    if (current) current.played = false
    current = undefined
    clearTimer()
    return
  }

  if (change !== 'state' || playing === false) {
    clock.setPlaying(false, now)
    void trySave(now)
    clearTimer()
    if (change === 'track') {
      clock.setTrack(null)
      current = undefined
    }
    if (change === 'state') return
  }

  try {
    const index = await TrackPlayer.getCurrentTrack()
    if (index == null || revision !== syncRevision) return
    const track = await TrackPlayer.getTrack(index)
    const playingNow = (await TrackPlayer.getState()) === TPState.Playing
    if (revision !== syncRevision || !isEnabled()) return
    const started = getNow()
    current = typeof track?.id === 'string' ? recentTracks.get(track.id) : undefined
    clock.setTrack(current?.id ?? null)
    if (!current || !playingNow || current.finished) {
      clearTimer()
      return
    }
    current.played = true
    clock.setPlaying(true, started)
    if (timer === null) {
      timer = BackgroundTimer.setInterval(() => {
        void trySave(getNow())
      }, 2000)
    }
    void trySave(started)
  } catch {
    // The native queue can be reset while an event is being handled.
  }
}
