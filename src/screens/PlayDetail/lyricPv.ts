import { lyricPvFonts, type LyricPvFont } from './lyricPvPresets'

export const lyricPvBaseUrl = 'https://lx-lyric-pv.invalid/'

export const isLyricPvNavigation = (url: string) => url === lyricPvBaseUrl

interface LyricPvInputLine {
  time: number
  text: string
  extendedLyrics: readonly string[]
}

export interface LyricPvLine {
  time: number
  text: string
  subtitles: string[]
}

const MAX_LINES = 1000
const MAX_LINE_TEXT = 480
const MAX_TOTAL_TEXT = 70000

export const makeLyricPvLines = (lines: readonly LyricPvInputLine[]): LyricPvLine[] => {
  const byTime = new Map<number, LyricPvLine>()
  let total = 0
  if (lines.length > MAX_LINES) return []

  for (const { time, text: rawText, extendedLyrics } of lines) {
    if (!Number.isFinite(time)) continue
    const text = rawText.trim()
    const subtitles = extendedLyrics.map((line) => line.trim()).filter(Boolean)
    total += text.length + subtitles.reduce((sum, line) => sum + line.length, 0)
    if (total > MAX_TOTAL_TEXT || text.length > MAX_LINE_TEXT ||
      subtitles.some((line) => line.length > MAX_LINE_TEXT)) return []

    const start = Math.max(0, time)
    const existing = byTime.get(start)
    if (!existing) {
      byTime.set(start, { time: start, text, subtitles })
    } else {
      if (!existing.text) existing.text = text
      else if (text && text !== existing.text) existing.subtitles.push(text)
      existing.subtitles = Array.from(new Set([...existing.subtitles, ...subtitles]))
    }
  }

  const result = Array.from(byTime.values()).sort((a, b) => a.time - b.time)
  return result.some((line) => line.text) ? result : []
}

const inlineScript = (source: string) =>
  '<script>' + source.replace(/<\/script/gi, '<\\/script') + '</script>'

type OfflineFonts = Partial<Record<LyricPvFont, string>>

const makeOfflineFontCss = (fonts: OfflineFonts) =>
  (Object.keys(lyricPvFonts) as LyricPvFont[]).map((key) => {
    const asset = fonts[key]
    if (!asset) return ''
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(asset)) throw new Error('Invalid bundled PV font')
    return `@font-face{font-family:"LX PV ${key}";font-weight:${lyricPvFonts[key].weight};` +
      `src:url(data:font/woff2;base64,${asset}) format("woff2")}`
  }).join('')

export const makeLyricPvHtml = (engine: string, host: string, fonts: OfflineFonts = {}) =>
  '<!doctype html><html><head><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<meta http-equiv="Content-Security-Policy" content="' +
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; " +
  "connect-src 'none'; base-uri 'none'; form-action 'none'; " +
  // Fonts come from APK assets and are embedded as data. The base remains a synthetic origin.
  `font-src ${lyricPvBaseUrl} data:">` +
  '<style>' + makeOfflineFontCss(fonts) +
  'html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#0b1117}' +
  'body{display:grid;place-items:center}canvas{width:100%;height:100%;object-fit:contain}' +
  '#subtitle{position:absolute;bottom:8%;left:9%;width:82%;box-sizing:border-box;' +
  'color:#fff;background:rgba(0,0,0,.65);padding:.35em .6em;border-radius:.35em;' +
  'white-space:pre-wrap;overflow-wrap:anywhere;text-align:center;font:14px/1.35 "LX PV sc",sans-serif}' +
  '</style></head><body><canvas id="stage"></canvas><div id="subtitle" hidden></div>' +
  inlineScript(engine) + inlineScript(host) + '</body></html>'
