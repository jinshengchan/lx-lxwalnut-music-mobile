export const CACHE_SAVE_DELAYS = ['0', '5', '10', '30'] as const
export type CacheSaveDelay = (typeof CACHE_SAVE_DELAYS)[number]

export const createCacheSaveClock = () => {
  let id: string | null = null
  let playedMs = 0
  let playingSince: number | null = null

  return {
    setTrack(next: string | null) {
      if (next === id) return
      id = next
      playedMs = 0
      playingSince = null
    },
    setPlaying(playing: boolean, now: number) {
      if (!id || playing === (playingSince !== null)) return
      if (playing) {
        playingSince = now
      } else if (playingSince !== null) {
        playedMs += Math.max(0, now - playingSince)
        playingSince = null
      }
    },
    elapsed(now: number) {
      return playedMs + (playingSince === null ? 0 : Math.max(0, now - playingSince))
    },
  }
}

export const isCacheSaveTrack = (url: string, type?: string, isLiveStream?: boolean) => {
  if (isLiveStream || (type && type !== 'default')) return false
  const address = url.match(/^https?:\/\/(\[[^\]]+\]|[^/?:#]+)(?=[:/?#]|$)/i)
  if (!address || address[1].includes('@') || /^(?:localhost\.?|127\.\d+\.\d+\.\d+|\[::1\]|0\.0\.0\.0)$/i.test(address[1])) {
    return false
  }
  return !/\.(?:m3u8?|mpd|m4s|ts)$|\.ism(?:l)?(?:\/manifest)?$/i.test(url.split(/[?#]/, 1)[0])
}
