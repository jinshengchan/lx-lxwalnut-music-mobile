import { forwardRef, useCallback, useImperativeHandle, useRef, useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'

import AnimatedSlideUpPanel, {
  type AnimatedSlideUpPanelType,
} from '@/components/common/AnimatedSlideUpPanel'
import Text from '@/components/common/Text'
import { SheetFrame, useSheetPalette } from '@/components/common/menu/sheetKit'
import { useWindowSize } from '@/utils/hooks'
import { QUALITY_RANK } from '@/core/music/utils'
import { setStatusText } from '@/core/player/playStatus'
import { useI18n } from '@/lang'
import playerAction from '@/store/player/action'
import playerState from '@/store/player/state'
import { shouldPreferLocalAudio } from '@/core/player/preferLocalAudio'
import { fetchActualQualities } from '@/utils/musicSdk/qs/musicDetail.js'

export interface QualitySelectPopupType {
  show: () => void
}

interface QualityMeta {
  label: string
  name: string
}

const QUALITY_LABELS: Record<string, QualityMeta> = {
  master: { label: '母带', name: 'Master' },
  atmos_plus: { label: '臻品全景声', name: 'Atmos2.0' },
  atmos: { label: '全景声', name: 'Atmos' },
  hires: { label: '高解析度', name: 'Hi-Res' },
  flac: { label: '无损', name: 'FLAC' },
  '320k': { label: '高品质', name: '320K' },
  '192k': { label: '高品质', name: '192K' },
  '128k': { label: '标准', name: '128K' },
}

const QUALITY_COLORS: Record<string, string> = {
  master: '#d32f2f',
  atmos_plus: '#9c27b0',
  atmos: '#ff9800',
  hires: '#e91e63',
  flac: '#ffc107',
  '320k': '#007aff',
  '192k': '#888888',
  '128k': '#888888',
}

const labelOf = (quality: LX.Quality): QualityMeta =>
  QUALITY_LABELS[quality] ?? { label: quality.toUpperCase(), name: quality.toUpperCase() }

const sizeText = (size?: number | string | null) => {
  if (size == null || size === '') return ''
  if (typeof size === 'string') return size
  if (!Number.isFinite(size)) return ''
  const units = ['B', 'KB', 'MB', 'GB']
  let value = size
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${value >= 100 ? Math.round(value) : value.toFixed(1)}${units[unit]}`
}

export default forwardRef<QualitySelectPopupType, { compact?: boolean }>((_props, ref) => {
  const t = useI18n()
  const { s, palette } = useSheetPalette()
  const { height: windowHeight } = useWindowSize()
  const [selectedQuality, setSelectedQuality] = useState<LX.Quality>(playerState.playQuality)
  const [qsQualities, setQsQualities] = useState<Record<string, { size?: string | null; format?: string }> | null>(null)
  // 查询真失败（fetchActualQualities 返回 null：两路都失败且无缓存）与
  // 「查到了但这首歌没档位」（返回空对象）要分开显示，别把网络失败说成没档位。
  const [qsQueryFailed, setQsQueryFailed] = useState(false)
  const requestId = useRef(0)
  const panelRef = useRef<AnimatedSlideUpPanelType>(null)

  const loadQsQualities = useCallback((info: LX.Music.MusicInfo) => {
    const request = ++requestId.current
    setQsQualities(null)
    setQsQueryFailed(false)
    void fetchActualQualities(info as LX.Music.MusicInfoOnline).then((values: Record<string, { size?: string | null; format?: string }> | null) => {
      if (requestId.current !== request || playerState.playMusicInfo.musicInfo?.id !== info.id) return
      if (values === null) {
        setQsQueryFailed(true)
        setQsQualities({})
      } else {
        setQsQualities(values)
      }
    })
  }, [])

  const handleRetryQsQualities = useCallback(() => {
    const info = playerState.playMusicInfo.musicInfo
    if (info && !('progress' in info) && info.source === 'qs') loadQsQualities(info)
  }, [loadQsQualities])

  useImperativeHandle(ref, () => ({
    show() {
      setSelectedQuality(playerState.playQuality)
      const info = playerState.playMusicInfo.musicInfo
      if (info && !('progress' in info) && info.source === 'qs') {
        loadQsQualities(info)
      } else {
        setQsQualities(null)
        setQsQueryFailed(false)
      }
      panelRef.current?.setVisible(true)
    },
  }))

  const handleClose = useCallback(() => {
    panelRef.current?.setVisible(false)
  }, [])

  const handleSelect = useCallback(async (quality: LX.Quality) => {
    const { musicInfo, listId, isPlayingMatchedLocal } = playerState.playMusicInfo
    if (!musicInfo || 'progress' in musicInfo) return
    if (musicInfo.source === 'qs' && !qsQualities?.[quality]) return

    panelRef.current?.setVisible(false)
    setSelectedQuality(quality)
    // qs / 正在播匹配到的本地文件 / 优先本地开启时，手动选档必须走精确在线取流，
    // 不能只改 playQuality 后让 setMusicUrl 又命中本地文件或降档回退。
    const forceOnline =
      musicInfo.source === 'qs' || isPlayingMatchedLocal || shouldPreferLocalAudio(musicInfo, listId)
    if (!forceOnline) playerAction.setPlayQuality(quality)

    setStatusText(`尝试切换 ${quality.toUpperCase()}`)

    const { setMusicUrl } = await import('@/core/player/player')
    if (playerState.playMusicInfo.musicInfo?.id === musicInfo.id) {
      setMusicUrl(musicInfo, true, undefined, forceOnline ? quality : undefined)
    }
  }, [qsQualities])

  const musicInfo = playerState.playMusicInfo.musicInfo as LX.Music.MusicInfoOnline | null
  const isQs = musicInfo?.source === 'qs'
  const qualitys = (isQs
    ? qsQualities ?? undefined
    : musicInfo?.meta?._qualitys) as
    | Record<string, { size?: number | string | null; format?: string }>
    | undefined

  const items = QUALITY_RANK
    .filter((quality) => Boolean(qualitys?.[quality]))
    .map((quality) => {
      const meta = labelOf(quality)
      return {
        quality,
        label: isQs && quality === 'master' ? '原始音质' : meta.label,
        name: (isQs && qualitys?.[quality]?.format?.toUpperCase()) || meta.name,
        size: sizeText(qualitys?.[quality]?.size),
      }
    })

  const sheetHeight = Math.min(
    Math.floor((windowHeight || 844) * 0.86),
    items.length * s(48) + s(130)
  )

  return (
    <AnimatedSlideUpPanel ref={panelRef} height={sheetHeight} inline>
      <SheetFrame title={t('quality_popup_title')} onDragClose={handleClose} fill>
        <ScrollView
          style={{ flex: 1 }}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: s(14), paddingBottom: s(14) }}
        >
          <View
            style={{
              borderRadius: s(16),
              backgroundColor: palette.card,
              paddingVertical: s(4),
              overflow: 'hidden',
            }}
          >
            {isQs && !items.length ? (
              <Pressable
                onPress={qsQueryFailed ? handleRetryQsQualities : undefined}
                accessibilityRole={qsQueryFailed ? 'button' : undefined}
                style={{
                  height: s(48),
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingHorizontal: s(16),
                }}
              >
                <Text size={15} color={palette.fg2} numberOfLines={1}>
                  {qsQualities === null ? '正在查询实际档位…' : qsQueryFailed ? '档位查询失败，点击重试' : '这首歌没有可展示的档位'}
                </Text>
              </Pressable>
            ) : null}
            {items.map((item) => {
              const active = item.quality === selectedQuality
              return (
                <Pressable
                  key={item.quality}
                  onPress={() => {
                    void handleSelect(item.quality)
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={{
                    height: s(48),
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: s(12),
                    paddingHorizontal: s(16),
                  }}
                >
                  <Text
                    size={15}
                    color={QUALITY_COLORS[item.quality] ?? palette.fg}
                    numberOfLines={1}
                    style={{ fontWeight: active ? '700' : '400' }}
                  >
                    {item.label} {item.name}
                  </Text>
                  <Text size={12.5} color={palette.fg2} numberOfLines={1}>
                    {item.size}
                  </Text>
                </Pressable>
              )
            })}
          </View>
        </ScrollView>
      </SheetFrame>
    </AnimatedSlideUpPanel>
  )
})
