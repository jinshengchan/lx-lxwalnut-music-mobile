import { createContext } from 'react'
import { StyleSheet, View, type ViewProps } from 'react-native'
import Animated, { useAnimatedStyle, withSpring, withTiming } from 'react-native-reanimated'
import { isLyricBlockStyle, lyricRowPose, type LyricStyle } from '../lyricStyles'
import { isLyricSceneStyle } from '../lyricScenes'

export const LyricMotionContext = createContext(false)

interface Props extends ViewProps {
  mode: LyricStyle
  active: boolean
  animate: boolean
  hasWordTiming: boolean
  lineNum: number
  color: string
  rowOffset?: number
  compact?: boolean
}

export default function LyricStyleLine({
  children,
  style,
  onLayout,
  mode,
  active,
  animate,
  hasWordTiming,
  lineNum,
  color,
  rowOffset,
  compact,
}: Props) {
  return (
    <View style={style} onLayout={onLayout}>
      {mode === 'standard' ? (
        children
      ) : (
        <StyledLine
          mode={mode}
          active={active}
          animate={animate}
          hasWordTiming={hasWordTiming}
          lineNum={lineNum}
          color={color}
          rowOffset={rowOffset}
          compact={compact}
        >
          {children}
        </StyledLine>
      )}
    </View>
  )
}

function StyledLine({
  children,
  mode,
  active,
  animate,
  hasWordTiming,
  lineNum,
  color,
  rowOffset = 0,
  compact = false,
}: Props) {
  const pose = lyricRowPose(mode, rowOffset, compact)
  const animateWholeLine = !hasWordTiming && isLyricBlockStyle(mode)
  const opacity = !active && (isLyricSceneStyle(mode) || animateWholeLine || mode === 'kinetic') ? 0.68 :
    mode === 'monet' && !active ? 0.48 : pose.opacity
  const lift = active && ((mode === 'flow' && !hasWordTiming) || animateWholeLine ||
    mode === 'fume' || mode === 'kinetic') ? -3 : pose.y
  const scale = mode === 'cappella' && !active ? 0.97 : pose.scale
  const rotation = `${pose.rotation}deg`
  const spring = mode === 'claddagh'
  const style = useAnimatedStyle(() => ({
    opacity: animate ? withTiming(opacity, { duration: 200 }) : opacity,
    transform: [
      { translateX: animate ? withTiming(pose.x, { duration: 180 }) : 0 },
      {
        translateY: !animate ? 0 : spring
          ? withSpring(lift, { stiffness: 230, damping: 22, overshootClamping: true })
          : withTiming(lift, { duration: 180 }),
      },
      { scale: animate ? withTiming(scale, { duration: 180 }) : 1 },
      { rotate: animate ? withTiming(rotation, { duration: 180 }) : '0deg' },
    ],
  }))

  return (
    <Animated.View style={style}>
      {mode === 'cappella' ? (
        <View
          style={[
            styles.bubble,
            lineNum % 2 === 0 ? styles.left : styles.right,
            { backgroundColor: color, opacity: active ? 1 : 0.72 },
          ]}
        >
          {children}
        </View>
      ) : (
        children
      )}
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  bubble: {
    maxWidth: '88%',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 16,
  },
  left: { alignSelf: 'flex-start', borderBottomLeftRadius: 4 },
  right: { alignSelf: 'flex-end', borderBottomRightRadius: 4 },
})
