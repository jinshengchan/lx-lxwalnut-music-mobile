import { createContext } from 'react'
import { StyleSheet, View, type ViewProps } from 'react-native'
import Animated, { useAnimatedStyle, withSpring, withTiming } from 'react-native-reanimated'
import Text from '@/components/common/Text'
import { getCurrentPositionMsShared } from '@/core/player/lyricClock'
import { useTheme } from '@/store/theme/hook'
import {
  getCappellaReveal, isCappellaMessageVisible, isLyricBlockStyle, lyricRowPose, type LyricStyle,
} from '../lyricStyles'
import { isLyricSceneStyle } from '../lyricScenes'

export const LyricMotionContext = createContext(false)

interface Props extends ViewProps {
  mode: LyricStyle
  active: boolean
  animate: boolean
  hasWordTiming: boolean
  lineNum: number
  lineTime: number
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
  lineTime,
  color,
  rowOffset = 0,
  compact,
}: Props) {
  const visible = isCappellaMessageVisible(mode, rowOffset)
  return (
    <View
      style={style}
      onLayout={onLayout}
      pointerEvents={visible ? 'auto' : 'none'}
      accessibilityElementsHidden={!visible}
      importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
    >
      {mode === 'standard' ? (
        children
      ) : (
        <StyledLine
          mode={mode}
          active={active}
          animate={animate}
          hasWordTiming={hasWordTiming}
          lineNum={lineNum}
          lineTime={lineTime}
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
  lineTime,
  color,
  rowOffset = 0,
  compact = false,
}: Props) {
  const pose = lyricRowPose(mode, rowOffset, compact)
  const visible = isCappellaMessageVisible(mode, rowOffset)
  const animateWholeLine = !hasWordTiming && isLyricBlockStyle(mode)
  const opacity = !active && (isLyricSceneStyle(mode) || animateWholeLine || mode === 'kinetic') ? 0.68 :
    pose.opacity
  const lift = active && ((mode === 'flow' && !hasWordTiming) || animateWholeLine ||
    mode === 'fume' || mode === 'kinetic') ? -3 : pose.y
  const fromRight = mode === 'cappella' && lineNum % 2 !== 0
  const slide = mode === 'cappella' && !fromRight ? -pose.x : pose.x
  const rotation = `${pose.rotation}deg`
  const spring = mode === 'claddagh'
  const style = useAnimatedStyle(() => ({
    opacity: !visible ? 0 : animate ? withTiming(opacity, { duration: 200 }) : opacity,
    transform: [
      { translateX: animate ? withTiming(slide, { duration: 180 }) : 0 },
      {
        translateY: !animate ? 0 : spring
          ? withSpring(lift, { stiffness: 230, damping: 22, overshootClamping: true })
          : withTiming(lift, { duration: 180 }),
      },
      { scale: animate ? withTiming(pose.scale, { duration: 180 }) : 1 },
      { rotate: animate ? withTiming(rotation, { duration: 180 }) : '0deg' },
    ],
  }))

  return (
    <Animated.View style={style}>
      {mode === 'cappella' ? (
        <CappellaMessage fromRight={fromRight} color={color} active={active} lineTime={lineTime} animate={animate}>
          {children}
        </CappellaMessage>
      ) : (
        children
      )}
    </Animated.View>
  )
}

function CappellaMessage({ children, fromRight, color, active, lineTime, animate }: {
  children: ViewProps['children']
  fromRight: boolean
  color: string
  active: boolean
  lineTime: number
  animate: boolean
}) {
  const theme = useTheme()
  const avatarColor = fromRight ? theme['c-primary-alpha-200'] : theme['c-content-background']
  const position = active && animate ? getCurrentPositionMsShared() : null
  const reveal = useAnimatedStyle(() => ({
    opacity: position ? getCappellaReveal(position.value, lineTime, animate) : 1,
  }))
  return (
    <Animated.View style={[styles.message, fromRight && styles.messageRight, reveal]}>
      <View
        style={[styles.avatar, { backgroundColor: avatarColor, borderColor: color }]}
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
      >
        <Text size={14} color={theme['c-font']}>♪</Text>
      </View>
      <View style={[
        styles.bubble,
        fromRight ? styles.right : styles.left,
        {
          backgroundColor: fromRight ? color : theme['c-content-background'],
          borderColor: active ? theme['c-primary-alpha-200'] : color,
        },
      ]}>
        {children}
      </View>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  message: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  messageRight: { flexDirection: 'row-reverse' },
  avatar: {
    width: 27,
    height: 27,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bubble: {
    flexShrink: 1,
    maxWidth: '82%',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
  left: { borderBottomLeftRadius: 4 },
  right: { borderBottomRightRadius: 4 },
})
