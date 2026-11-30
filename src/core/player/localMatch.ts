interface TrackName {
  name: string
  singer: string
}

const normalize = (value: string) =>
  typeof value === 'string' ? value.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase() : ''

const durationSeconds = (interval: string | null) => {
  if (!interval || !/^\d+(?::[0-5]\d){1,2}$/.test(interval)) return 0
  return interval.split(':').reduce((seconds, part) => seconds * 60 + Number(part), 0)
}

export const isOnlineSearchList = (listId: string | null | undefined) =>
  listId === 'search' || listId?.startsWith('search__') === true

export const matchLocalSongs = <T extends TrackName & { duration: number }>(
  song: TrackName & { interval: string | null },
  localSongs: T[]
): T[] => {
  const name = normalize(song.name)
  const singer = normalize(song.singer)
  if (!name || !singer) return []

  const matches = localSongs.filter((local) =>
    normalize(local.name) === name && normalize(local.singer) === singer
  )
  const duration = durationSeconds(song.interval)
  if (!duration) return matches.length === 1 ? matches : []

  const timed = matches.filter((local) => local.duration > 0)
  if (!timed.length) return matches.length === 1 ? matches : []
  return timed
    .filter((local) => Math.abs(duration - local.duration) <= 3)
    .sort((a, b) => Math.abs(duration - a.duration) - Math.abs(duration - b.duration))
}
