export const lyricSceneStyles = [
  'sonnet',
  'diorama',
  'hanabi',
  'lumiere',
  'machi',
  'metaphor',
  'nebbia',
  'pendolo',
  'prompt',
  'tempera',
] as const
export type LyricSceneStyle = (typeof lyricSceneStyles)[number]

export const isLyricSceneStyle = (value: unknown): value is LyricSceneStyle =>
  lyricSceneStyles.some((mode) => mode === value)

interface Ink {
  tone: 'main' | 'light' | 'alternate'
  opacity: number
}

export type SceneMark = Ink & (
  | { kind: 'box'; x: number; y: number; width: number; height: number; radius: number }
  | { kind: 'dot'; x: number; y: number; radius: number }
  | { kind: 'ring'; x: number; y: number; radius: number; stroke: number }
  | { kind: 'line'; x: number; y: number; toX: number; toY: number; stroke: number }
  | { kind: 'polygon'; path: string }
)

export interface LyricScene {
  back: SceneMark[]
  front: SceneMark[]
}

const box = (
  x: number, y: number, width: number, height: number,
  tone: Ink['tone'], opacity: number, radius = 0
): SceneMark => ({ kind: 'box', x, y, width, height, tone, opacity, radius })

const dot = (
  x: number, y: number, radius: number, tone: Ink['tone'], opacity: number
): SceneMark => ({ kind: 'dot', x, y, radius, tone, opacity })

const ring = (
  x: number, y: number, radius: number, tone: Ink['tone'], opacity: number, stroke: number
): SceneMark => ({ kind: 'ring', x, y, radius, tone, opacity, stroke })

const line = (
  x: number, y: number, toX: number, toY: number, tone: Ink['tone'], opacity: number, stroke: number
): SceneMark => ({ kind: 'line', x, y, toX, toY, tone, opacity, stroke })

const polygon = (
  points: [number, number][], tone: Ink['tone'], opacity: number
): SceneMark => ({
  kind: 'polygon',
  path: 'M' + points.map(([x, y]) => `${x},${y}`).join(' L') + ' Z',
  tone,
  opacity,
})

export const buildLyricScene = (
  mode: LyricSceneStyle, width: number, height: number, lineIndex: number
): LyricScene => {
  const w = width
  const h = height
  const r = Math.min(w, h)
  const cx = w * 0.5
  const cy = h * 0.5
  const side = lineIndex % 2 === 0 ? 1 : -1
  const section = Math.floor(lineIndex / 4) % 2
  const back: SceneMark[] = []
  const front: SceneMark[] = []

  switch (mode) {
    case 'sonnet': {
      // The cut alternates its focal side while keeping the center clear for text.
      const x = side > 0 ? w * 0.1 : w * 0.58
      back.push(box(0, h * 0.1, w, h * 0.035, 'main', 0.18))
      back.push(box(0, h * 0.865, w, h * 0.035, 'main', 0.18))
      front.push(box(x, h * 0.18, w * 0.32, h * 0.58, 'alternate', 0.13, 4))
      front.push(line(x, h * 0.18, x + w * 0.32, h * 0.18, 'light', 0.36, 1))
      front.push(line(x, h * 0.76, x + w * 0.18, h * 0.76, 'main', 0.36, 2))
      break
    }
    case 'diorama': {
      back.push(box(w * 0.15, h * 0.15, w * 0.7, h * 0.64, 'alternate', 0.14, 12))
      back.push(polygon([[w * 0.1, h * 0.71], [w * 0.9, h * 0.71], [w, h], [0, h]], 'main', 0.14))
      front.push(box(w * 0.21, h * 0.23, w * 0.58, h * 0.49, 'main', 0.18, 7))
      front.push(box(w * 0.26, h * 0.74, w * 0.48, h * 0.08, 'light', 0.13, 4))
      front.push(line(w * 0.2, h * 0.72, w * 0.8, h * 0.72, 'light', 0.42, 1))
      break
    }
    case 'hanabi': {
      const radius = r * 0.35
      back.push(ring(cx, cy, radius * 0.9, 'main', 0.15, 1))
      for (let i = 0; i < 16; i++) {
        const angle = i * Math.PI / 8 + side * 0.12
        const spread = i % 2 ? radius : radius * 1.23
        const x = cx + Math.cos(angle) * spread
        const y = cy + Math.sin(angle) * spread
        front.push(dot(x, y, i % 3 ? 2 : 3, i % 2 ? 'alternate' : 'light', 0.65))
        if (i % 2 === 0) {
          front.push(line(cx + (x - cx) * 0.84, cy + (y - cy) * 0.84, x, y, 'main', 0.5, 1))
        }
      }
      break
    }
    case 'lumiere': {
      back.push(box(w * 0.14, h * 0.17, w * 0.72, h * 0.66, 'main', 0.1, 12))
      front.push(polygon([[w * 0.14, 0], [w * 0.2, 0], [w * 0.86, h * 0.92], [w * 0.45, h]], 'main', 0.27))
      front.push(polygon([[w * 0.8, 0], [w * 0.86, 0], [w * 0.56, h], [w * 0.2, h * 0.92]], 'alternate', 0.2))
      front.push(dot(w * 0.17, h * 0.04, r * 0.013, 'light', 0.6))
      front.push(dot(w * 0.83, h * 0.04, r * 0.013, 'light', 0.6))
      break
    }
    case 'machi': {
      for (let i = 0; i < 8; i++) {
        const x = w * i / 8
        const roof = h * (0.57 + (i * 7 % 5) * 0.042)
        back.push(box(x, roof, w * 0.11, h - roof, 'main', 0.22))
        front.push(box(x + w * 0.02, roof + h * 0.04, w * 0.035, h * 0.035, 'alternate', 0.35, 2))
        front.push(box(x + w * 0.063, roof + h * 0.04, w * 0.025, h * 0.035, 'light', 0.22, 2))
      }
      back.push(box(w * 0.24, h * 0.38, w * 0.52, h * 0.24, 'alternate', 0.16, 8))
      front.push(line(w * 0.24, h * 0.38, w * 0.76, h * 0.38, 'light', 0.46, 2))
      break
    }
    case 'metaphor': {
      back.push(box(w * 0.19, h * 0.19, w * 0.62, h * 0.62, 'main', 0.09, 16))
      if (section === 0) {
        front.push(polygon([[0, h], [w * 0.34, h * 0.18], [w * 0.53, h]], 'alternate', 0.22))
        front.push(polygon([[w * 0.48, h], [w * 0.76, h * 0.35], [w, h]], 'main', 0.2))
        front.push(ring(w * 0.69, h * 0.27, r * 0.13, 'light', 0.32, 2))
      } else {
        for (let i = 0; i < 4; i++) {
          front.push(box(w * (0.08 + 0.12 * i), h * (0.72 - i * 0.14), w * 0.24, h * 0.12, i % 2 ? 'main' : 'alternate', 0.24, 3))
        }
      }
      break
    }
    case 'nebbia': {
      back.push(box(w * 0.06, h * 0.08, w * 0.88, h * 0.84, 'alternate', 0.18, 15))
      back.push(line(cx, h * 0.08, cx, h * 0.92, 'light', 0.11, 1))
      back.push(box(w * 0.18, h * 0.325, w * 0.64, h * 0.35, 'main', 0.17, 35))
      for (let i = 0; i < 10; i++) {
        const x = w * (0.1 + i * 0.087)
        const y = h * (0.1 + (i * 7 % 10) * 0.073)
        front.push(line(x, y, x - 3, y + h * 0.11, 'light', 0.24, 1))
        front.push(dot(x - 3, y + h * 0.11, 1.7, 'light', 0.37))
      }
      break
    }
    case 'pendolo': {
      const dial = r * 0.38
      back.push(ring(cx, cy, dial, 'main', 0.44, 2))
      back.push(ring(cx, cy, dial * 0.83, 'alternate', 0.21, 1))
      for (let i = 0; i < 12; i++) {
        const a = i * Math.PI / 6
        const dx = Math.cos(a) * dial
        const dy = Math.sin(a) * dial
        back.push(line(cx + dx * 0.91, cy + dy * 0.91, cx + dx, cy + dy, 'light', 0.35, 1))
      }
      front.push(line(cx, cy, cx + dial * 0.86, cy, 'main', 0.5, 2))
      front.push(dot(cx, cy, 3, 'light', 0.74))
      break
    }
    case 'prompt': {
      back.push(box(w * 0.12, h * 0.3, w * 0.76, h * 0.4, 'main', 0.12, 14))
      for (let i = 0; i < 3; i++) {
        const x = w * (0.16 + 0.24 * i)
        const y = h * (i % 2 === 0 ? 0.26 : 0.66)
        front.push(box(x, y, w * 0.19, h * 0.08, i % 2 ? 'alternate' : 'light', 0.2, 5))
        front.push(line(x, y + h * 0.08, x + w * 0.12, y + h * 0.08, 'main', 0.35, 1))
      }
      break
    }
    case 'tempera': {
      back.push(box(w * 0.04, h * 0.1, w * 0.92, h * 0.8, 'main', 0.12, 16))
      back.push(box(w * 0.07, h * 0.19, w * 0.84, h * 0.22, 'alternate', 0.18, 10))
      for (let i = 0; i < 12; i++) {
        const x = w * (0.07 + (i * 7 % 12) * 0.063)
        const y = h * (0.22 + i * 0.045)
        front.push(box(x, y, w * (i % 3 ? 0.16 : 0.25), 2 + i % 4, i % 2 ? 'alternate' : 'main', 0.19 + (i % 3) * 0.04, 2))
      }
      break
    }
  }

  return { back, front }
}

export interface LyricSceneCue {
  line: number
  start: number
  end: number
  wordStarts: number[]
}

interface SceneWordTiming {
  startTime: number
  time: number
}

export const getSceneWordStarts = (
  words: readonly SceneWordTiming[] | null,
  start: number,
  end: number
): number[] =>
  Array.from(new Set((words ?? [])
    .filter((word) => Number.isFinite(word.startTime) && word.startTime >= 0 &&
      Number.isFinite(word.time) && word.time > 0)
    .map((word) => start + word.startTime)
    .filter((time) => time < end))).sort((a, b) => a - b)

export const makeLyricSceneCue = (
  line: number,
  start: number,
  nextLineTime: number | undefined,
  words: readonly SceneWordTiming[] | null
): LyricSceneCue => {
  const end = nextLineTime != null && Number.isFinite(nextLineTime) && nextLineTime > start
    ? nextLineTime
    : (words ?? []).reduce((latest, word) => {
        const wordEnd = start + word.startTime + word.time
        return Number.isFinite(wordEnd) ? Math.max(latest, wordEnd) : latest
      }, start + 4000)
  return { line, start, end, wordStarts: getSceneWordStarts(words, start, end) }
}

export const getLyricSceneFrame = (mode: LyricSceneStyle, position: number, cue: LyricSceneCue) => {
  'worklet'
  const elapsed = Math.max(0, position - cue.start)
  const phase = Math.min(1, elapsed / Math.max(1, cue.end - cue.start))
  const entering = Math.max(0, 1 - elapsed / 460)
  const side = cue.line % 2 === 0 ? 1 : -1
  const frame = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }

  switch (mode) {
    case 'hanabi':
    case 'lumiere': {
      let latest = cue.start
      let left = 0
      let right = cue.wordStarts.length
      while (left < right) {
        const middle = (left + right) >> 1
        if (cue.wordStarts[middle] <= position) {
          latest = cue.wordStarts[middle]
          left = middle + 1
        } else {
          right = middle
        }
      }
      const age = Math.max(0, position - latest)
      const pulse = position >= cue.start && position < cue.end
        ? Math.max(0, 1 - age / 440)
        : 0
      if (mode === 'hanabi') {
        frame.scale = 1.16 - pulse * 0.5
        frame.opacity = pulse * 0.85
      } else {
        frame.scale = 0.97 + pulse * 0.1
        frame.opacity = 0.28 + pulse * 0.62
      }
      break
    }
    case 'sonnet':
      frame.x = side * (5 + entering * 11)
      frame.scale = 1 + entering * 0.05
      break
    case 'diorama':
      frame.y = 4 - 9 * phase
      frame.scale = 0.94 + phase * 0.09
      break
    case 'machi':
      frame.x = side * (phase * 17 - 8)
      break
    case 'metaphor':
      frame.x = side * 10 * entering
      frame.opacity = 1 - 0.58 * entering
      break
    case 'nebbia':
      frame.y = (elapsed % 1400) / 1400 * 19
      frame.opacity = 0.64
      break
    case 'pendolo':
      frame.rotation = (cue.line % 12 + Math.min(1, elapsed / 330)) * Math.PI / 6
      break
    case 'prompt':
      frame.y = 8 * entering
      frame.opacity = 1 - 0.65 * entering
      break
    case 'tempera':
      frame.x = side * 16 * entering
      frame.opacity = 1 - 0.7 * entering
      break
  }

  return frame
}
