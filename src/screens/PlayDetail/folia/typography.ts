type Font = 'sans' | 'serif' | 'mono'
type FirstRow = 'current' | 'translation' | 'romanization'
type FollowRow = 'next' | 'translation' | 'romanization'
type Rows = FirstRow | `${FirstRow}+${FollowRow}` | `${FirstRow}+${FollowRow}+${FollowRow}`
type Layout = Rows | `${Rows}|only`

const font = (value: unknown): value is Font =>
  value === 'sans' || value === 'serif' || value === 'mono'

const numberInRange = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : fallback

const layout = (value: unknown): Layout | null =>
  typeof value === 'string' &&
  /^(current|translation|romanization)(\+(next|translation|romanization)){0,2}(\|only)?$/.test(value)
    ? value as Layout
    : null

export function createFoliaTypographyBackup(source: Record<string, unknown>) {
  return {
    version: 1 as const,
    text: {
      intensity: source.intensity === 'calm' || source.intensity === 'chaotic' ? source.intensity : 'normal' as const,
      font: font(source.font) ? source.font : 'sans' as const,
      weight: numberInRange(source.weight, 0, 900, 0),
      scale: numberInRange(source.scale, 0.5, 2, 1),
      subtitleFont: font(source.subtitleFont) ? source.subtitleFont : '' as const,
      subtitleWeight: numberInRange(source.subtitleWeight, 0, 900, 0),
      subtitleScale: numberInRange(source.subtitleScale, 0.5, 2, 1),
      layout: layout(source.layout),
      subtitleOpacity: numberInRange(source.subtitleOpacity, 0, 1, 1),
      subtitleBackground: source.subtitleBackground === true,
      upcomingBlur: source.upcomingBlur === true,
      harmony: source.harmony === true,
      harmonyBackground: source.harmonyBackground === true,
      reducedMotion: source.reducedMotion === true,
      coverColor: source.coverColor === true,
    },
  }
}

export type FoliaTypographyBackup = ReturnType<typeof createFoliaTypographyBackup>

export function normalizeFoliaTypographyBackup(value: unknown): FoliaTypographyBackup | null {
  if (value == null || typeof value !== 'object') return null
  const { version, text } = value as Partial<FoliaTypographyBackup>
  if (version !== 1 || !text || typeof text !== 'object' || Array.isArray(text)) return null
  return createFoliaTypographyBackup(text)
}
