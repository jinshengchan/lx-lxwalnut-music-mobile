export const lyricStyles = ['standard', 'flow', 'monet', 'cappella'] as const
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
