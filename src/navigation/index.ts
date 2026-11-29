import { Navigation } from 'react-native-navigation'
import * as screenNames from './screenNames'
import * as navigations from './navigation'
import registerScreens from './registerScreens'
import commonActions from '@/store/common/action'
import { onAppLaunched } from './regLaunchedEvent'
import { initLogFilter } from '@/utils/debugLog'
import { isLandscapeLocked } from '@/core/carWithProjection'
import commonState from '@/store/common/state'
import { COMPONENT_IDS } from '@/config/constant'

let unRegisterEvent: ReturnType<
  ReturnType<typeof Navigation.events>['registerScreenPoppedListener']
>
let appearanceListener: ReturnType<
  ReturnType<typeof Navigation.events>['registerComponentDidAppearListener']
> | undefined
let displayedScreen: { id: string; name: string } | undefined
let projectionOrientationChanged = false

function getOrientationForScreen(
  screenName: string,
  lockLandscape: boolean
): ('portrait' | 'landscape')[] {
  if (screenName === COMPONENT_IDS.visualizer || screenName === screenNames.VISUALIZER_SCREEN) {
    return ['landscape']
  }
  return lockLandscape ? ['landscape'] : ['portrait', 'landscape']
}

function syncScreenOrientation(screen: { id: string; name: string }, lock: boolean) {
  Navigation.mergeOptions(screen.id, {
    layout: { orientation: getOrientationForScreen(screen.name, lock) },
  })
}

function applyOrientationToAll(): void {
  const lock = isLandscapeLocked()
  Navigation.setDefaultOptions({
    layout: {
      orientation: getOrientationForScreen('__default__', lock),
    },
  })
  const components = commonState.componentIds
  for (const item of components) syncScreenOrientation(item, lock)
  const activeScreen = displayedScreen
  if (
    projectionOrientationChanged &&
    activeScreen &&
    !components.some((item) => item.id === activeScreen.id)
  ) {
    syncScreenOrientation(activeScreen, lock)
  }
}

export function applyCarWithOrientation(): void {
  projectionOrientationChanged = true
  applyOrientationToAll()
}

const init = (callback: () => void | Promise<void>) => {
  void initLogFilter()

  // Register all screens on launch
  registerScreens()

  if (unRegisterEvent) unRegisterEvent.remove()
  appearanceListener?.remove()
  displayedScreen = undefined

  commonActions.resetComponentIds()
  applyOrientationToAll()
  unRegisterEvent = Navigation.events().registerScreenPoppedListener(({ componentId }) => {
    commonActions.removeComponentId(componentId)
    if (displayedScreen?.id === componentId) displayedScreen = undefined
  })
  appearanceListener = Navigation.events().registerComponentDidAppearListener(
    ({ componentId, componentName, componentType }) => {
      if (componentType !== 'Component') return
      displayedScreen = { id: componentId, name: componentName }
      if (projectionOrientationChanged) syncScreenOrientation(displayedScreen, isLandscapeLocked())
    }
  )
  onAppLaunched(() => {
    console.log('Register app launched listener')
    void callback()
  })
}

export * from './utils'
export * from './event'
export * from './hooks'

export { init, screenNames, navigations, applyOrientationToAll }
