import { memo } from 'react'
import { StyleSheet, View } from 'react-native'

import Text from '@/components/common/Text'
import ToggleSettingItem from '@/components/setting/ToggleSettingItem'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { canExportPlaybackCache } from '@/plugins/player/cacheAutoSave'
import { CACHE_SAVE_DELAYS, type CacheSaveDelay } from '@/plugins/player/cacheSaveClock'
import { useSettingValue } from '@/store/setting/hook'
import Select from '../../components/Select'

export default memo(() => {
  const t = useI18n()
  const enabled = useSettingValue('player.savePlaybackCache')
  const delay = useSettingValue('player.savePlaybackCacheDelay') ?? '10'
  if (!canExportPlaybackCache) return null

  return (
    <>
      <ToggleSettingItem settingKey="player.savePlaybackCache" label="setting_play_cache_save" />
      {enabled ? (
        <>
          <View style={styles.row}>
            <Text style={styles.label}>{t('setting_play_cache_save_delay')}</Text>
            <Select
              minWidth={86}
              activeId={delay}
              options={CACHE_SAVE_DELAYS.map((id) => ({
                id,
                label: id === '0'
                  ? t('setting_play_cache_save_immediate')
                  : t('setting_play_cache_save_seconds', { seconds: id }),
              }))}
              onSelect={(id) => updateSetting({ 'player.savePlaybackCacheDelay': id as CacheSaveDelay })}
            />
          </View>
          <Text size={12}>{t('setting_play_cache_save_tip')}</Text>
        </>
      ) : null}
    </>
  )
})

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  label: { flexShrink: 1 },
})
