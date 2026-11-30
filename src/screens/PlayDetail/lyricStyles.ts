import { lyricSceneStyles } from './lyricScenes'

export const lyricStyles = [
  'standard',
  'flow',
  'monet',
  'cappella',
  'claddagh',
  'partita',
  'tilt',
  'cadenza',
  'fume',
  ...lyricSceneStyles,
  'kinetic',
] as const
export type LyricStyle = (typeof lyricStyles)[number]

export const resolveLyricStyle = (value: unknown): LyricStyle =>
  lyricStyles.find((style) => style === value) ?? 'standard'

interface WordRange {
  start: number
  end: number
  word: { startTime: number; time: number }
}

export interface WordEmphasis {
  start: number
  end: number
  startMs: number
  endMs: number
}

export const getWordEmphasis = (
  ranges: WordRange[],
  lineStart: number,
  lineEnd: number,
  lineTime: number
): WordEmphasis[] => {
  const emphasis: WordEmphasis[] = []
  for (const { start, end, word } of ranges) {
    const from = Math.max(start, lineStart)
    const to = Math.min(end, lineEnd)
    if (
      to <= from ||
      !Number.isFinite(word.startTime) ||
      !Number.isFinite(word.time) ||
      word.time <= 0
    ) continue
    const durationPerChar = word.time / (end - start)
    const wordStart = lineTime + word.startTime
    emphasis.push({
      start: from - lineStart,
      end: to - lineStart,
      startMs: wordStart + (from - start) * durationPerChar,
      endMs: wordStart + (to - start) * durationPerChar,
    })
  }
  return emphasis
}

export const isLyricBlockStyle = (
  mode: LyricStyle,
  text?: string
): mode is 'cadenza' | 'fume' | 'prompt' =>
  mode === 'cadenza' || mode === 'fume' || (mode === 'prompt' && (text == null || text.length <= 40))

export const lyricRowOffset = (mode: LyricStyle, row: number, active: number) => {
  if (mode !== 'claddagh' && mode !== 'partita' && mode !== 'tilt') return 0
  return active < 0 ? 3 : Math.max(-3, Math.min(row - active, 3))
}

export const lyricRowPose = (mode: LyricStyle, offset: number, compact: boolean) => {
  const distance = Math.abs(offset)
  const widthFactor = compact ? 0.4 : 1
  switch (mode) {
    case 'claddagh':
      return {
        x: (offset < 0 ? -10 : 8) * widthFactor * Math.min(distance, 1),
        y: offset < 0 ? -4 : 3 * distance,
        scale: 1 - distance * 0.045,
        opacity: offset === 1 ? 0.8 : 1 - distance * 0.21,
        rotation: 0,
      }
    case 'partita':
      return {
        x: offset * 7 * widthFactor,
        y: 0,
        scale: 1 - distance * 0.025,
        opacity: 1 - distance * 0.17,
        rotation: 0,
      }
    case 'tilt':
      return {
        x: offset * 5 * widthFactor,
        y: -distance,
        scale: 1 - distance * 0.025,
        opacity: 1 - distance * 0.13,
        rotation: offset * 1.05 * widthFactor,
      }
    default:
      return { x: 0, y: 0, scale: 1, opacity: 1, rotation: 0 }
  }
}

export interface LyricBlock {
  text: string
  startMs: number | null
  endMs: number | null
}

interface TimedWord {
  text: string
  startTime: number
  time: number
}

const MAX_BLOCKS = 6

export const makeLyricBlocks = (
  text: string,
  words: readonly TimedWord[] | null,
  lineTime: number
): LyricBlock[] => {
  if (!text.trim()) return []

  const canUseTiming =
    words?.length &&
    words.map((word) => word.text).join('') === text &&
    words.every(({ text, startTime, time }, index) =>
      text.length > 0 &&
      Number.isFinite(startTime) &&
      startTime >= 0 &&
      Number.isFinite(time) &&
      time >= 0 &&
      (index === 0 || startTime >= words[index - 1].startTime)
    )
  const timed = canUseTiming ? words : null

  // Segment unspaced CJK and keep other runs, including emoji sequences, together.
  const segments = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7a3][\u3099\u309a]?|[^\s\u3040-\u30ff\u3400-\u9fff\uac00-\ud7a3]+[ \t]*|\s+/gu
  const units = timed?.map((word) => word.text) ?? text.match(segments) ?? [text]
  const count = Math.min(units.length, MAX_BLOCKS)
  const blocks: LyricBlock[] = []
  for (let i = 0; i < count; i++) {
    const start = Math.floor(i * units.length / count)
    const end = Math.floor((i + 1) * units.length / count)
    const group = timed?.slice(start, end)
    const endTime = group?.reduce(
      (latest, word) => Math.max(latest, word.startTime + word.time),
      0
    )
    blocks.push({
      text: units.slice(start, end).join(''),
      startMs: group ? lineTime + group[0].startTime : null,
      endMs: endTime == null ? null : lineTime + endTime,
    })
  }
  return blocks
}
