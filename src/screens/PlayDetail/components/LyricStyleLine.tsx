import { createContext } from 'react'
import { StyleSheet, View, type ViewProps } from 'react-native'
import Animated, { useAnimatedStyle, withTiming } from 'react-native-reanimated'
import type { LyricStyle } from '../lyricStyles'

export const LyricMotionContext = createContext(false)

interface Props extends ViewProps {
  mode: LyricStyle
  active: boolean
  animate: boolean
  hasWordTiming: boolean
  lineNum: number
  color: string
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
}: Props) {
  const opacity = mode === 'monet' && !active ? 0.48 : 1
  const lift = mode === 'flow' && active && !hasWordTiming ? -3 : 0
  const scale = mode === 'cappella' && !active ? 0.97 : 1
  const style = useAnimatedStyle(() => ({
    opacity: animate ? withTiming(opacity, { duration: 200 }) : opacity,
    transform: [
      { translateY: animate ? withTiming(lift, { duration: 180 }) : 0 },
      { scale: animate ? withTiming(scale, { duration: 180 }) : 1 },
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
