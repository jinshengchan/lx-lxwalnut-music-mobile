import { useMemo, useRef, type ReactNode } from 'react'
import { StyleSheet, View, type LayoutChangeEvent, type TextStyle } from 'react-native'
import { Canvas, RoundedRect, type SkRect, type SkRRect } from '@shopify/react-native-skia'
import Animated, {
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated'
import Text from '@/components/common/Text'
import type { Word } from '@/plugins/lyric'
import { getCurrentPositionMsShared } from '@/core/player/lyricClock'
import { makeLyricBlocks, type LyricBlock } from '../lyricStyles'

interface BlockAppearance {
  mode: 'cadenza' | 'fume' | 'prompt'
  color: string
  accent: string
  size: number
  lineHeight: number
  fontWeight: TextStyle['fontWeight']
}

interface Props extends BlockAppearance {
  text: string
  words: Word[] | null
  lineTime: number
  textAlign: 'left' | 'center' | 'right'
  animate: boolean
}

const emptyRect = { x: 0, y: 0, width: 0, height: 0 }

export default function LyricTextBlocks({
  text,
  words,
  lineTime,
  textAlign,
  animate,
  ...appearance
}: Props) {
  const blocks = useMemo(() => makeLyricBlocks(text, words, lineTime), [text, words, lineTime])
  const justifyContent =
    textAlign === 'left' ? 'flex-start' : textAlign === 'right' ? 'flex-end' : 'center'

  return (
    <View style={[styles.wrap, { justifyContent }]}>
      {animate && blocks[0]?.startMs != null ? (
        <TimedBlocks blocks={blocks} appearance={appearance} />
      ) : (
        blocks.map((block, index) => (
          <BlockFrame
            key={index}
            appearance={appearance}
            float={animate && appearance.mode === 'fume' ? (index % 2 ? 2 : -2) : 0}
          >
            <BlockText text={block.text} appearance={appearance} />
          </BlockFrame>
        ))
      )}
    </View>
  )
}

function TimedBlocks({
  blocks,
  appearance,
}: {
  blocks: LyricBlock[]
  appearance: BlockAppearance
}) {
  const position = getCurrentPositionMsShared()
  const focus = useDerivedValue(() => {
    const time = position.value
    for (let i = blocks.length - 1; i >= 0; i--) {
      const { startMs, endMs } = blocks[i]
      if (startMs != null && endMs != null && startMs <= time && time < endMs) return i
    }
    return -1
  })
  const layouts = useRef<SkRect[]>([])
  const rects = useSharedValue<SkRect[]>([])
  const rect = useDerivedValue<SkRRect>(() => ({
    rect: rects.value[focus.value] ?? emptyRect,
    rx: 7,
    ry: 7,
  }))
  const highlight = appearance.mode === 'cadenza'

  const setRect = (index: number, { nativeEvent }: LayoutChangeEvent) => {
    const next = layouts.current.slice()
    next[index] = nativeEvent.layout
    layouts.current = next
    rects.value = next
  }

  return (
    <>
      {highlight ? (
        <Canvas pointerEvents="none" style={StyleSheet.absoluteFill}>
          <RoundedRect rect={rect} color={appearance.accent} />
        </Canvas>
      ) : null}
      {blocks.map((block, index) => (
        <BlockFrame
          key={index}
          appearance={appearance}
          onLayout={highlight ? (event) => setRect(index, event) : undefined}
        >
          <TimedBlock text={block.text} focus={focus} index={index} appearance={appearance} />
        </BlockFrame>
      ))}
    </>
  )
}

function TimedBlock({
  text,
  focus,
  index,
  appearance,
}: {
  text: string
  focus: SharedValue<number>
  index: number
  appearance: BlockAppearance
}) {
  const floating = appearance.mode === 'fume'
  const motion = useAnimatedStyle(() => {
    const active = focus.value === index
    const offset = floating ? (index % 2 === 0 ? -2 : 2) : 0
    return {
      opacity: withTiming(
        active || focus.value < 0 ? 1 : appearance.mode === 'prompt' ? 0.45 : 0.68,
        { duration: 160 }
      ),
      transform: [
        { translateY: withTiming(offset + (active ? (floating ? -5 : -2) : 0), { duration: 180 }) },
        { scale: withTiming(active && floating ? 1.06 : 1, { duration: 180 }) },
      ],
    }
  })
  return (
    <Animated.View style={motion}>
      <BlockText text={text} appearance={appearance} />
    </Animated.View>
  )
}

function BlockFrame({
  children,
  appearance,
  float = 0,
  onLayout,
}: {
  children: ReactNode
  appearance: BlockAppearance
  float?: number
  onLayout?: (event: LayoutChangeEvent) => void
}) {
  return (
    <View
      onLayout={onLayout}
      style={[
        styles.block,
        appearance.mode !== 'fume' && [styles.outline, { borderColor: appearance.accent }],
        float !== 0 && { transform: [{ translateY: float }] },
      ]}
    >
      {children}
    </View>
  )
}

function BlockText({ text, appearance }: { text: string; appearance: BlockAppearance }) {
  const { mode, color, accent, size, lineHeight, fontWeight } = appearance
  return (
    <Text
      size={size}
      color={color}
      textBreakStrategy="simple"
      style={[
        { lineHeight, fontWeight },
        mode === 'fume' && { textShadowColor: accent, textShadowRadius: 5 },
      ]}
    >
      {text}
    </Text>
  )
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  outline: {
    borderRadius: 7,
    borderWidth: StyleSheet.hairlineWidth,
  },
  block: {
    flexShrink: 1,
    maxWidth: '100%',
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
})
