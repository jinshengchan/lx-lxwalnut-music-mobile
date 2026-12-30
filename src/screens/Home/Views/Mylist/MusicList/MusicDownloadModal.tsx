import {
  forwardRef,
  memo,
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type Ref,
} from 'react'
import { PanResponder, Pressable, View } from 'react-native'

import Text from '@/components/common/Text'
import Image from '@/components/common/Image'
import AnimatedSlideUpPanel, {
  PanelDragContext,
  type AnimatedSlideUpPanelType,
} from '@/components/common/AnimatedSlideUpPanel'
import { SHEET, SheetFrame, useSheetPalette } from '@/components/common/menu/sheetKit'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'
import { useSettingValue } from '@/store/setting/hook'
import { useWindowSize } from '@/utils/hooks'
import { getPageScaleSoft } from '@/utils/pixelRatio'
import { getValidOneDriveAuth } from '@/core/oneDrive/auth'
import { addTask as addDownloadTask } from '@/core/download'
import { QUALITY_RANK } from '@/core/music/utils'
import { fetchAndApplyDetailedQuality } from '@/utils/musicSdk/wy/musicDetail.js'
import { fetchAndApplyDetailedQuality as fetchQsDetailedQuality } from '@/utils/musicSdk/qs/musicDetail.js'
import { getLastSelectQuality, saveLastSelectQuality } from '@/utils/data'
import { toast } from '@/utils/tools'

export interface SelectInfo {
  musicInfo: LX.Music.MusicInfo
  selectedList: LX.Music.MusicInfo[]
  index: number
  listId: string
  single: boolean
}

const initSelectInfo = {}
const DOWNLOAD_QUALITY_ORDER = QUALITY_RANK

type SheetTarget = 'local' | 'onedrive' | 'webdav' | 'wycloud'

type QualityId = LX.Quality | '192k'

const QUALITY_LABEL_EN: Partial<Record<QualityId, string>> = {
  master: 'Master',
  atmos_plus: 'Atmos2.0',
  atmos: 'Atmos',
  hires: 'Hi-Res',
  flac: 'FLAC',
  '320k': '320K',
  '192k': '192K',
  '128k': '128K',
}

const TARGET_MENU_LABEL: Record<SheetTarget, string> = {
  local: '下载到本地',
  onedrive: '上传到 OneDrive',
  webdav: '上传到 WebDAV',
  wycloud: '上传到网易云盘',
}

interface MusicOption {
  id: QualityId
  size?: string | null
  // fork: qs 档位有自己的语义名（普通/高品/原始 + 格式后缀），不用通用英文标签
  label?: string
}

interface QualityEntry {
  type: QualityId
  size?: string | null
}

interface MusicDownloadModalProps {
  onDownloadInfo: (info: LX.Music.MusicInfo) => void
}

export interface MusicDownloadModalType {
  show: (info: LX.Music.MusicInfo) => void
}

function MusicDownloadModal(_props: MusicDownloadModalProps, ref: Ref<MusicDownloadModalType>) {
  const { ak } = useAk()
  const { palette } = useSheetPalette()
  const { width: windowWidth, height: windowHeight } = useWindowSize()
  const s = useCallback(
    (v: number) => Math.round(v * getPageScaleSoft(windowWidth || 360)),
    [windowWidth]
  )
  const sheetRef = useRef<AnimatedSlideUpPanelType>(null)
  const selectedInfo = useRef<LX.Music.MusicInfo>(initSelectInfo as LX.Music.MusicInfo)
  const selectedQualityRef = useRef<QualityId>('128k')
  const hasUserSelectedQuality = useRef(false)

  const [selectedQuality, setSelectedQuality] = useState<QualityId>('128k')
  const [selectedTarget, setSelectedTarget] = useState<SheetTarget>('local')
  const [playQualityList, setPlayQualityList] = useState<MusicOption[]>([])
  const [visible, setVisible] = useState(false)
  // fork: qs 打开弹窗时先清空档位并显示加载，补到真实体积后再展示
  const [loadingQsQualities, setLoadingQsQualities] = useState(false)
  // fork: 连续打开不同歌曲时，旧的详情/上次音质请求不得覆盖新弹窗
  const requestId = useRef(0)
  const [coverError, setCoverError] = useState(false)
  const [track, setTrack] = useState({ name: '', singer: '', source: '', cover: '' })

  const showOneDriveDownload = useSettingValue('menu.downloadOneDrive')
  const showWebDavDownload = useSettingValue('menu.downloadWebDav')
  const showWyCloudDownload = useSettingValue('menu.downloadWyCloud')
  const wyCookie = useSettingValue('common.wy_cookie')

  const selectQuality = useCallback((quality: QualityId) => {
    selectedQualityRef.current = quality
    setSelectedQuality(quality)
  }, [])

  useEffect(() => {
    if (!visible || !playQualityList.length) return

    const request = requestId.current
    const applyLastQuality = async () => {
      const source = selectedInfo.current.source as string
      if (source === 'bilibili') {
        const quality192k = playQualityList.find((q) => q.id === ('192k' as QualityId))
        if (quality192k && !hasUserSelectedQuality.current) selectQuality('192k')
        return
      }

      const lastQuality = await getLastSelectQuality()
      if (requestId.current !== request || hasUserSelectedQuality.current) return
      const qualityExists = playQualityList.some((q) => q.id === lastQuality)
      selectQuality(
        qualityExists ? lastQuality : playQualityList[playQualityList.length - 1].id
      )
    }

    void applyLastQuality()
  }, [visible, playQualityList, selectQuality])

  const calcQualitys = useCallback((musicInfo: LX.Music.MusicInfo) => {
    const qualitys: QualityEntry[] =
      (musicInfo.meta as { qualitys?: QualityEntry[] } | undefined)?.qualitys ?? []
    // fork: qs 档位名（普通/高品/原始）+ _qualitys 里的真实格式后缀
    const qsNames = new Map<QualityId, string>([
      ['128k', '普通音质'],
      ['192k', '192k'],
      ['320k', '高品音质'],
      ['flac', global.i18n.t('flac')],
      ['hires', global.i18n.t('hires')],
      ['atmos', global.i18n.t('atmos')],
      ['atmos_plus', global.i18n.t('atmos_plus')],
      ['master', '原始音质'],
    ])
    const qsQualities =
      musicInfo.source === 'qs'
        ? (musicInfo.meta as { _qualitys?: Record<string, { format?: string }> } | undefined)
            ?._qualitys
        : undefined
    setPlayQualityList(
      DOWNLOAD_QUALITY_ORDER.flatMap((id) => {
        const option = qualitys.find((item) => item.type === id)
        if (!option) return []
        let label: string | undefined
        if (musicInfo.source === 'qs') {
          const format = qsQualities?.[id]?.format?.toUpperCase()
          const name = qsNames.get(id) ?? '未知'
          label = format && id !== 'flac' ? `${name} ${format}` : name
        }
        return [{ id: option.type, size: option.size, label }]
      })
    )
  }, [])

  useImperativeHandle(
    ref,
    () => ({
      async show(info) {
        const request = ++requestId.current
        const cover = (info.meta as { picUrl?: string } | undefined)?.picUrl ?? ''
        hasUserSelectedQuality.current = false
        selectedInfo.current = info
        setCoverError(false)
        setTrack({ name: info.name, singer: info.singer, source: info.source ?? '', cover })
        // fork: qs 搜索档位是硬编码占位，先清空等详情补真实档位/体积
        setLoadingQsQualities(info.source === 'qs')
        if (info.source === 'qs') setPlayQualityList([])
        else calcQualitys(info)
        setVisible(true)
        sheetRef.current?.setVisible(true)

        if (info.source === 'wy' && !info.meta._full) {
          const detailedInfo = await fetchAndApplyDetailedQuality(
            info as LX.Music.MusicInfoOnline,
            0,
            true
          )

          if (requestId.current === request && detailedInfo.meta._full) {
            selectedInfo.current = detailedInfo
            calcQualitys(detailedInfo)
          }
        } else if ((info.source as string) === 'qs') {
          // fork: 汽水搜索不带体积，打开弹窗时按 seo_track 补真实体积。
          // force=true：即使插件接管也展示汽水内置档位参考体积，
          // 否则 qualitys 里 size 一直是空，弹窗音质后面不显示大小。
          try {
            const detailedInfo = await fetchQsDetailedQuality(
              info as LX.Music.MusicInfoOnline,
              true
            )
            if (requestId.current !== request) return
            if (detailedInfo !== info) {
              selectedInfo.current = detailedInfo
              calcQualitys(detailedInfo)
            }
          } finally {
            if (requestId.current === request) setLoadingQsQualities(false)
          }
        }
      },
    }),
    [calcQualitys]
  )

  const close = useCallback(() => {
    sheetRef.current?.setVisible(false)
    setVisible(false)
  }, [])

  const targets = useMemo(() => {
    const list: SheetTarget[] = ['local']
    if (showOneDriveDownload) list.push('onedrive')
    if (showWebDavDownload) list.push('webdav')
    if (showWyCloudDownload && wyCookie) list.push('wycloud')
    return list
  }, [showOneDriveDownload, showWebDavDownload, showWyCloudDownload, wyCookie])

  const qualityLabel = (id: QualityId, label?: string) => label ?? QUALITY_LABEL_EN[id] ?? id
  const selectedQualityLabel = qualityLabel(
    selectedQuality,
    playQualityList.find((item) => item.id === selectedQuality)?.label
  )

  const handleSelectQuality = useCallback(
    (id: QualityId) => {
      hasUserSelectedQuality.current = true
      selectQuality(id)
    },
    [selectQuality]
  )

  const handleDownloadMusic = useCallback(async () => {
    const request = requestId.current
    const info = selectedInfo.current
    // fork: qs 档位还没补到时不许下载，避免拿占位档位建任务
    if (info.source === 'qs' && !playQualityList.length) return
    const target: SheetTarget =
      selectedTarget === 'webdav'
        ? 'webdav'
        : selectedTarget === 'wycloud'
          ? 'wycloud'
          : showOneDriveDownload && selectedTarget === 'onedrive'
            ? 'onedrive'
            : 'local'
    if (target === 'onedrive') {
      try {
        await getValidOneDriveAuth()
      } catch (error: any) {
        toast(`OneDrive 未登录或授权已过期，请重新登录：${error.message ?? String(error)}`, 'long')
        return
      }
    }
    if (target === 'wycloud' && !wyCookie) {
      toast('未设置网易云 Cookie，请先登录网易云音乐', 'long')
      return
    }
    if (requestId.current !== request) return
    // fork: qs 详情补档后所选档位可能已不存在，回落到最低可用档
    // （branch 列表高→低，故取最后一项，与 fork 低→高取第一项等价）
    const quality =
      info.source === 'qs' && !playQualityList.some(({ id }) => id === selectedQualityRef.current)
        ? playQualityList[playQualityList.length - 1].id
        : selectedQualityRef.current
    void saveLastSelectQuality(quality as LX.Quality)
    close()
    addDownloadTask(info, quality as LX.Quality, false, target)
    setTimeout(() => {
      selectQuality((selectedInfo.current.source as string) === 'bilibili' ? '192k' : '128k')
      setSelectedTarget('local')
    }, 300)
  }, [selectedTarget, showOneDriveDownload, wyCookie, close, selectQuality, playQualityList])

  const dragApi = useContext(PanelDragContext)
  // Whole sheet follows the finger; nothing inside scrolls independently.
  const dragResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 6 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderMove: (_, g) => {
        if (!dragApi) return
        dragApi.dragY.value = Math.max(0, g.dy)
      },
      onPanResponderRelease: (_, g) => {
        dragApi?.onDragEnd(Math.max(0, g.dy))
      },
      onPanResponderTerminate: (_, g) => {
        dragApi?.onDragEnd(0)
        if (dragApi) dragApi.dragY.value = 0
      },
    })
  ).current

  const sourceLabel = track.source ? track.source.toUpperCase() : ''
  const coverInitial = track.name ? track.name.trim().charAt(0) : '♪'

  return (
    <AnimatedSlideUpPanel
      ref={sheetRef}
      inline
      onHide={() => {
        setVisible(false)
      }}
    >
      <View style={{ justifyContent: 'flex-end' }} {...dragResponder.panHandlers}>
        <SheetFrame title="选择下载音质" onDragClose={close}>
          <View
            style={{
              marginHorizontal: s(SHEET.padX),
              marginTop: s(2),
              borderRadius: s(16),
              backgroundColor: palette.card,
              overflow: 'hidden',
            }}
          >
            {targets.map((id) => {
              const active = selectedTarget === id
              return (
                <Pressable
                  key={id}
                  onPress={() => {
                    setSelectedTarget(id)
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                  style={{
                    height: s(50),
                    justifyContent: 'center',
                    paddingHorizontal: s(16),
                  }}
                >
                  <Text
                    size={14}
                    color={active ? palette.accent : palette.fg}
                    numberOfLines={1}
                    style={{ fontWeight: active ? '600' : '400' }}
                  >
                    {TARGET_MENU_LABEL[id]}
                  </Text>
                </Pressable>
              )
            })}
          </View>

          <View
            style={{
              marginHorizontal: s(SHEET.padX),
              marginTop: s(10),
              borderRadius: s(16),
              backgroundColor: palette.card,
              overflow: 'hidden',
            }}
          >
            {track.source === 'qs' && !playQualityList.length ? (
              <View
                style={{
                  height: s(44),
                  justifyContent: 'center',
                  paddingHorizontal: s(16),
                }}
              >
                <Text size={14} color={palette.fg2} numberOfLines={1}>
                  {loadingQsQualities ? global.i18n.t('loading') : '未查到可用音质'}
                </Text>
              </View>
            ) : null}
            {playQualityList.map((item) => {
              const active = selectedQuality === item.id
              return (
                <Pressable
                  key={item.id}
                  onPress={() => {
                    handleSelectQuality(item.id)
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                  style={{
                    height: s(44),
                    flexDirection: 'row',
                    alignItems: 'center',
                    paddingHorizontal: s(16),
                  }}
                >
                  <Text
                    size={14}
                    color={active ? palette.accent : palette.fg}
                    numberOfLines={1}
                    style={{ flexGrow: 1, flexShrink: 1, fontWeight: active ? '600' : '400' }}
                  >
                    {qualityLabel(item.id, item.label)}
                  </Text>
                  <Text size={12.5} color={palette.fg2} numberOfLines={1}>
                    {item.size ?? '--'}
                  </Text>
                </Pressable>
              )
            })}
          </View>

          <View
            style={{
              paddingHorizontal: s(SHEET.padX),
              paddingTop: s(12),
              paddingBottom: s(12),
            }}
          >
            <Pressable
              onPress={() => {
                void handleDownloadMusic()
              }}
              accessibilityRole="button"
              accessibilityLabel={`${TARGET_MENU_LABEL[selectedTarget]} ${selectedQualityLabel}`}
              style={({ pressed }) => ({
                height: s(48),
                borderRadius: s(14),
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: palette.accent,
                opacity: pressed ? 0.88 : 1,
              })}
            >
              <Text
                size={15}
                color={palette.accentFg}
                numberOfLines={1}
                style={{ fontWeight: '700' }}
              >
                {TARGET_MENU_LABEL[selectedTarget]} {selectedQualityLabel}
              </Text>
            </Pressable>
          </View>
        </SheetFrame>
      </View>
    </AnimatedSlideUpPanel>
  )
}

export default forwardRef(MusicDownloadModal)
