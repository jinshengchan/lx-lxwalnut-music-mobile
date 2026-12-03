import { forwardRef, useImperativeHandle, useRef, useState, useCallback } from 'react'
import { Text, TouchableOpacity, StyleSheet } from 'react-native'
import Modal, { type ModalType } from '@/components/common/Modal'
import { scaleSizeW, scaleSizeH } from '@/utils/pixelRatio'
import { QUALITY_RANK } from '@/core/music/utils'
import playerState from '@/store/player/state'
import playerAction from '@/store/player/action'
import { setStatusText } from '@/core/player/playStatus'
import { shouldPreferLocalAudio } from '@/core/player/preferLocalAudio'
import { fetchActualQualities } from '@/utils/musicSdk/qs/musicDetail.js'

export interface QualitySelectPopupType {
  show: () => void
}

interface QualityItem {
  quality: LX.Quality
  label: string
  name: string
  size: string
}

const QUALITY_LABELS: Record<LX.Quality, { prefix: string; name: string }> = {
  master: { prefix: '臻品母带 ', name: 'Master' },
  atmos_plus: { prefix: '臻品全景声 ', name: 'Atmos+' },
  atmos: { prefix: '臻品全景声 ', name: 'Atmos' },
  hires: { prefix: '臻品音质 ', name: 'Hi-Res' },
  flac: { prefix: '无损音质 ', name: 'FLAC' },
  '320k': { prefix: '高品音质 ', name: '320K' },
  '192k': { prefix: '高品音质 ', name: '192K' },
  '128k': { prefix: '普通音质 ', name: '128K' },
}

const QUALITY_COLORS: Record<LX.Quality, string> = {
  master: '#d32f2f',
  atmos_plus: '#9c27b0',
  atmos: '#ff9800',
  hires: '#e91e63',
  flac: '#ffc107',
  '320k': '#007aff',
  '192k': '#888888',
  '128k': '#888888',
}

const formatSize = (size: number | string | null | undefined): string => {
  if (!size) return ''
  if (typeof size === 'string') return ` (${size})`
  if (size >= 1024 * 1024 * 1024) {
    return ` (${(size / (1024 * 1024 * 1024)).toFixed(1)}GB)`
  }
  if (size >= 1024 * 1024) {
    return ` (${(size / (1024 * 1024)).toFixed(0)}MB)`
  }
  if (size >= 1024) {
    return ` (${(size / 1024).toFixed(0)}KB)`
  }
  return ''
}

export default forwardRef<QualitySelectPopupType, { compact?: boolean }>(
  ({ compact = false }, ref) => {
    const [selectedQuality, setSelectedQuality] = useState<LX.Quality>(playerState.playQuality)
    const [qsQualities, setQsQualities] = useState<Record<string, { size?: string | null; format?: string }> | null>(null)
    // 查询真失败（fetchActualQualities 返回 null：两路都失败且无缓存）与
    // 「查到了但这首歌没档位」（返回空对象）要分开显示，别把网络失败说成没档位。
    const [qsQueryFailed, setQsQueryFailed] = useState(false)
    const requestId = useRef(0)
    const modalRef = useRef<ModalType>(null)

    const loadQsQualities = useCallback((info: LX.Music.MusicInfo) => {
      const request = ++requestId.current
      setQsQualities(null)
      setQsQueryFailed(false)
      void fetchActualQualities(info as LX.Music.MusicInfoOnline).then((values) => {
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
        modalRef.current?.setVisible(true)
      },
    }))

    const handleSelect = useCallback(async (quality: LX.Quality) => {
      const { musicInfo, listId, isPlayingMatchedLocal } = playerState.playMusicInfo
      if (!musicInfo) return
      if ('progress' in musicInfo) return
      if (musicInfo.source === 'qs' && !qsQualities?.[quality]) return

      console.log(`USER_SELECT_QUALITY event=begin`)
      console.log(
        `USER_SELECT_QUALITY event=context song=${musicInfo.name} singer=${musicInfo.singer}`
      )
      console.log(`USER_SELECT_QUALITY event=context source=${musicInfo.source}`)

      console.log(`USER_SELECT_QUALITY event=context_end`)

      modalRef.current?.setVisible(false)
      setSelectedQuality(quality)
      const forceOnline =
        musicInfo.source === 'qs' || isPlayingMatchedLocal || shouldPreferLocalAudio(musicInfo, listId)
      if (!forceOnline) playerAction.setPlayQuality(quality)

      setStatusText(`尝试切换 ${quality.toUpperCase()}`)

      const { setMusicUrl } = await import('@/core/player/player')
      if (playerState.playMusicInfo.musicInfo?.id === musicInfo.id) {
        setMusicUrl(musicInfo, true, undefined, forceOnline ? quality : undefined)
      }

      console.log(`USER_SELECT_QUALITY event=end`)
    }, [qsQualities])

    const musicInfo = playerState.playMusicInfo.musicInfo
    const isQs = musicInfo?.source === 'qs'
    const qualitySource: Record<string, { size?: number | string | null }> | undefined =
      isQs
        ? qsQualities ?? undefined
        : (musicInfo?.meta?._qualitys as Record<string, { size?: number | string | null }>) ??
          undefined
    const availableQualities: QualityItem[] = qualitySource
      ? [...QUALITY_RANK]
          .reverse()
          .filter((q) => qualitySource[q])
          .map((q) => {
            const qInfo = qualitySource[q]
            const labelInfo = QUALITY_LABELS[q] || { prefix: '', name: q.toUpperCase() }
            return {
              quality: q,
              label: isQs && q === 'master' ? '原始音质 ' : labelInfo.prefix,
              name: (isQs && qsQualities?.[q]?.format?.toUpperCase()) || labelInfo.name,
              size: formatSize(qInfo?.size),
            }
          })
      : []

    const handleClose = useCallback(() => {
      modalRef.current?.setVisible(false)
    }, [])

    return (
      <Modal ref={modalRef} bgHide={false} statusBarPadding={false}>
        <TouchableOpacity style={styles.overlay} activeOpacity={1} onPress={handleClose}>
          <TouchableOpacity
            activeOpacity={1}
            onPress={() => {}}
            style={[styles.container, compact && styles.containerCompact]}
          >
            {isQs && !availableQualities.length ? (
              qsQueryFailed ? (
                <>
                  <Text style={styles.qualityLabel}>查询失败</Text>
                  <TouchableOpacity style={styles.qualityItem} onPress={handleRetryQsQualities}>
                    <Text style={styles.qualityLabel}>重试</Text>
                  </TouchableOpacity>
                </>
              ) : (
                <Text style={styles.qualityLabel}>
                  {qualitySource ? '未查到可用音质' : global.i18n.t('loading')}
                </Text>
              )
            ) : null}
            {availableQualities.map((item) => (
              <TouchableOpacity
                key={item.quality}
                style={[
                  styles.qualityItem,
                  selectedQuality === item.quality && styles.qualityItemSelected,
                ]}
                onPress={() => handleSelect(item.quality)}
              >
                <Text>
                  <Text style={styles.qualityLabel}>{item.label}</Text>
                  <Text
                    style={[
                      styles.qualityName,
                      { color: QUALITY_COLORS[item.quality] || '#ffffff' },
                    ]}
                  >
                    {item.name}
                  </Text>
                  <Text style={styles.qualityLabel}>{item.size}</Text>
                </Text>
              </TouchableOpacity>
            ))}
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    )
  }
)

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
  },
  container: {
    width: '80%',
    backgroundColor: 'rgba(255, 255, 255, 0.8)',
    borderRadius: scaleSizeW(12),
    padding: scaleSizeW(8),
  },
  containerCompact: {
    width: '52%',
  },
  qualityItem: {
    paddingVertical: scaleSizeH(14),
    paddingHorizontal: scaleSizeW(20),
    opacity: 1,
  },
  qualityItemSelected: {
    opacity: 0.4,
  },
  qualityLabel: {
    color: '#000000',
    fontSize: scaleSizeW(16),
    lineHeight: scaleSizeW(22),
  },
  qualityName: {
    fontSize: scaleSizeW(16),
    lineHeight: scaleSizeW(22),
    fontWeight: 'bold',
  },
  qualityLabelSelected: {
    color: '#666666',
  },
})
