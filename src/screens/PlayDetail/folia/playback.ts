interface ParsedLine {
  time: number
  text: string
  extendedLyrics: string[]
}

interface ParsedInput {
  lines: ParsedLine[]
  translations?: ParsedLine[]
  romanizations?: ParsedLine[]
  wordLines?: { time: number; words: { text: string; startTime: number; time: number }[] }[]
  adjustment: number
  duration: number
}

type TimedWord = { text: string; startTime: number; endTime: number }

export interface FoliaLine {
  fullText: string
  startTime: number
  endTime: number
  words: TimedWord[]
  translation?: string
  romanization?: string
}

export function buildFoliaLines({
  lines, translations, romanizations, wordLines, adjustment, duration,
}: ParsedInput): FoliaLine[] {
  const wordsByTime = new Map(wordLines?.map(({ time, words }) => [time, words]))
  const playbackTime = (time: number) => Math.max(0, time - adjustment) / 1000

  return lines.map(({ time, text, extendedLyrics }, index) => {
    const startTime = playbackTime(time)
    const words = wordsByTime.get(time)?.map((word) => ({
      text: word.text,
      startTime: playbackTime(time + word.startTime),
      endTime: playbackTime(time + word.startTime + word.time),
    }))
    const next = lines[index + 1]
    const plainEnd = next ? playbackTime(next.time) : Math.max(startTime, duration || startTime + 4)
    const endTime = words?.length ? Math.max(...words.map((word) => word.endTime)) : plainEnd
    return {
      fullText: text,
      startTime,
      endTime,
      words: words?.length ? words : [{ text, startTime, endTime }],
      translation: translations?.[index]?.extendedLyrics[extendedLyrics.length],
      romanization: romanizations?.[index]?.extendedLyrics[extendedLyrics.length],
    }
  })
}

export interface FoliaClockAnchor {
  revision: number
  sequence: number
  position: number
  rate: number
  playing: boolean
}

export const FOLIA_MODES = [
  'monet',
  'hanabi',
  'diorama',
  'nebbia',
  'kinetic',
  'sonnet',
  'prompt',
  'tempera',
  'lumiere',
  'machi',
  'metaphor',
  'classic',
  'cadenza',
  'partita',
  'fume',
  'tilt',
  'claddagh',
  'pendolo',
  'cappella',
] as const
export type FoliaMode = (typeof FOLIA_MODES)[number]

export function normalizeFoliaRandomModes(value?: unknown): FoliaMode[] {
  const selected = Array.isArray(value) ? FOLIA_MODES.filter((mode) => value.includes(mode)) : []
  return selected.length ? selected : [...FOLIA_MODES]
}

export function createFoliaRandomPicker(random = Math.random) {
  let previousSongId: string | null = null
  return (songId: string | null, enabled: boolean, current: 'native' | FoliaMode, pool: unknown) => {
    const songChanged = songId !== null && previousSongId !== null && songId !== previousSongId
    if (!enabled || songId !== null) previousSongId = songId
    if (!enabled) return null

    const selected = normalizeFoliaRandomModes(pool)
    if (!songChanged && selected.some((mode) => mode === current)) return null
    const alternatives = selected.filter((mode) => mode !== current)
    const candidates = alternatives.length ? alternatives : selected
    const choice = candidates[Math.floor(random() * candidates.length)]
    return choice !== current ? choice : null
  }
}

export interface FoliaSong {
  revision: number
  mode: FoliaMode
  duration: number
  lines: FoliaLine[]
  title: string
  artist: string
  album: string
  cover: string | null
  isDaylight: boolean
  blendEdges?: boolean
  canSeek: boolean
  subtitles: 'both' | 'translation' | 'romanization' | 'none'
}

export type FoliaMessage = { type: 'song'; song: FoliaSong; clock: FoliaClockAnchor }
  | { type: 'clock'; clock: FoliaClockAnchor }

export function readFoliaBackground(message: unknown, revision: number): string | null {
  if (!message || typeof message !== 'object') return null
  const { type, revision: frameRevision, color } = message as Record<string, unknown>
  if (type !== 'background' || frameRevision !== revision || typeof color !== 'string') return null
  return color.length === 7 && /^#[0-9a-f]{6}$/i.test(color) ? color : null
}

export function findFoliaLine(lines: FoliaLine[], seconds: number) {
  let lo = 0
  let hi = lines.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (lines[mid].startTime <= seconds) lo = mid + 1
    else hi = mid
  }
  return lo - 1
}

export function createFoliaClock() {
  let anchor: FoliaClockAnchor | undefined
  let receivedAt = 0
  return {
    accept(next: FoliaClockAnchor, now: number) {
      if (anchor && (next.revision < anchor.revision || next.sequence <= anchor.sequence)) return false
      anchor = next
      receivedAt = now
      return true
    },
    at(now: number) {
      if (!anchor) return 0
      return anchor.position + (anchor.playing ? (Math.max(0, now - receivedAt) / 1000) * anchor.rate : 0)
    },
  }
}
