import { applyOrientationToAll } from '@/navigation'
import { initCarModeWatch } from '@/utils/landscape'
import { getUiMode } from '@/utils/nativeModules/utils'
import { initCarWithProjection } from '@/core/carWithProjection'

export default async () => {
  try {
    const mode = await getUiMode()
    // UI_MODE_TYPE_CAR = 3
    global.lx.isCarMode = mode === 3
  } catch (err) {
    global.lx.isCarMode = false
  }
  await initCarModeWatch(applyOrientationToAll)
  await initCarWithProjection(applyOrientationToAll)
}
