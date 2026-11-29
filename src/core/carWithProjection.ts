import { useSyncExternalStore } from 'react'
import { NativeEventEmitter, NativeModules } from 'react-native'
import settingState from '@/store/setting/state'

const { UtilsModule } = NativeModules
let projected = false
let monitoring: Promise<void> | undefined
const listeners = new Set<() => void>()
const autoLandscapeSetting = 'common.autoCarWithLandscape'

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const isCarWithProjectionActive = () => projected

export const useCarWithProjection = () => useSyncExternalStore(subscribe, isCarWithProjectionActive)

export const isLandscapeLocked = () => projected || settingState.setting['common.lockLandscape']

export const initCarWithProjection = (onChange: () => void): Promise<void> => {
  if (monitoring) return monitoring
  if (typeof UtilsModule?.observeCarWithProjection !== 'function') return Promise.resolve()

  let connected = false
  const update = () => {
    const next = connected && settingState.setting[autoLandscapeSetting]
    if (next === projected) return
    projected = next
    onChange()
    listeners.forEach((listener) => listener())
  }
  const onSettingChange = (keys: Array<keyof LX.AppSetting>) => {
    if (keys.includes(autoLandscapeSetting)) update()
  }
  global.state_event.on('configUpdated', onSettingChange)
  let receivedChange = false
  const subscription = new NativeEventEmitter(UtilsModule).addListener(
    'carwith-projection-changed',
    ({ connected: next }: { connected: boolean }) => {
      receivedChange = true
      connected = next
      update()
    }
  )
  monitoring = (UtilsModule.observeCarWithProjection() as Promise<boolean>)
    .then((initial) => {
      if (receivedChange) return
      connected = initial
      update()
    })
    .catch(() => {
      subscription.remove()
      global.state_event.off('configUpdated', onSettingChange)
    })
  return monitoring
}
