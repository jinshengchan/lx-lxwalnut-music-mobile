import { memo, useMemo, useEffect, useLayoutEffect, useRef, useCallback, useContext, useState } from 'react'
import {
  View,
  FlatList,
  type FlatListProps,
  type NativeSyntheticEvent,
  type NativeScrollEvent,
  type LayoutChangeEvent,
  TouchableOpacity,
  PanResponder,
} from 'react-native'
import {
  type Line,
  type WordLines,
  getLyricSeekTime,
  isCurrentWordLyricForced,
  useLrcPlay,
  useLrcSet,
  useLrcWordSet,
} from '@/plugins/lyric'
import { createStyle } from '@/utils/tools'
import { updateSetting } from '@/core/common'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { usePlayDetailProfileValue } from '../usePlayDetailProfileValue'
import { AnimatedColorText } from '@/components/common/Text'
import { setSpText } from '@/utils/pixelRatio'
import settingState from '@/store/setting/state'
import playerState from '@/store/player/state'
import PlayLine, { type PlayLineType } from '../components/PlayLine'
import LyricWord from '../components/LyricWord'
import LyricStyleLine, { LyricMotionContext } from '../components/LyricStyleLine'
import {
  getLyricRowLayout, getLyricScrollAnchor, isCappellaMessageVisible, isLyricBlockStyle,
  lyricRowOffset, resolveLyricStyle, shouldUseLyricPv, type LyricStyle,
} from '../lyricStyles'
import LyricTextBlocks from '../components/LyricTextBlocks'
import LyricSceneLayer from '../components/LyricSceneLayer'
import LyricPvPane from '../components/LyricPvPane'
import useCappellaLineIndex from '../useCappellaLineIndex'
import { useReducedMotion } from 'react-native-reanimated'
import useLyricColors, { type LyricColors } from '@/utils/hooks/useLyricColors'
import usePageScale from './usePageScale'

type FlatListType = FlatListProps<Line>

interface LineProps {
  line: Line
  lineNum: number
  activeLine: number
  wordLines: WordLines
  nextLineTime: number
  onLayout: (lineNum: number, height: number, width: number) => void
  onPress: (index: number) => void
  lyricColors?: LyricColors | null
  lyricStyle: LyricStyle
  rowOffset: number
  lyricVisible: boolean
  animateLyric: boolean
}
const LrcLine = memo(
  ({
    line,
    lineNum,
    activeLine,
    wordLines,
    nextLineTime,
    onLayout,
    onPress,
    lyricColors,
    lyricStyle,
    rowOffset,
    lyricVisible,
    animateLyric,
  }: LineProps) => {
    const theme = useTheme()
    const lrcFontSize = usePlayDetailProfileValue('playDetail.horizontal.style.lrcFontSize')
    const preferredTextAlign = usePlayDetailProfileValue('playDetail.style.align')
    const textAlign = (lyricStyle === 'monet' && preferredTextAlign === 'center') || lyricStyle === 'cappella'
      ? 'left' : preferredTextAlign
    const { k, s } = usePageScale()
    const isActive = activeLine == lineNum
    const isPlayed = lineNum < activeLine
    const messageVisible = isCappellaMessageVisible(lyricStyle, rowOffset)
    const renderActive = isActive && (lyricStyle === 'standard' || lyricVisible)
    const animateActive = renderActive && (lyricStyle === 'standard' || animateLyric)
    const staticActive = renderActive && !animateActive
    const size = lrcFontSize / 10
    const lineHeight = setSpText(size) * 1.3

    const colors = useMemo(() => {
      if (lyricColors) {
        return isActive
          ? ([lyricColors.active, lyricColors.activeTranslation, 1] as const)
          : ([lyricColors.inactive, lyricColors.inactiveTranslation, 1] as const)
      }
      return isActive
        ? ([theme['c-primary'], theme['c-primary-alpha-200'], 1] as const)
        : ([theme['c-350'], theme['c-300'], 0.8] as const)
    }, [isActive, theme, lyricColors])

    const isWordLyricEnabled = useSettingValue('player.isEnableWordByWordLyric')
    const shouldShowWordLyric = isWordLyricEnabled || isCurrentWordLyricForced()
    const hasWordData = shouldShowWordLyric && !!wordLines[lineNum]?.length
    const isLyricBold = useSettingValue('player.isLyricBold')
    const activeOnlyWeight = isLyricBold || (isActive && !hasWordData) ? 'bold' : 'normal'
    const playedWeight = isLyricBold || ((isPlayed || isActive) && !hasWordData) ? 'bold' : 'normal'
    const wordPlayedColor = colors[0]
    const wordUnplayedColor = lyricStyle === 'cappella' && !isActive
      ? colors[0] : lyricColors?.wordUnplayed ?? theme['c-350']
    const mainWords = wordLines[lineNum]
    const wordTotal = mainWords?.length
      ? mainWords[mainWords.length - 1].startTime + mainWords[mainWords.length - 1].time
      : 4000
    const lineTotal = Math.min(wordTotal, nextLineTime - line.time)

    const handleLayout = ({ nativeEvent }: LayoutChangeEvent) => {
      onLayout(lineNum, nativeEvent.layout.height, nativeEvent.layout.width)
    }
    const handlePress = useCallback(() => {
      onPress(lineNum)
    }, [onPress, lineNum])
    return (
      <TouchableOpacity
        activeOpacity={0.7}
        disabled={!messageVisible}
        accessibilityElementsHidden={!messageVisible}
        importantForAccessibility={messageVisible ? 'auto' : 'no-hide-descendants'}
        onPress={handlePress}
      >
        <LyricStyleLine
          mode={lyricStyle}
          active={renderActive}
          animate={animateLyric}
          hasWordTiming={hasWordData}
          lineNum={lineNum}
          lineTime={line.time}
          rowOffset={rowOffset}
          compact={k < 0.85 || line.text.length > 24}
          color={theme['c-primary-alpha-100']}
          style={{
            ...styles.line,
            paddingTop: s(10),
            paddingBottom: s(10),
            paddingLeft: s(20),
            paddingRight: s(20),
          }}
          onLayout={handleLayout}
        >
          {isLyricBlockStyle(lyricStyle, line.text) && line.text.trim() ? (
            <LyricTextBlocks
              mode={lyricStyle}
              text={line.text}
              words={shouldShowWordLyric ? mainWords : null}
              lineTime={line.time}
              textAlign={textAlign}
              animate={renderActive && animateLyric}
              color={wordPlayedColor}
              accent={theme['c-primary-alpha-200']}
              size={size}
              lineHeight={lineHeight}
              fontWeight={playedWeight}
            />
          ) : shouldShowWordLyric && wordLines[lineNum]?.length ? (
            <LyricWord
              text={line.text}
              words={wordLines[lineNum]}
              lineTime={line.time}
              total={lineTotal > 0 ? lineTotal : 4000}
              unplayedColor={staticActive ? wordPlayedColor : wordUnplayedColor}
              playedColor={wordPlayedColor}
              isActive={animateActive}
              emphasizeWord={lyricStyle === 'flow' && animateLyric}
              size={size}
              textAlign={textAlign}
              fontWeight={activeOnlyWeight}
              lineHeight={lineHeight}
              rowLabel={`横屏主行${lineNum}`}
            />
          ) : (
            <AnimatedColorText
              style={{
                ...styles.lineText,
                textAlign,
                lineHeight,
                fontWeight: playedWeight,
                ...(lyricStyle === 'flow' && animateLyric && isActive
                  ? { textShadowColor: wordPlayedColor, textShadowRadius: 4 }
                  : null),
              }}
              textBreakStrategy="simple"
              color={colors[0]}
              opacity={colors[2]}
              size={size}
              animate={animateActive}
            >
              {line.text}
            </AnimatedColorText>
          )}
          {line.extendedLyrics.map((lrc, index) =>
            isWordLyricEnabled && wordLines[lineNum]?.length ? (
              <LyricWord
                key={index}
                text={lrc}
                words={wordLines[lineNum]}
                lineTime={line.time}
                total={lineTotal > 0 ? lineTotal : 4000}
                unplayedColor={staticActive ? colors[1] : wordUnplayedColor}
                playedColor={colors[1]}
                isActive={animateActive}
                size={size * 0.8}
                textAlign={textAlign}
                fontWeight={activeOnlyWeight}
                lineHeight={lineHeight * 0.8}
                rowLabel={`横屏翻译${lineNum}`}
              />
            ) : (
              <AnimatedColorText
                key={index}
                style={{
                  ...styles.lineTranslationText,
                  textAlign,
                  paddingTop: s(5),
                  lineHeight: lineHeight * 0.8,
                  fontWeight: activeOnlyWeight,
                }}
                textBreakStrategy="simple"
                color={colors[1]}
                opacity={colors[2]}
                size={size * 0.8}
                animate={animateActive}
              >
                {lrc}
              </AnimatedColorText>
            )
          )}
        </LyricStyleLine>
      </TouchableOpacity>
    )
  },
  (prevProps, nextProps) => {
    return (
      prevProps.line === nextProps.line &&
      prevProps.wordLines === nextProps.wordLines &&
      prevProps.nextLineTime === nextProps.nextLineTime &&
      prevProps.activeLine != nextProps.lineNum &&
      nextProps.activeLine != nextProps.lineNum &&
      prevProps.onPress === nextProps.onPress &&
      prevProps.lyricColors === nextProps.lyricColors &&
      prevProps.lyricStyle === nextProps.lyricStyle &&
      prevProps.rowOffset === nextProps.rowOffset &&
      prevProps.lyricVisible === nextProps.lyricVisible &&
      prevProps.animateLyric === nextProps.animateLyric
    )
  }
)
const EST_LINE_HEIGHT = 80
const recomputeLyricPrefix = (infos: {
  spaceHeight: number
  lineHeights: number[]
  prefixOffsets: number[]
}) => {
  const prefix = new Array(infos.lineHeights.length)
  let off = infos.spaceHeight
  for (let i = 0; i < infos.lineHeights.length; i++) {
    prefix[i] = off
    off += infos.lineHeights[i] ?? EST_LINE_HEIGHT
  }
  infos.prefixOffsets = prefix
}

const wait = async () => new Promise((resolve) => setTimeout(resolve, 100))

export default () => {
  const lyricVisible = useContext(LyricMotionContext)
  const reduceMotion = useReducedMotion()
  const animateLyric = lyricVisible && !reduceMotion
  const [pvShown, setPvShown] = useState(false)
  const animateNativeLyric = animateLyric && !pvShown
  const lyricStyle = resolveLyricStyle(useSettingValue('playDetail.lyricStyle'))
  const lineLayout = getLyricRowLayout(lyricStyle)
  const scrollAnchor = getLyricScrollAnchor(lyricStyle)
  const previousLayout = useRef({ lineLayout, scrollAnchor })
  const lyricLines = useLrcSet()
  const wordLines = useLrcWordSet()
  const { line: parserLine } = useLrcPlay()
  const line = useCappellaLineIndex(lyricStyle, parserLine, lyricLines[0]?.time, lyricVisible)
  const lyricColors = useLyricColors()
  const flatListRef = useRef<FlatList>(null)
  const playLineRef = useRef<PlayLineType>(null)
  const isPauseScrollRef = useRef(true)
  const scrollTimoutRef = useRef<NodeJS.Timeout | null>(null)
  const delayScrollTimeout = useRef<NodeJS.Timeout | null>(null)
  const lineRef = useRef({ line: 0, prevLine: 0 })
  const isFirstSetLrc = useRef(true)
  const scrollInfoRef = useRef<NativeSyntheticEvent<NativeScrollEvent>['nativeEvent'] | null>(null)
  const listLayoutInfoRef = useRef<{
    spaceHeight: number
    lineHeights: number[]
    prefixOffsets: number[]
  }>({
    spaceHeight: 0,
    lineHeights: [],
    prefixOffsets: [],
  })
  const scrollCancelRef = useRef<(() => void) | null>(null)
  const isShowLyricProgressSetting = usePlayDetailProfileValue(
    'playDetail.isShowLyricProgressSetting'
  )

  const initialDistanceRef = useRef(0)
  const lastDistanceRef = useRef(0)
  const initialFontSizeRef = useRef(0)

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: (evt) => evt.nativeEvent.touches.length === 2,
        onMoveShouldSetPanResponder: (evt) => evt.nativeEvent.touches.length === 2,
        onPanResponderGrant: (evt) => {
          if (evt.nativeEvent.touches.length === 2) {
            const dx = evt.nativeEvent.touches[0].pageX - evt.nativeEvent.touches[1].pageX
            const dy = evt.nativeEvent.touches[0].pageY - evt.nativeEvent.touches[1].pageY
            initialDistanceRef.current = Math.sqrt(dx * dx + dy * dy)
            lastDistanceRef.current = initialDistanceRef.current
            initialFontSizeRef.current =
              settingState.setting['playDetail.horizontal.style.lrcFontSize']
          }
        },
        onPanResponderMove: (evt) => {
          if (evt.nativeEvent.touches.length === 2 && initialDistanceRef.current > 0) {
            const dx = evt.nativeEvent.touches[0].pageX - evt.nativeEvent.touches[1].pageX
            const dy = evt.nativeEvent.touches[0].pageY - evt.nativeEvent.touches[1].pageY
            const distance = Math.sqrt(dx * dx + dy * dy)
            if (!Number.isFinite(distance)) return
            lastDistanceRef.current = distance

            const scale = distance / initialDistanceRef.current
            let newSize = Math.round((initialFontSizeRef.current * scale) / 2) * 2
            newSize = Math.max(100, Math.min(newSize, 300))
          }
        },
        onPanResponderRelease: () => {
          if (initialDistanceRef.current > 0 && Number.isFinite(lastDistanceRef.current)) {
            const distance = lastDistanceRef.current
            const scale = distance / initialDistanceRef.current
            let newSize = Math.round((initialFontSizeRef.current * scale) / 2) * 2
            newSize = Math.max(100, Math.min(newSize, 300))
            if (
              Number.isFinite(newSize) &&
              settingState.setting['playDetail.horizontal.style.lrcFontSize'] !== newSize
            ) {
              updateSetting({ 'playDetail.horizontal.style.lrcFontSize': newSize })
            }
          }
          initialDistanceRef.current = 0
          lastDistanceRef.current = 0
        },
        onPanResponderTerminate: () => {
          initialDistanceRef.current = 0
          lastDistanceRef.current = 0
        },
      }),
    []
  )

  const scrollToLyricIndex = useCallback((index: number, animated: boolean) => {
    if (index < 0) return
    if (!flatListRef.current) return
    try {
      flatListRef.current.scrollToIndex({
        index,
        animated,
        viewPosition: scrollAnchor,
      })
    } catch {}
  }, [scrollAnchor])

  const handleScrollToActive = useCallback((index = lineRef.current.line, animated = true) => {
    scrollToLyricIndex(index, animated && (lyricStyle === 'standard' || animateNativeLyric))
  }, [scrollToLyricIndex, lyricStyle, animateNativeLyric])

  const handleScroll = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollInfoRef.current = nativeEvent
    if (isPauseScrollRef.current) {
      playLineRef.current?.updateScrollInfo(nativeEvent)
    }
  }
  const handleScrollBeginDrag = () => {
    isPauseScrollRef.current = true
    playLineRef.current?.setVisible(true)
    if (delayScrollTimeout.current) {
      clearTimeout(delayScrollTimeout.current)
      delayScrollTimeout.current = null
    }
    if (scrollTimoutRef.current) {
      clearTimeout(scrollTimoutRef.current)
      scrollTimoutRef.current = null
    }
    if (scrollCancelRef.current) {
      scrollCancelRef.current()
      scrollCancelRef.current = null
    }
  }

  const onScrollEndDrag = () => {
    if (!isPauseScrollRef.current) return
    if (scrollTimoutRef.current) clearTimeout(scrollTimoutRef.current)
    scrollTimoutRef.current = setTimeout(() => {
      playLineRef.current?.setVisible(false)
      scrollTimoutRef.current = null
      isPauseScrollRef.current = false
      if (!playerState.isPlay) return
      handleScrollToActive()
    }, 3000)
  }

  useEffect(() => {
    return () => {
      if (delayScrollTimeout.current) {
        clearTimeout(delayScrollTimeout.current)
        delayScrollTimeout.current = null
      }
      if (scrollTimoutRef.current) {
        clearTimeout(scrollTimoutRef.current)
        scrollTimoutRef.current = null
      }
    }
  }, [])

  useEffect(() => {
    // linesRef.current = lyricLines
    listLayoutInfoRef.current.lineHeights = []
    lineRef.current.prevLine = 0
    lineRef.current.line = 0
    if (!flatListRef.current) return
    flatListRef.current.scrollToOffset({
      offset: 0,
      animated: false,
    })
    if (!lyricLines.length) return
    playLineRef.current?.updateLyricLines(lyricLines)
    requestAnimationFrame(() => {
      if (isFirstSetLrc.current) {
        isFirstSetLrc.current = false
        setTimeout(() => {
          isPauseScrollRef.current = false
          handleScrollToActive()
        }, 100)
      } else {
        if (delayScrollTimeout.current) clearTimeout(delayScrollTimeout.current)
        delayScrollTimeout.current = setTimeout(() => {
          handleScrollToActive(0)
        }, 100)
      }
    })
  }, [lyricLines])

  useLayoutEffect(() => {
    const geometryChanged = previousLayout.current.lineLayout !== lineLayout
    if (!geometryChanged && previousLayout.current.scrollAnchor === scrollAnchor) return
    previousLayout.current = { lineLayout, scrollAnchor }
    if (geometryChanged) {
      const infos = listLayoutInfoRef.current
      infos.lineHeights = []
      recomputeLyricPrefix(infos)
    }
    if (!lyricVisible || isPauseScrollRef.current) return
    const frame = requestAnimationFrame(() => scrollToLyricIndex(lineRef.current.line, false))
    return () => cancelAnimationFrame(frame)
  }, [lineLayout, scrollAnchor, lyricVisible, scrollToLyricIndex])

  useEffect(() => {
    if (line < 0) return
    lineRef.current.prevLine = lineRef.current.line
    lineRef.current.line = line
    if (!flatListRef.current || isPauseScrollRef.current) return

    const isSequential = line - lineRef.current.prevLine === 1
    handleScrollToActive(line, isSequential || lyricStyle === 'standard' || shouldUseLyricPv(lyricStyle))
  }, [line])

  useEffect(() => {
    requestAnimationFrame(() => {
      playLineRef.current?.updateLayoutInfo(listLayoutInfoRef.current)
      playLineRef.current?.updateLyricLines(lyricLines)
    })
  }, [isShowLyricProgressSetting])

  const handleScrollToIndexFailed: FlatListType['onScrollToIndexFailed'] = (info) => {
    void wait().then(() => {
      handleScrollToActive(info.index)
    })
  }

  const handleLineLayout = useCallback<LineProps['onLayout']>((lineNum, height) => {
    const infos = listLayoutInfoRef.current
    infos.lineHeights[lineNum] = height
    recomputeLyricPrefix(infos)
    playLineRef.current?.updateLayoutInfo(infos)
  }, [])

  const handleSpaceLayout = useCallback(({ nativeEvent }: LayoutChangeEvent) => {
    const infos = listLayoutInfoRef.current
    infos.spaceHeight = nativeEvent.layout.height
    recomputeLyricPrefix(infos)
    playLineRef.current?.updateLayoutInfo(infos)
  }, [])

  const handlePlayLine = useCallback((time: number) => {
    playLineRef.current?.setVisible(false)
    global.app_event.setProgress(getLyricSeekTime(
      time * 1000, settingState.setting['player.playbackRate'] || 1, playerState.progress.maxPlayTime
    ))
  }, [])
  const handleLinePress = useCallback(
    (index: number) => {
      if (!isShowLyricProgressSetting) return
      if (scrollTimoutRef.current) {
        clearTimeout(scrollTimoutRef.current)
        scrollTimoutRef.current = null
      }
      if (scrollCancelRef.current) {
        scrollCancelRef.current()
        scrollCancelRef.current = null
      }
      isPauseScrollRef.current = false
      const line = lyricLines[index]
      if (line) {
        global.app_event.setProgress(getLyricSeekTime(
          line.time, settingState.setting['player.playbackRate'] || 1, playerState.progress.maxPlayTime
        ))
      }

      handleScrollToActive(index)
    },
    [isShowLyricProgressSetting, lyricLines, handleScrollToActive]
  )

  const renderItem: FlatListType['renderItem'] = useCallback(
    ({ item, index }) => {
      return (
        <LrcLine
          line={item}
          lineNum={index}
          activeLine={line}
          wordLines={wordLines}
          nextLineTime={lyricLines[index + 1]?.time ?? Infinity}
          onLayout={handleLineLayout}
          onPress={handleLinePress}
          lyricColors={lyricColors}
          lyricStyle={lyricStyle}
          rowOffset={lyricRowOffset(lyricStyle, index, line)}
          lyricVisible={lyricVisible}
          animateLyric={animateNativeLyric}
        />
      )
    },
    [
      line,
      wordLines,
      lyricLines,
      handleLineLayout,
      handleLinePress,
      lyricColors,
      lyricStyle,
      lyricVisible,
      animateNativeLyric,
    ]
  )
  const getkey: FlatListType['keyExtractor'] = (item, index) => `${index}${item.text}`

  const spaceComponent = useMemo(
    () => <View style={styles.space} onLayout={handleSpaceLayout}></View>,
    [handleSpaceLayout]
  )

  return (
    <View style={styles.container} {...panResponder.panHandlers}>
      <LyricSceneLayer
        mode={lyricStyle}
        visible={lyricVisible && !pvShown}
        animate={animateNativeLyric}
        lineIndex={line}
        line={lyricLines[line]}
        nextLineTime={lyricLines[line + 1]?.time}
        words={wordLines[line] ?? null}
      />
      <FlatList
        data={lyricLines}
        renderItem={renderItem}
        keyExtractor={getkey}
        style={{ flex: 1 }}
        ref={flatListRef}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={spaceComponent}
        ListFooterComponent={spaceComponent}
        onScrollBeginDrag={handleScrollBeginDrag}
        onScrollEndDrag={onScrollEndDrag}
        fadingEdgeLength={100}
        initialNumToRender={12}
        windowSize={8}
        getItemLayout={(_, index) => {
          const infos = listLayoutInfoRef.current
          const offset = infos.prefixOffsets[index] ?? infos.spaceHeight + index * EST_LINE_HEIGHT
          const length = infos.lineHeights[index] ?? EST_LINE_HEIGHT
          return { length, offset, index }
        }}
        onScrollToIndexFailed={handleScrollToIndexFailed}
        onScroll={handleScroll}
      />
      <LyricPvPane enabled={animateLyric} lines={lyricLines} styleId={lyricStyle} onRenderedChange={setPvShown} />
      {isShowLyricProgressSetting ? (
        <PlayLine ref={playLineRef} onPlayLine={handlePlayLine} />
      ) : null}
    </View>
  )
}

const styles = createStyle({
  container: {
    flex: 1,
  },
  space: {
    paddingTop: '100%',
  },
  line: {
    paddingTop: 10,
    paddingBottom: 10,
    paddingLeft: 20,
    paddingRight: 20,
  },
  lineText: {
    textAlign: 'center',
  },
  lineTranslationText: {
    textAlign: 'center',
    paddingTop: 5,
  },
})
