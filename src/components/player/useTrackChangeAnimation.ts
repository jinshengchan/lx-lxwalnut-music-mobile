import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Animated } from 'react-native'
import { useInteractionMotion } from '@/utils/useMotion'

// 2026-12-03: ported from Q-music. On track change the content briefly fades in with a
// small upward shift; first mount and disabled motion render directly.
export const useTrackChangeAnimation = (
  trackKey: string | number | null | undefined,
  offset = 6
) => {
  const motion = useInteractionMotion()
  const [progress] = useState(() => new Animated.Value(1))
  const lastKey = useRef(trackKey)

  useLayoutEffect(() => {
    const changed = lastKey.current !== trackKey
    lastKey.current = trackKey
    if (!motion || !trackKey) {
      progress.setValue(1)
      return
    }
    if (!changed) return
    progress.setValue(0)
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: 240,
      useNativeDriver: true,
    })
    animation.start()
    return () => animation.stop()
  }, [motion, progress, trackKey])

  return useMemo(
    () => ({
      opacity: progress,
      transform: [
        {
          translateY: progress.interpolate({
            inputRange: [0, 1],
            outputRange: [offset, 0],
          }),
        },
      ],
    }),
    [offset, progress]
  )
}
