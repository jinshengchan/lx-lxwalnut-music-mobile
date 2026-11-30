import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { Platform, StyleSheet, TouchableOpacity, View } from 'react-native'
import { readFileAssets } from 'react-native-fs'
import WebView, { type WebViewMessageEvent } from 'react-native-webview'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import { getLyricOffsetMs, type Line } from '@/plugins/lyric'
import { usePlayMusicInfo } from '@/store/player/hook'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import { useTheme } from '@/store/theme/hook'
import {
  isLyricPvNavigation,
  lyricPvBaseUrl,
  makeLyricPvHtml,
  makeLyricPvLines,
  type LyricPvLine,
} from '../lyricPv'

const TIMEOUT_MS = 8000
const CLOCK_INTERVAL_MS = 200
let localPage: Promise<{ html: string; baseUrl: string }> | undefined

const loadLocalPage = () => {
  localPage ??= (async () => {
    const [engine, host] = await Promise.all([
      readFileAssets('lyric-pv/jizura.js', 'utf8'),
      readFileAssets('lyric-pv/player.js', 'utf8'),
    ])
    return { html: makeLyricPvHtml(engine, host), baseUrl: lyricPvBaseUrl }
  })().catch((error: unknown) => {
    localPage = undefined
    throw error
  })
  return localPage
}

export default memo(function LyricPvPane({
  enabled,
  lines,
}: {
  enabled: boolean
  lines: Line[]
}) {
  if (!enabled || Platform.OS !== 'android') return null
  return <LyricPvSession lines={lines} />
})

function LyricPvSession({ lines }: { lines: Line[] }) {
  const [showList, setShowList] = useState(false)
  const { musicInfo, playbackId } = usePlayMusicInfo()
  const track = musicInfo?.id ?? ''
  const prepared = useMemo(() => makeLyricPvLines(lines), [lines])
  const t = useI18n()
  if (!prepared.length) return null

  if (showList) {
    return <Toggle label={t('play_detail_lyric_style_kinetic')} onPress={() => setShowList(false)} />
  }
  return (
    <LyricPvWebView
      lines={prepared}
      track={track}
      playbackId={playbackId}
      onOpenList={() => setShowList(true)}
    />
  )
}

interface LoadedSong {
  revision: number
  lines: LyricPvLine[]
  playbackId: number
}

const getClock = (time = playerState.progress.nowPlayTime, playing = playerState.isPlay) => {
  const rate = settingState.setting['player.playbackRate'] || 1
  return { time: time + getLyricOffsetMs(rate) / 1000, playing, rate }
}

function LyricPvWebView({
  lines,
  track,
  playbackId,
  onOpenList,
}: {
  lines: LyricPvLine[]
  track: string
  playbackId: number
  onOpenList: () => void
}) {
  const webView = useRef<WebView>(null)
  const pending = useRef<LoadedSong | null>(null)
  const revision = useRef(0)
  const [source, setSource] = useState<Awaited<ReturnType<typeof loadLocalPage>> | null>(null)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [rendered, setRendered] = useState<LoadedSong | null>(null)
  const shown = !failed && rendered?.lines === lines && rendered.playbackId === playbackId
  const t = useI18n()

  useEffect(() => {
    let mounted = true
    void loadLocalPage().then((page) => {
      if (mounted) setSource(page)
    }).catch(() => {
      if (mounted) setFailed(true)
    })
    return () => { mounted = false }
  }, [])

  useEffect(() => {
    if (failed || shown) return
    const timeout = setTimeout(() => setFailed(true), TIMEOUT_MS)
    return () => clearTimeout(timeout)
  }, [failed, shown, source, ready, lines, playbackId])

  useEffect(() => {
    if (!ready || failed || playerState.playMusicInfo.playbackId !== playbackId) return
    const load = { lines, playbackId, revision: ++revision.current }
    pending.current = load
    let seed = 17
    for (let i = 0; i < track.length; i++) seed = Math.imul(seed ^ track.charCodeAt(i), 16777619)
    webView.current?.postMessage(JSON.stringify({
      type: 'load',
      revision: load.revision,
      lines,
      seed: seed >>> 0,
      duration: playerState.progress.maxPlayTime,
      clock: getClock(),
    }))

    let lastSent = -Infinity
    let lastTime = playerState.progress.nowPlayTime
    const publish = (force: boolean, time = playerState.progress.nowPlayTime, playing?: boolean) => {
      if (playerState.playMusicInfo.playbackId !== playbackId) return
      const now = Date.now()
      if (!force && now - lastSent < CLOCK_INTERVAL_MS) return
      lastSent = now
      lastTime = time
      webView.current?.postMessage(JSON.stringify({
        type: 'clock',
        revision: load.revision,
        force,
        ...getClock(time, playing),
      }))
    }
    const onProgress = ({ nowPlayTime }: { nowPlayTime: number }) => {
      if (nowPlayTime !== playerState.progress.nowPlayTime) return
      if (playerState.isPlay) publish(false, nowPlayTime)
      else if (nowPlayTime !== lastTime) publish(true, nowPlayTime)
    }
    const onPlayState = () => publish(true)
    const onPause = () => publish(true, undefined, false)
    const onSeek = (time: number) => {
      if (playerState.isPlay || time !== lastTime) publish(true, time)
    }
    const onSettings = (keys: Array<keyof LX.AppSetting>) => {
      if (keys.includes('player.playbackRate')) publish(true)
    }

    global.state_event.on('playProgressChanged', onProgress)
    global.state_event.on('playStateChanged', onPlayState)
    global.state_event.on('configUpdated', onSettings)
    global.app_event.on('setProgress', onSeek)
    global.app_event.on('pause', onPause)
    global.app_event.on('stop', onPause)
    global.app_event.on('error', onPause)
    return () => {
      pending.current = null
      global.state_event.off('playProgressChanged', onProgress)
      global.state_event.off('playStateChanged', onPlayState)
      global.state_event.off('configUpdated', onSettings)
      global.app_event.off('setProgress', onSeek)
      global.app_event.off('pause', onPause)
      global.app_event.off('stop', onPause)
      global.app_event.off('error', onPause)
    }
  }, [ready, failed, lines, track, playbackId])

  const onMessage = ({ nativeEvent }: WebViewMessageEvent) => {
    const data = nativeEvent.data
    if (data.length > 160) return
    let message: { type?: unknown; revision?: unknown } | null
    try {
      message = JSON.parse(data)
    } catch {
      return
    }
    if (!message) return
    if (message.type === 'ready' && message.revision === 0) {
      setReady(true)
      return
    }
    const load = pending.current
    if (message.type === 'failed' && message.revision === (load?.revision ?? 0)) setFailed(true)
    if (message.type === 'rendered' && load && message.revision === load.revision) setRendered(load)
  }

  if (failed || !source) return null

  return (
    <View
      pointerEvents={shown ? 'auto' : 'none'}
      importantForAccessibility={shown ? 'auto' : 'no-hide-descendants'}
      style={[StyleSheet.absoluteFill, !shown && styles.invisible]}
    >
      <WebView
        ref={webView}
        source={source}
        pointerEvents="none"
        style={styles.webView}
        // Handle every navigation here to avoid the default external-link fallback.
        originWhitelist={['*']}
        onShouldStartLoadWithRequest={({ url }) => isLyricPvNavigation(url)}
        onMessage={onMessage}
        onError={() => setFailed(true)}
        onRenderProcessGone={() => setFailed(true)}
        javaScriptEnabled
        domStorageEnabled={false}
        cacheEnabled={false}
        allowFileAccess={false}
        allowFileAccessFromFileURLs={false}
        allowUniversalAccessFromFileURLs={false}
        sharedCookiesEnabled={false}
        thirdPartyCookiesEnabled={false}
        javaScriptCanOpenWindowsAutomatically={false}
        setSupportMultipleWindows={false}
        mixedContentMode="never"
        scrollEnabled={false}
      />
      {shown ? <Toggle label={t('play_detail_lyric_pv_list')} onPress={onOpenList} /> : null}
    </View>
  )
}

function Toggle({ label, onPress }: { label: string; onPress: () => void }) {
  const theme = useTheme()
  return (
    <TouchableOpacity
      accessibilityRole="button"
      onPress={onPress}
      style={[styles.toggle, { backgroundColor: theme['c-content-background'] }]}
    >
      <Text size={12}>{label}</Text>
    </TouchableOpacity>
  )
}

const styles = StyleSheet.create({
  invisible: { opacity: 0 },
  webView: { flex: 1, backgroundColor: '#0b1117' },
  toggle: {
    position: 'absolute',
    top: 8,
    right: 10,
    borderRadius: 15,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
})
