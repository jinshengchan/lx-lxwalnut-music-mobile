import TrackPlayer, { State as TPState } from 'react-native-track-player'
import BackgroundTimer from 'react-native-background-timer'
import { NativeModules } from 'react-native'
import { getData, saveData } from '@/plugins/storage'
import settingState from '@/store/setting/state'
import { CACHE_SAVE_DELAYS, createCacheSaveClock, isCacheSaveTrack } from './cacheSaveClock'
import { createCacheSaveQueue } from './cacheSaveQueue'

interface CacheSaveCandidate {
  key: string
  url: string
  musicInfo: LX.Music.MusicInfo
  quality: LX.Quality
}

interface SaveTrack {
  id: string
  candidate: CacheSaveCandidate
  finished: boolean
  played: boolean
}

const STORAGE_KEY = '@player_cache_save_candidates_v1'
const recentTracks = new Map<string, SaveTrack>()
const clock = createCacheSaveClock()
let current: SaveTrack | undefined
let syncRevision = 0
let timer: number | null = null
let cacheAvailable = false
let downloadsReady = false

export const canExportPlaybackCache =
  typeof NativeModules.TrackPlayerModule?.exportCachedAudio === 'function'
const getNow = () => performance.now()
const isEnabled = () => canExportPlaybackCache && settingState.setting['player.savePlaybackCache']
const canRun = () => isEnabled() && cacheAvailable && downloadsReady

const clearTimer = () => {
  if (timer === null) return
  BackgroundTimer.clearTimeout(timer)
  timer = null
}

const finishTrack = ({ key }: CacheSaveCandidate) => {
  for (const track of recentTracks.values()) {
    if (track.candidate.key === key) track.finished = true
  }
  if (current?.candidate.key === key) {
    current.finished = true
    clearTimer()
  }
}

const queue = createCacheSaveQueue<CacheSaveCandidate>({
  async read() {
    const saved = await getData<CacheSaveCandidate[]>(STORAGE_KEY)
    return Array.isArray(saved)
      ? saved.filter((item) => (
          typeof item?.key === 'string' &&
          !!item.musicInfo?.id &&
          typeof item.url === 'string' &&
          isCacheSaveTrack(item.url)
        ))
      : []
  },
  write: (items) => saveData(STORAGE_KEY, items),
  enabled: canRun,
  async attempt(candidate, final) {
    const { savePlaybackCache } = await import('@/core/download')
    if (!canRun()) return false
    if (await savePlaybackCache(candidate.musicInfo, candidate.quality, candidate.url)) return true
    // A partial object can still become complete. A final lookup can discard an evicted one.
    return final && canRun() && !(await TrackPlayer.isCached(candidate.url))
  },
  onComplete: finishTrack,
  onError(error, candidate) {
    console.warn('[CACHE_SAVE] export failed', error)
    // Keep the durable entry for a later recovery without retrying a failed write every tick.
    finishTrack(candidate)
  },
})

export const setCacheSaveAvailable = (available: boolean) => {
  cacheAvailable = available
  void queue.drain()
}

export const markCacheSaveDownloadsReady = () => {
  downloadsReady = true
  void queue.drain()
}

export const hasCacheSaveCandidates = () =>
  isEnabled() && downloadsReady ? queue.hasCandidates() : Promise.resolve(false)

export const restoreCacheSaveCandidates = () => queue.restore()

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
    candidate: {
      key: JSON.stringify([musicInfo.id, quality, track.url]),
      url: track.url,
      musicInfo,
      quality,
    },
    finished: false,
    played: false,
  })
}

const delayMs = () => {
  const setting = settingState.setting['player.savePlaybackCacheDelay']
  return (CACHE_SAVE_DELAYS.includes(setting) ? Number(setting) : 10) * 1000
}

const trySave = (now: number, final = false) => {
  const track = current
  if (
    !isEnabled() ||
    !cacheAvailable ||
    !track?.played ||
    track.finished ||
    clock.elapsed(now) < delayMs()
  ) return
  void queue.enqueue(track.candidate, final)
}

const checkWhilePlaying = () => {
  timer = null
  if (!current || current.finished || !isEnabled()) return
  const now = getNow()
  trySave(now)
  const remaining = delayMs() - clock.elapsed(now)
  timer = BackgroundTimer.setTimeout(checkWhilePlaying, remaining > 0 ? Math.ceil(remaining) : 2000)
}

export const updateCacheSavePlayback = async (
  change: 'track' | 'state' | 'setting' | 'end',
  playing?: boolean
) => {
  const revision = ++syncRevision
  const now = getNow()
  if (!isEnabled() || !cacheAvailable) {
    clock.setTrack(null)
    if (current) current.played = false
    current = undefined
    clearTimer()
    return
  }

  if (change !== 'state' || playing === false) {
    clock.setPlaying(false, now)
    trySave(now, change === 'track' || change === 'end')
    clearTimer()
    if (change === 'track') {
      clock.setTrack(null)
      current = undefined
    }
    if (change === 'state' || change === 'end') return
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
    if (timer === null) checkWhilePlaying()
  } catch {
    // The native queue can be reset while an event is being handled.
  }
}
