import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { lyricStyles, resolveLyricStyle } from '../../../lyricStyles'
import AlignRow from './AlignRow'

export default function SettingLyricStyle() {
  const t = useI18n()
  const mode = useSettingValue('playDetail.lyricStyle')
  return (
    <AlignRow
      label={t('play_detail_lyric_style')}
      options={lyricStyles.map((id) => ({ id, label: t(`play_detail_lyric_style_${id}`) }))}
      activeId={resolveLyricStyle(mode)}
      onSelect={(id) => updateSetting({ 'playDetail.lyricStyle': resolveLyricStyle(id) })}
    />
  )
}
