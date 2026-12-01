import type { LyricStyle } from './lyricStyles'

export const lyricPvFonts = {
  reggae: { file: 'reggae.woff2', license: 'reggae-OFL.txt', weight: 400 },
  rampart: { file: 'rampart.woff2', license: 'rampart-OFL.txt', weight: 400 },
  potta: { file: 'potta.woff2', license: 'potta-OFL.txt', weight: 400 },
  kiwi: { file: 'kiwi.woff2', license: 'kiwi-OFL.txt', weight: 500 },
  klee: { file: 'klee.woff2', license: 'klee-OFL.txt', weight: 600 },
  shippori: { file: 'shippori.woff2', license: 'shippori-OFL.txt', weight: 800 },
  sc: { file: 'sc.woff2', license: 'sc-OFL.txt', weight: 600 },
} as const

export type LyricPvFont = keyof typeof lyricPvFonts
export type LyricPvStyle = Exclude<LyricStyle, 'standard'>
type Group = 'layout' | 'enter' | 'hold' | 'exit' | 'decor' | 'treat' | 'bg' | 'cam' | 'fx' | 'trans'

export interface LyricPvPreset {
  style: string
  font: LyricPvFont
  mood: string
  groups: { layout: readonly string[] } & Partial<Record<Group, readonly string[]>>
  fx: {
    motion: number
    density: number
    decor: number
    texture?: number
    glitch?: number
    chroma?: number
    hud?: 'on' | 'off'
    koma?: number
    flash?: boolean
  }
  sets?: Partial<Record<'wa' | 'typo' | 'kinetic' | 'extra2' | 'horror', boolean>>
  noGhost?: boolean
}

export const lyricPvPresets = {
  flow: {
    style: 'transit', font: 'reggae', mood: 'graphic',
    groups: { layout: ['elastic', 'ticker', 'wave'], hold: ['drift', 'colorRun'],
      cam: ['panL', 'dollyIn'], fx: ['chroma', 'zoom'], trans: ['pushSlide'] },
    fx: { motion: 0.73, density: 0.51, decor: 0.36, chroma: 0.43 },
  },
  monet: {
    style: 'mint', font: 'klee', mood: 'calm',
    groups: { layout: ['gloss', 'center', 'justified'], enter: ['fadeStagger', 'blur'],
      bg: ['bokehBg', 'gradientSweep'], decor: ['bokeh', 'watermarkKanji'], fx: [] },
    fx: { motion: 0.28, density: 0.25, decor: 0.34, texture: 0.44 }, noGhost: true,
  },
  cappella: {
    style: 'paper', font: 'kiwi', mood: 'calm',
    groups: { layout: ['mixed', 'chat', 'splitScreen', 'bubble'], enter: ['pop', 'slideL'],
      decor: ['brackets', 'leaders'], cam: ['push'], fx: [] },
    fx: { motion: 0.4, density: 0.31, decor: 0.28 }, noGhost: true,
  },
  claddagh: {
    style: 'blueprint', font: 'rampart', mood: 'graphic',
    groups: { layout: ['orbit', 'circleWords', 'spiral'], cam: ['roll', 'pullOut'],
      decor: ['rings', 'spiralLine', 'orbitDots'], fx: ['zoom'], trans: ['irisOpen'] },
    fx: { motion: 0.65, density: 0.47, decor: 0.57, chroma: 0.16 },
  },
  partita: {
    style: 'paper', font: 'sc', mood: 'editorial',
    groups: { layout: ['staircase', 'diag', 'condensed'], enter: ['slideL', 'riseMask'],
      treat: ['none', 'baselineShift'], bg: ['none'], fx: [] },
    fx: { motion: 0.31, density: 0.24, decor: 0.15, texture: 0.16 }, noGhost: true,
  },
  tilt: {
    style: 'rouge', font: 'shippori', mood: 'emotional',
    groups: { layout: ['sideways', 'perspective', 'diag'], cam: ['dutch', 'tiltUp'],
      hold: ['sway', 'tilt'], fx: [] },
    fx: { motion: 0.32, density: 0.3, decor: 0.22, texture: 0.17 }, noGhost: true,
  },
  cadenza: {
    style: 'crimson', font: 'sc', mood: 'emotional',
    groups: { layout: ['depthStack', 'dropCap', 'huge'], treat: ['focusPull', 'spotChar', 'gradientV'],
      bg: ['spotlight', 'bigChar'], fx: ['flash', 'zoom'], trans: ['zoomThrough'] },
    fx: { motion: 0.58, density: 0.43, decor: 0.38, flash: true, chroma: 0.16 },
  },
  fume: {
    style: 'mono', font: 'potta', mood: 'glitch',
    groups: { layout: ['hanging', 'rain', 'wordCloud'], hold: ['float', 'noiseDrift'],
      treat: ['glitchSplit', 'toneShadow'], fx: ['slice', 'block'], trans: ['sliceShift'] },
    fx: { motion: 0.4, density: 0.38, decor: 0.26, glitch: 0.26 },
  },
  sonnet: {
    style: 'specimen', font: 'shippori', mood: 'editorial',
    groups: { layout: ['filmstrip', 'gloss', 'panels'], treat: ['bracketsQuote', 'kerningWide', 'inline'],
      decor: ['cropMarks', 'indexNum'], fx: [], trans: ['cover', 'uncover'] },
    fx: { motion: 0.37, density: 0.4, decor: 0.33, texture: 0.25 }, noGhost: true,
  },
  diorama: {
    style: 'caution', font: 'rampart', mood: 'graphic',
    groups: { layout: ['frameBox', 'depthStack', 'curtain'], treat: ['reflection', 'shadowStack'],
      bg: ['borderFrame', 'letterbox', 'spotlight'], fx: [], trans: ['doorsOpen'] },
    fx: { motion: 0.48, density: 0.36, decor: 0.32, koma: 12 }, noGhost: true,
  },
  hanabi: {
    style: 'magenta', font: 'reggae', mood: 'pop', sets: { wa: true },
    groups: { layout: ['scatter', 'ring', 'circleWords'], enter: ['pop', 'bounceBig'],
      decor: ['petals', 'lineBurst', 'sparks'], fx: ['flash', 'chroma'], trans: ['irisOpen'] },
    fx: { motion: 0.63, density: 0.61, decor: 0.66, flash: true, chroma: 0.28 },
  },
  lumiere: {
    style: 'hud', font: 'rampart', mood: 'pop',
    groups: { layout: ['neon', 'equalizer', 'tunnel'], treat: ['neonOutline', 'glow'],
      bg: ['spotlight', 'scanBars'], fx: ['chroma', 'zoom', 'lightSweep'] },
    fx: { motion: 0.68, density: 0.48, decor: 0.42, chroma: 0.59 },
  },
  machi: {
    style: 'rouge', font: 'shippori', mood: 'calm', sets: { wa: true },
    groups: { layout: ['hanko', 'genkou', 'halfVertical'], decor: ['verticalStrip', 'seal', 'bracketsJP'],
      bg: ['borderFrame', 'gradientSweep'], fx: [], trans: ['blinds'] },
    fx: { motion: 0.34, density: 0.29, decor: 0.54, texture: 0.3 }, noGhost: true,
  },
  metaphor: {
    style: 'specimen', font: 'sc', mood: 'editorial',
    groups: { layout: ['mirror', 'quote', 'typeSpecimen'], treat: ['outline', 'splitColor', 'toneShadow'],
      bg: ['bigChar', 'splitDiag'], fx: [], trans: ['diagonalWipe'] },
    fx: { motion: 0.29, density: 0.26, decor: 0.21, texture: 0.18 }, noGhost: true,
  },
  nebbia: {
    style: 'paper', font: 'klee', mood: 'calm',
    groups: { layout: ['subtitleBar', 'quote', 'hanging'], enter: ['blur', 'inkBleed'],
      decor: ['rainStreaks', 'lightLeak'], treat: ['waterline', 'fadeChars'], bg: ['bokehBg'],
      fx: [], trans: ['inkBlob'] },
    fx: { motion: 0.23, density: 0.23, decor: 0.39, texture: 0.5 }, noGhost: true,
  },
  pendolo: {
    style: 'blueprint', font: 'sc', mood: 'graphic',
    groups: { layout: ['slotMachine', 'ruler', 'flipBoard'], decor: ['timecodeBar', 'progressRing', 'counter'],
      cam: ['stepZoom', 'push'], fx: [], trans: ['clockWipe'] },
    fx: { motion: 0.43, density: 0.43, decor: 0.53, hud: 'on' }, noGhost: true,
  },
  prompt: {
    style: 'hud', font: 'kiwi', mood: 'editorial',
    groups: { layout: ['type', 'searchBar', 'keycaps'], enter: ['type', 'cursorSweep'],
      decor: ['grid', 'barcode'], bg: ['scanBars', 'none'], fx: [] },
    fx: { motion: 0.38, density: 0.36, decor: 0.28, hud: 'on' }, noGhost: true,
  },
  tempera: {
    style: 'magenta', font: 'potta', mood: 'pop', sets: { wa: true },
    groups: { layout: ['tile', 'stickerBomb', 'scatter'], treat: ['sticker', 'gradientSweep'],
      decor: ['brushStroke', 'blobs', 'halftonePatch'], fx: ['chroma'], trans: ['inkBlob'] },
    fx: { motion: 0.52, density: 0.51, decor: 0.56, texture: 0.52, chroma: 0.36 },
  },
} as const satisfies Record<Exclude<LyricPvStyle, 'kinetic'>, LyricPvPreset>
