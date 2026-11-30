import { memo, useCallback, useMemo, useState, type ReactNode } from 'react'
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native'
import { Canvas, Circle, Group, Line as SkiaLine, Path, RoundedRect } from '@shopify/react-native-skia'
import { useDerivedValue } from 'react-native-reanimated'
import { getCurrentPositionMsShared } from '@/core/player/lyricClock'
import { isCurrentWordLyricForced, type Line, type Word } from '@/plugins/lyric'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import type { LyricStyle } from '../lyricStyles'
import {
  buildLyricScene,
  getLyricSceneFrame,
  makeLyricSceneCue,
  isLyricSceneStyle,
  type LyricSceneCue,
  type LyricSceneStyle,
  type SceneMark,
} from '../lyricScenes'

interface Props {
  mode: LyricStyle
  visible: boolean
  animate: boolean
  lineIndex: number
  line: Line | undefined
  nextLineTime: number | undefined
  words: Word[] | null
}

export default memo(function LyricSceneLayer({ mode, visible, line, ...props }: Props) {
  if (!visible || !isLyricSceneStyle(mode) || !line?.text.trim()) return null
  return <LyricScene mode={mode} line={line} {...props} />
})

function LyricScene({
  mode,
  animate,
  lineIndex,
  line,
  nextLineTime,
  words,
}: Omit<Props, 'visible' | 'mode' | 'line'> & { mode: LyricSceneStyle; line: Line }) {
  const theme = useTheme()
  const enableWordTiming = useSettingValue('player.isEnableWordByWordLyric')
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 })
  const onLayout = useCallback(({ nativeEvent }: LayoutChangeEvent) => {
    const { width, height } = nativeEvent.layout
    setSize((previous) => previous.width === width && previous.height === height
      ? previous
      : { width, height }
    )
  }, [])
  const start = line.time
  const timedWords = (mode === 'hanabi' || mode === 'lumiere') &&
    (enableWordTiming || isCurrentWordLyricForced()) ? words : null
  const cue = useMemo(
    () => makeLyricSceneCue(lineIndex, start, nextLineTime, timedWords),
    [lineIndex, start, nextLineTime, timedWords]
  )

  const scene = useMemo(() => width > 0 && height > 0
    ? buildLyricScene(mode, width, height, lineIndex)
    : null, [mode, width, height, lineIndex])
  const colors = {
    main: theme['c-primary'],
    alternate: theme['c-primary-alpha-600'],
    light: theme['c-font'],
  }
  const origin = { x: width / 2, y: height / 2 }
  const still = animate ? null : getLyricSceneFrame(mode, start + 120, cue)

  return (
    <View
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      onLayout={onLayout}
      style={StyleSheet.absoluteFill}
    >
      {scene ? (
        <Canvas pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Marks marks={scene.back} colors={colors} />
          {still ? (
            <Group origin={origin} opacity={still.opacity} transform={sceneTransform(still)}>
              <Marks marks={scene.front} colors={colors} />
            </Group>
          ) : (
            <MovingScene mode={mode} origin={origin} cue={cue}>
              <Marks marks={scene.front} colors={colors} />
            </MovingScene>
          )}
        </Canvas>
      ) : null}
    </View>
  )
}

const sceneTransform = (frame: ReturnType<typeof getLyricSceneFrame>) => {
  'worklet'
  return [
    { translateX: frame.x },
    { translateY: frame.y },
    { scale: frame.scale },
    { rotate: frame.rotation },
  ]
}

function MovingScene({
  mode,
  origin,
  cue,
  children,
}: {
  mode: LyricSceneStyle
  origin: { x: number; y: number }
  cue: LyricSceneCue
  children: ReactNode
}) {
  const clock = getCurrentPositionMsShared()
  // Only the decorative canvas is capped at 30 Hz. Lyric highlighting keeps its own clock.
  const tick = useDerivedValue(() => Math.floor((clock.value - cue.start) * 0.03))
  const frame = useDerivedValue(() => getLyricSceneFrame(mode, cue.start + tick.value / 0.03, cue))
  const transform = useDerivedValue(() => sceneTransform(frame.value))
  const opacity = useDerivedValue(() => frame.value.opacity)
  return (
    <Group origin={origin} transform={transform} opacity={opacity}>
      {children}
    </Group>
  )
}

function Marks({
  marks,
  colors,
}: {
  marks: SceneMark[]
  colors: Record<SceneMark['tone'], string>
}) {
  return marks.map((mark, index) => {
    const color = colors[mark.tone]
    const opacity = mark.opacity
    switch (mark.kind) {
      case 'box':
        return (
          <RoundedRect
            key={index}
            x={mark.x}
            y={mark.y}
            width={mark.width}
            height={mark.height}
            r={mark.radius}
            color={color}
            opacity={opacity}
          />
        )
      case 'dot':
        return <Circle key={index} cx={mark.x} cy={mark.y} r={mark.radius} color={color} opacity={opacity} />
      case 'ring':
        return (
          <Circle
            key={index}
            cx={mark.x}
            cy={mark.y}
            r={mark.radius}
            color={color}
            opacity={opacity}
            style="stroke"
            strokeWidth={mark.stroke}
          />
        )
      case 'line':
        return (
          <SkiaLine
            key={index}
            p1={{ x: mark.x, y: mark.y }}
            p2={{ x: mark.toX, y: mark.toY }}
            color={color}
            opacity={opacity}
            strokeWidth={mark.stroke}
          />
        )
      case 'polygon':
        return <Path key={index} path={mark.path} color={color} opacity={opacity} />
    }
  })
}
