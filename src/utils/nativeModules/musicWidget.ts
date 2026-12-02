import { NativeModules, NativeEventEmitter } from 'react-native'

const { MusicWidgetModule } = NativeModules

const widgetEmitter = new NativeEventEmitter(MusicWidgetModule)

export const hasProgressWidget = (): Promise<boolean> => MusicWidgetModule.hasProgressWidget()
export const updateWidgetProgress = (position: number, duration: number): Promise<boolean> =>
  MusicWidgetModule.updateWidgetProgress(position, duration)
export const onProgressWidgetChanged = (callback: () => void) =>
  widgetEmitter.addListener('widget-progress-instances-changed', callback)

/**
 * Update the home screen widgets (4x1 & 4x2) with current playback info
 */
export const updateWidget = async (
  title: string,
  artist: string,
  album: string,
  isPlaying: boolean,
  artworkUrl?: string,
  position?: number,
  duration?: number
): Promise<void> => {
  return MusicWidgetModule.updateWidget(
    title,
    artist,
    album,
    isPlaying,
    artworkUrl ?? '',
    position ?? 0,
    duration ?? 0
  )
}

/**
 * Listen for widget button press events
 */
export const onWidgetPlayPause = (callback: () => void) => {
  return widgetEmitter.addListener('widget-play-pause', callback)
}

export const onWidgetPrev = (callback: () => void) => {
  return widgetEmitter.addListener('widget-prev', callback)
}

export const onWidgetNext = (callback: () => void) => {
  return widgetEmitter.addListener('widget-next', callback)
}
