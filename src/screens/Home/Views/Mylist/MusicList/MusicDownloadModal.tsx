import { View } from 'react-native'
import { useState, useEffect, useRef, useImperativeHandle, forwardRef } from 'react'
import ConfirmAlert, { type ConfirmAlertType } from '@/components/common/ConfirmAlert'
import Text from '@/components/common/Text'
import { createStyle, toast } from '@/utils/tools'
import CheckBox from '@/components/common/CheckBox'
import { getLastSelectQuality, saveLastSelectQuality } from '@/utils/data'
import { addTask as addDownloadTask } from '@/core/download'
import { fetchAndApplyDetailedQuality } from '@/utils/musicSdk/wy/musicDetail.js'
import { fetchAndApplyDetailedQuality as fetchQsDetailedQuality } from '@/utils/musicSdk/qs/musicDetail.js'
import { useSettingValue } from '@/store/setting/hook'
import { getValidOneDriveAuth } from '@/core/oneDrive/auth'
import { QUALITY_RANK } from '@/core/music/utils'

interface TitleType {
  updateTitle: (musicInfo: LX.Music.MusicInfo) => void
}
const Title = forwardRef<TitleType, {}>((props, ref) => {
  const [title, setTitle] = useState('')
  useImperativeHandle(ref, () => ({
    updateTitle(musicInfo) {
      setTitle(
        global.i18n.t('download_music_title', { name: musicInfo.name, artist: musicInfo.singer })
      )
    },
  }))

  return <Text style={{ marginBottom: 5 }}>{title}</Text>
})

interface PositionInputType {
  getText: () => string
  setText: (text: string) => void
  focus: () => void
}

export interface SelectInfo {
  musicInfo: LX.Music.MusicInfo
  selectedList: LX.Music.MusicInfo[]
  index: number
  listId: string
  single: boolean
}
const initSelectInfo = {}
const DOWNLOAD_QUALITY_ORDER = [...QUALITY_RANK].reverse()

interface MusicDownloadModalProps {
  onDownloadInfo: (info: LX.Music.MusicInfo) => void
}

export interface MusicDownloadModalType {
  show: (info: LX.Music.MusicInfo) => void
}

export default forwardRef<MusicDownloadModalType, MusicDownloadModalProps>(
  ({ onDownloadInfo }, ref) => {
    const alertRef = useRef<ConfirmAlertType>(null)
    const titleRef = useRef<TitleType>(null)
    const selectedInfo = useRef<LX.Music.MusicInfo>(initSelectInfo as LX.Music.MusicInfo)
    const [selectedQuality, setSelectedQuality] = useState<LX.Quality>('128k')
    const selectedQualityRef = useRef<LX.Quality>('128k')
    const hasUserSelectedQuality = useRef(false)
    const [selectedTarget, setSelectedTarget] = useState<
      'local' | 'onedrive' | 'webdav' | 'wycloud'
    >('local')
    const [playQualityList, setPlayQualityList] = useState<MusicOption[]>([])
    const [visible, setVisible] = useState(false)
    const [loadingQsQualities, setLoadingQsQualities] = useState(false)
    const requestId = useRef(0)
    const showOneDriveDownload = useSettingValue('menu.downloadOneDrive')
    const showWebDavDownload = useSettingValue('menu.downloadWebDav')
    const showWyCloudDownload = useSettingValue('menu.downloadWyCloud')
    const wyCookie = useSettingValue('common.wy_cookie')

    const selectQuality = (quality: LX.Quality) => {
      selectedQualityRef.current = quality
      setSelectedQuality(quality)
    }

    useEffect(() => {
      if (!visible || !playQualityList.length) return

      const request = requestId.current
      const applyLastQuality = async () => {
        if (selectedInfo.current.source === 'bilibili') {
          const quality192k = playQualityList.find((q) => q.id === '192k')
          if (quality192k && !hasUserSelectedQuality.current) selectQuality('192k')
          return
        }

        const lastQuality = await getLastSelectQuality()
        if (requestId.current !== request || hasUserSelectedQuality.current) return
        const qualityExists = playQualityList.some((q) => q.id === lastQuality)
        selectQuality(qualityExists ? lastQuality : playQualityList[0].id)
      }

      void applyLastQuality()
    }, [visible, playQualityList])

    const calcQualitys = (musicInfo: LX.Music.MusicInfo) => {
      const names = new Map<LX.Quality, string>([
        ['128k', musicInfo.source === 'qs' ? '普通音质' : global.i18n.t('128k')],
        ['192k', '192k'],
        ['320k', musicInfo.source === 'qs' ? '高品音质' : global.i18n.t('320k')],
        ['flac', global.i18n.t('flac')],
        ['hires', global.i18n.t('hires')],
        ['atmos', global.i18n.t('atmos')],
        ['atmos_plus', global.i18n.t('atmos_plus')],
        ['master', musicInfo.source === 'qs' ? '原始音质' : global.i18n.t('master')],
      ])
      const qualitys = musicInfo.source === 'local' ? [] : musicInfo.meta?.qualitys ?? []
      const qsQualities = musicInfo.source === 'qs'
        ? musicInfo.meta?._qualitys as Record<string, { format?: string }>
        : undefined
      const qualityMap = new Map(
        qualitys.map(({ type, size }) => {
          const format = qsQualities?.[type]?.format?.toUpperCase()
          const name = names.get(type) ?? '未知'
          return [type, { id: type, name: format && type !== 'flac' ? `${name} ${format}` : name, size }]
        })
      )
      setPlayQualityList(
        DOWNLOAD_QUALITY_ORDER.flatMap((id) => {
          const option = qualityMap.get(id)
          return option ? [option] : []
        })
      )
    }

    useImperativeHandle(ref, () => ({
      async show(info) {
        const request = ++requestId.current
        hasUserSelectedQuality.current = false
        selectedInfo.current = info
        titleRef.current?.updateTitle(info)
        setLoadingQsQualities(info.source === 'qs')
        if (info.source === 'qs') setPlayQualityList([])
        else calcQualitys(info)

        if (visible) {
          alertRef.current?.setVisible(true)
        } else {
          setVisible(true)
        }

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
        } else if (info.source === 'qs') {
          // 汽水搜索不带体积，打开弹窗时按 seo_track 补真实体积。
          // force=true：即使插件接管也展示汽水内置档位参考体积，
          // 否则 qualitys 里 size 一直是空，弹窗音质后面不显示大小。
          const detailedInfo = await fetchQsDetailedQuality(
            info as LX.Music.MusicInfoOnline,
            true
          )
          if (requestId.current !== request) return
          if (detailedInfo !== info) {
            selectedInfo.current = detailedInfo
            calcQualitys(detailedInfo)
          }
          setLoadingQsQualities(false)
        }
      },
    }))

    useEffect(() => {
      if (visible) {
        alertRef.current?.setVisible(true)
      }
    }, [visible])

    const handleDownloadMusic = async () => {
      const request = requestId.current
      const info = selectedInfo.current
      if (info.source === 'qs' && !playQualityList.length) return
      const target =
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
          toast(
            `OneDrive 未登录或授权已过期，请重新登录：${error.message ?? String(error)}`,
            'long'
          )
          return
        }
      }
      if (target === 'wycloud' && !wyCookie) {
        toast('未设置网易云 Cookie，请先登录网易云音乐', 'long')
        return
      }
      if (requestId.current !== request) return
      const quality =
        info.source === 'qs' && !playQualityList.some(({ id }) => id === selectedQualityRef.current)
          ? playQualityList[0].id
          : selectedQualityRef.current
      void saveLastSelectQuality(quality)
      alertRef.current?.setVisible(false)
      addDownloadTask(info, quality, false, target)
      setTimeout(() => {
        selectQuality(selectedInfo.current.source === 'bilibili' ? '192k' : '128k')
        setSelectedTarget('local')
      }, 300)
    }

    interface MusicOption {
      id: LX.Quality
      name: string
      size?: string | null
    }

    const Item = ({ id, name }: { id: LX.Quality; name: string }) => {
      const isActive = selectedQuality === id
      return (
        <CheckBox
          marginRight={8}
          check={isActive}
          label={name}
          onChange={() => {
            hasUserSelectedQuality.current = true
            selectQuality(id)
            console.log(
              `[DOWNLOAD][quality_select] song=${selectedInfo.current.name} | source=${selectedInfo.current.source} | quality=${id}`
            )
          }}
          need
        />
      )
    }

    return visible ? (
      <ConfirmAlert ref={alertRef} onConfirm={handleDownloadMusic} onHide={() => setVisible(false)}>
        <View style={styles.content}>
          <Title ref={titleRef} />
          {showOneDriveDownload || showWebDavDownload || showWyCloudDownload ? (
            <View style={styles.targetList}>
              <CheckBox
                marginRight={8}
                check={selectedTarget === 'local'}
                label="下载到本地"
                onChange={() => setSelectedTarget('local')}
                need
              />
              {showOneDriveDownload ? (
                <CheckBox
                  marginRight={8}
                  check={selectedTarget === 'onedrive'}
                  label="下载到 OneDrive"
                  onChange={() => setSelectedTarget('onedrive')}
                  need
                />
              ) : null}
              {showWebDavDownload ? (
                <CheckBox
                  marginRight={8}
                  check={selectedTarget === 'webdav'}
                  label="下载到 WebDAV"
                  onChange={() => setSelectedTarget('webdav')}
                  need
                />
              ) : null}
              {showWyCloudDownload ? (
                <CheckBox
                  marginRight={8}
                  check={selectedTarget === 'wycloud'}
                  label="下载到网易云盘"
                  onChange={() => setSelectedTarget('wycloud')}
                  need
                />
              ) : null}
            </View>
          ) : null}
          <View style={styles.list}>
            {selectedInfo.current.source === 'qs' && !playQualityList.length ? (
              <Text>{loadingQsQualities ? global.i18n.t('loading') : '未查到可用音质'}</Text>
            ) : null}
            {playQualityList.map((item) => (
              <Item
                name={item.name + (item.size ? ` (${item.size})` : '')}
                id={item.id}
                key={item.id}
              />
            ))}
          </View>
        </View>
      </ConfirmAlert>
    ) : null
  }
)

const styles = createStyle({
  content: {
    flexGrow: 1,
    flexShrink: 1,
    flexDirection: 'column',
  },
  input: {
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 260,
    borderRadius: 4,
  },
  list: {
    flexDirection: 'column',
    flexWrap: 'nowrap',
  },
  targetList: {
    flexDirection: 'column',
    flexWrap: 'nowrap',
    marginBottom: 8,
  },
})
