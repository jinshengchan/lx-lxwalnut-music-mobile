import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { View, Text, StatusBar, BackHandler } from 'react-native'
import { Navigation } from 'react-native-navigation'
import { WebView, type WebViewMessageEvent } from 'react-native-webview'
import { usePlayMusicInfo } from '@/store/player/hook'
import { setComponentId, removeComponentId } from '@/core/common'
import { COMPONENT_IDS } from '@/config/constant'
import { createStyle } from '@/utils/tools'
import { WebViewSyncManager } from './WebViewSyncManager'
import { screenkeepAwake, screenUnkeepAwake } from '@/utils/nativeModules/utils'
import { webPlayerLog } from '@/utils/webPlayerLog'

const WEBVIEW_ASSETS = 'file:///android_asset/sonic-topography/index.html'

const RENDER_DETECT_SCRIPT = `
(function(){
  var done = false;
  var start = Date.now();
  function check(){
    if (done) return;
    // ⚠️ 必须用【独立探针 canvas】检测 WebGL，绝不调用 Web 播放器自身 canvas.getContext——
    // 同一 canvas 上 webgl1/webgl2 上下文互斥，抢先占用会让 sonic-topography 创建上下文返回
    // null 而进入错误循环、地形永远渲染不出来（即「界面不渲染」的根因）。
    var probe = document.createElement('canvas');
    var gl = null;
    try { gl = probe.getContext('webgl') || probe.getContext('experimental-webgl'); } catch(e){}
    var c = document.querySelector('canvas');
    var hasCanvas = !!(c && c.width > 0 && c.height > 0);
    if (gl && hasCanvas) {
      done = true;
      try { window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({type:'rendered', ok:true, w:c.width, h:c.height})); } catch(e){}
      return;
    }
    if (Date.now() - start > 6000) {
      done = true;
      var reason = !gl ? 'webgl-unavailable' : 'no-canvas';
      try { window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({type:'rendered', ok:false, reason:reason})); } catch(e){}
      return;
    }
    setTimeout(check, 200);
  }
  check();
})();
`

export default memo(({ componentId }: { componentId: string }) => {
  const webViewRef = useRef<WebView>(null)
  const syncRef = useRef<WebViewSyncManager | null>(null)
  const [ready, setReady] = useState(false)
  const [jsReady, setJsReady] = useState(false)
  const playMusicInfo = usePlayMusicInfo()
  const trackId = playMusicInfo?.musicInfo?.id
  const [failed, setFailed] = useState(false)
  const keptAwakeByThisRef = useRef(false)

  useEffect(() => {
    webPlayerLog('page', 'web_player_page_open', { componentId })
    setComponentId(COMPONENT_IDS.visualizer, componentId)
    return () => {
      removeComponentId(componentId)
    }
  }, [componentId])

  useEffect(() => {
    if (!(global as any).lx?.isScreenKeepAwake) {
      screenkeepAwake()
      keptAwakeByThisRef.current = true
    }
    return () => {
      if (keptAwakeByThisRef.current) {
        screenUnkeepAwake()
        keptAwakeByThisRef.current = false
      }
    }
  }, [])

  useEffect(() => {
    syncRef.current = new WebViewSyncManager(webViewRef)
    syncRef.current.activate()
    return () => {
      webPlayerLog('page', 'page_unmount, release resources')
      syncRef.current?.destroy()
      syncRef.current = null
    }
  }, [])

  useEffect(() => {
    const onBackPress = () => {
      webPlayerLog('page', 'user_back, pause audio and release takeover')
      syncRef.current?.destroy()
      setTimeout(() => {
        Navigation.pop(componentId)
      }, 150)
      return true
    }
    const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress)
    return () => sub.remove()
  }, [componentId])

  useEffect(() => {
    if (!ready || !jsReady) return
    syncRef.current?.onTrackChanged()
  }, [ready, jsReady, trackId])

  const onMsg = useCallback((e: WebViewMessageEvent) => {
    syncRef.current?.handleWebViewMessage(e)
  }, [])
  const onLoadEnd = useCallback(() => {
    setReady(true)
  }, [])
  const onReady = useCallback(() => setJsReady(true), [])

  useEffect(() => {
    syncRef.current?.addSyncCallback((t) => {
      if (t === 'ready') onReady()
      if (t === 'failed' || t === 'loading') setFailed(t === 'failed')
    })
  }, [onReady])

  return (
    <View style={s.root}>
      <StatusBar hidden />
      <WebView
        ref={webViewRef}
        source={{ uri: WEBVIEW_ASSETS, headers: { 'Cache-Control': 'no-cache' } }}
        style={s.wv}
        onMessage={onMsg}
        javaScriptEnabled
        domStorageEnabled
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        automaticallyAdjustContentInsets={false}
        mixedContentMode="always"
        originWhitelist={['*']}
        allowFileAccess
        allowUniversalAccessFromFileURLs
        onLoadEnd={onLoadEnd}
        onError={() => syncRef.current?.fail()}
        onRenderProcessGone={() => syncRef.current?.fail()}
        setWebContentsDebuggingEnabled
        androidLayerType="hardware"
        injectedJavaScript={RENDER_DETECT_SCRIPT}
      />
      {failed && <Text style={s.error}>可视化音频加载失败，请返回普通播放或更换音源。</Text>}
    </View>
  )
})

const s = createStyle({ root: { flex: 1, backgroundColor: '#000' }, wv: { flex: 1 }, error: { color: '#fff', backgroundColor: '#222', padding: 10 } })
