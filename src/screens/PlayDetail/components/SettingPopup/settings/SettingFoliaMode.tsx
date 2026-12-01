import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { useFoliaAssets } from '../../../folia/FoliaSurface'
import { FOLIA_MODES } from '../../../folia/playback'
import AlignRow from './AlignRow'

const MODES = ['native', ...FOLIA_MODES] as const

export default function SettingFoliaMode() {
  const t = useI18n()
  const value = useSettingValue('playDetail.foliaMode')
  const available = useFoliaAssets()
  if (!available) return null
  return (
    <AlignRow
      label={t('play_detail_setting_folia_mode')}
      options={MODES.map((id) => ({ id, label: t(`play_detail_setting_folia_${id}`) }))}
      activeId={value}
      onSelect={(id) => {
        const selected = MODES.find((mode) => mode === id)
        if (selected) updateSetting({ 'playDetail.foliaMode': selected })
      }}
    />
  )
}
