import { useRef, useImperativeHandle, forwardRef, useState, useEffect } from 'react'
import Text from '@/components/common/Text'
import { Keyboard, TouchableOpacity, View } from 'react-native'
import SubPanel, {
  type SubPanelType,
} from '@/screens/PlayDetail/components/SettingPopup/components/SubPanel'
import { useSurface, useTheme } from '@/store/theme/hook'
import Input from '@/components/common/Input'
import { createStyle, toast } from '@/utils/tools'
import {
  cancelTimeoutExit,
  getTimeoutExitTime,
  onTimeUpdate,
  startTimeoutExit,
  stopTimeoutExit,
  useTimeoutExitTimeInfo,
} from '@/core/player/timeoutExit'
import { useI18n } from '@/lang'
import CheckBox from './common/CheckBox'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import settingState from '@/store/setting/state'

const MAX_MIN = 1440
const PRESET_MINUTES = [15, 30, 45, 60]
const formatTime = (time: number) => {
  // d = d ? d.toString() + ':' : ''
  // time = time % 86400
  let h = Math.trunc(time / 3600)
  let hStr = h ? h.toString() + ':' : ''
  time = time % 3600
  const m = Math.trunc(time / 60)
    .toString()
    .padStart(2, '0')
  const s = Math.trunc(time % 60)
    .toString()
    .padStart(2, '0')
  return `${hStr}${m}:${s}`
}
const Status = () => {
  const theme = useTheme()
  const t = useI18n()
  const exitTimeInfo = useTimeoutExitTimeInfo()
  return (
    <View style={styles.tip}>
      {exitTimeInfo.time < 0 ? (
        <Text>{t('timeout_exit_tip_off')}</Text>
      ) : (
        <Text>{t('timeout_exit_tip_on', { time: formatTime(exitTimeInfo.time) })}</Text>
      )}
      {exitTimeInfo.isPlayedStop ? (
        <Text color={theme['c-font-label']} size={13}>
          {t('timeout_exit_btn_wait_tip')}
        </Text>
      ) : null}
    </View>
  )
}

const Setting = () => {
  const t = useI18n()
  const timeoutExitPlayed = useSettingValue('player.timeoutExitPlayed')
  const onCheckChange = (check: boolean) => {
    updateSetting({ 'player.timeoutExitPlayed': check })
  }

  return (
    <View style={styles.checkbox}>
      <CheckBox
        check={timeoutExitPlayed}
        label={t('timeout_exit_label_isPlayed')}
        onChange={onCheckChange}
      />
    </View>
  )
}

export const useTimeInfo = () => {
  const [exitTimeInfo, setExitTimeInfo] = useState({
    cancelText: '',
    confirmText: '',
    isPlayedStop: false,
    active: false,
  })
  const t = useI18n()

  useEffect(() => {
    let active: boolean | null = null
    const remove = onTimeUpdate((time, isPlayedStop) => {
      if (time < 0) {
        if (active !== false) {
          setExitTimeInfo({
            cancelText: isPlayedStop ? t('timeout_exit_btn_wait_cancel') : '',
            confirmText: t('btn_confirm'),
            isPlayedStop,
            active: false,
          })
          active = false
        }
      } else {
        if (active !== true) {
          setExitTimeInfo({
            cancelText: t('timeout_exit_btn_cancel'),
            confirmText: t('timeout_exit_btn_update'),
            isPlayedStop,
            active: true,
          })
          active = true
        }
      }
    })

    return () => {
      remove()
    }
  }, [t])

  return exitTimeInfo
}

export interface TimeoutExitEditModalType {
  show: () => void
}
interface TimeoutExitEditModalProps {
  timeInfo: ReturnType<typeof useTimeInfo>
}

export default forwardRef<TimeoutExitEditModalType, TimeoutExitEditModalProps>(
  ({ timeInfo }, ref) => {
    const subPanelRef = useRef<SubPanelType>(null)
    const [minutes, setMinutes] = useState('')
    const t = useI18n()
    const theme = useTheme()

    const surface = useSurface()

    useImperativeHandle(ref, () => ({
      show() {
        setMinutes(settingState.setting['player.timeoutExit'] || '')
        subPanelRef.current?.show()
      },
    }))

    const handleCancel = () => {
      if (timeInfo.isPlayedStop) {
        cancelTimeoutExit()
        return
      }
      if (!timeInfo.active) return
      stopTimeoutExit()
      toast(t('timeout_exit_tip_cancel'))
    }
    const handleConfirm = () => {
      const input = minutes.trim()
      if (!input) return
      const time = Number(input)
      if (!/^\d+$/.test(input) || time <= 0) {
        toast(t('input_error'))
        return
      }
      if (time > MAX_MIN) {
        toast(t('timeout_exit_tip_max', { num: MAX_MIN }))
        return
      }
      cancelTimeoutExit()
      startTimeoutExit(time * 60)
      toast(t('timeout_exit_tip_on', { time: formatTime(getTimeoutExitTime()) }))
      updateSetting({ 'player.timeoutExit': String(time) })
      Keyboard.dismiss()
      subPanelRef.current?.hide?.()
    }

    return (
      <SubPanel ref={subPanelRef} title={t('timeout_exit_title')} height={340} keyboardAware>
        <View style={{ paddingHorizontal: 16 }}>
          <Status />
          <View style={styles.inputContent}>
            <Input
              placeholder={t('timeout_exit_input_tip')}
              value={minutes}
              onChangeText={setMinutes}
              keyboardType="number-pad"
              returnKeyType="done"
              onSubmitEditing={handleConfirm}
              style={{ ...styles.input, backgroundColor: theme['c-primary-input-background'] }}
            />
            <Text style={styles.inputLabel}>{t('timeout_exit_min')}</Text>
          </View>
          <View style={styles.presets}>
            {PRESET_MINUTES.map((preset) => {
              const selected = minutes === String(preset)
              return (
                <TouchableOpacity key={preset} accessibilityRole="button" accessibilityState={{ selected }}
                  style={[styles.btn, { backgroundColor: selected ? surface.elevated : surface.surface,
                    borderColor: selected ? theme['c-primary'] : surface.border }]}
                  onPress={() => {
                    setMinutes(String(preset))
                    Keyboard.dismiss()
                  }}>
                  <Text size={13} color={theme['c-primary']}>{preset} {t('timeout_exit_min')}</Text>
                </TouchableOpacity>
              )
            })}
          </View>
          <Setting />
          <View style={styles.btnRow}>
            {timeInfo.cancelText ? (
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={handleCancel}
                style={[
                  styles.btn,
                  { backgroundColor: surface.surface, borderColor: surface.border },
                ]}
              >
                <Text size={13} color={theme['c-primary']}>
                  {timeInfo.cancelText}
                </Text>
              </TouchableOpacity>
            ) : null}
            {timeInfo.confirmText ? (
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={handleConfirm}
                style={[
                  styles.btn,
                  { backgroundColor: theme['c-primary'], borderColor: theme['c-primary'] },
                ]}
              >
                <Text size={13} color={theme['c-on-primary']}>
                  {timeInfo.confirmText}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </SubPanel>
    )
  }
)

const styles = createStyle({
  tip: {
    marginBottom: 8,
  },
  checkbox: {
    marginTop: 5,
  },
  inputContent: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
  },
  input: {
    flexGrow: 1,
    flexShrink: 1,
    // borderRadius: 4,
    // paddingTop: 2,
    // paddingBottom: 2,
  },
  inputLabel: {
    marginLeft: 8,
  },
  presets: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginVertical: 10,
  },

  btnRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginTop: 16,
  },
  btn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
  },
})
