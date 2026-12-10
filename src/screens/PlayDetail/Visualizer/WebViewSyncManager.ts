import { MUSIC_TOGGLE_MODE } from '@/config/constant'
import { updateSetting } from '@/core/common'
import AsyncStorage from '@react-native-async-storage/async-storage'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import { lxmHeadlessServer } from '@/core/visualizer/LxmHeadlessServer'
import { recordExternalPlay } from '@/core/init/player/playStats'
import { getPlayIntent, pause, play, setMusicUrl } from '@/core/player/player'
import { setNowPlayTime } from '@/core/player/progress'
import { webPlayerLog } from '@/utils/webPlayerLog'

export type PlayMode = 'listLoop' | 'singleLoop' | 'random' | 'list' | 'none'
type SyncCallback = (type: string, data: any) => void

export class WebViewSyncManager {
  private syncCallbacks: SyncCallback[] = []
  private isSwitchingTrack = false
  private lastSwitchTime = 0
  private expectedSongId = ''
  private pollTimer: ReturnType<typeof setTimeout> | null = null
  private playlist: Array<{ id: string; title: string; artist: string; index: number }> = []
  private currentIndex = -1
  private playMode: PlayMode = 'listLoop'
  private active = false
  private ready = false
  private sequence = 0
  private attempt: { id: string; token: number; autoplay: boolean; started: boolean; nativeIntent: boolean } | null = null
  private deadline: ReturnType<typeof setTimeout> | null = null
  private pausePending: Promise<void> | null = null
  private nativeTrackId = ''
  private webPlaying = false
  private lastPosition = 0
  private forceWebPlay = false
  private static owner: WebViewSyncManager | null = null
  private nativePausedByWeb = false

  private static SWITCH_DEBOUNCE_MS = 800
  private static POLL_INTERVAL = 150
  private static POLL_TIMEOUT = 8000

  constructor(webViewRef: React.RefObject<any>) {
    lxmHeadlessServer.setWebViewRef(webViewRef)
    this.loadPlayMode()
  }

  addSyncCallback(cb: SyncCallback) {
    this.syncCallbacks.push(cb)
  }

  activate() {
    WebViewSyncManager.owner = this
    this.nativeTrackId = this.getCurrentUIId()
    this.active = true
  }

  private valid(a: NonNullable<WebViewSyncManager['attempt']>) {
    return this.active && this.attempt === a && this.getCurrentUIId() === a.id
  }

  private clearDeadline() {
    if (this.deadline) clearTimeout(this.deadline)
    this.deadline = null
  }

  private async confirmPlaying(a: NonNullable<WebViewSyncManager['attempt']>) {
    if (!this.valid(a)) return
    this.webPlaying = true
    if (!this.nativePausedByWeb && (playerState.isPlay || getPlayIntent())) {
      this.nativePausedByWeb = true
      this.pausePending = pause()
    } else if (!this.nativePausedByWeb && a.nativeIntent && !a.started) {
      // The user paused the native player while this stream was loading.
      this.webPlaying = false
      this.cancelAttempt()
      return
    }
    try {
      if (this.pausePending) await this.pausePending
      if (!this.valid(a) || !this.webPlaying) return
      this.clearDeadline()
      lxmHeadlessServer.send('commitAudio', { token: a.token, id: a.id })
      if (!a.started) {
        a.started = true
        const info = playerState.playMusicInfo.musicInfo as LX.Music.MusicInfo
        void recordExternalPlay(info, 'web', this.parseInterval(info.interval))
      }
    } catch {
      if (this.valid(a)) this.fail()
    }
  }

  private restoreNative(resume: boolean) {
    if (!this.nativePausedByWeb && !this.webPlaying && !this.attempt?.started) return
    this.nativePausedByWeb = false
    const pending = this.pausePending
    const id = this.getCurrentUIId()
    const sameNative = this.nativeTrackId === id
    const position = this.lastPosition
    this.pausePending = null
    if (!resume) return
    void Promise.resolve(pending).catch(() => {}).then(() => {
      if (this.getCurrentUIId() !== id || this.nativePausedByWeb ||
          (WebViewSyncManager.owner && WebViewSyncManager.owner !== this)) return
      if (sameNative) {
        if (position > 0) global.app_event.setProgress(position)
        play()
      } else {
        const info = playerState.playMusicInfo.musicInfo
        if (!info) return
        setNowPlayTime(position)
        setMusicUrl(info, true)
      }
    })
  }

  private cancelAttempt() {
    this.clearDeadline()
    this.attempt = null
    if (this.ready) lxmHeadlessServer.send('stopPrepared')
  }

  fail() {
    if (!this.active) return
    const resume = this.webPlaying || (!this.attempt?.started && !!this.attempt?.autoplay)
    this.cancelAttempt()
    this.restoreNative(resume)
    this.webPlaying = false
    this.syncCallbacks.forEach(cb => cb('failed', {}))
  }

  deactivate() {
    this.isSwitchingTrack = false
    this.expectedSongId = ''
    if (this.pollTimer) {
      clearTimeout(this.pollTimer)
      this.pollTimer = null
    }
  }

  private canSwitchTrack() {
    if (this.isSwitchingTrack) return false
    if (Date.now() - this.lastSwitchTime < WebViewSyncManager.SWITCH_DEBOUNCE_MS) return false
    return true
  }

  private getCurrentUIId() {
    return String(playerState.playMusicInfo?.musicInfo?.id ?? '')
  }

  private markSwitchStart(id: string) {
    this.isSwitchingTrack = true
    this.lastSwitchTime = Date.now()
    this.expectedSongId = id
  }
  private markSwitchEnd() {
    this.isSwitchingTrack = false
    this.expectedSongId = ''
    if (this.pollTimer) {
      clearTimeout(this.pollTimer)
      this.pollTimer = null
    }
  }

  private async switchToTrack(newIndex: number) {
    const listId = playerState.playMusicInfo?.listId
    const item = this.playlist[newIndex]
    if (!listId || !item) return
    this.lastDispatchedId = ''
    this.forceWebPlay = true
    this.markSwitchStart(item.id)
    webPlayerLog('switch', 'switch_to_list_item', { newIndex, id: item.id, title: item.title })
    try {
      const { playListHeadlessServer } = await import('@/core/player/player')
      await playListHeadlessServer(listId, newIndex)
      if (this.active) this.pollDataReady(item.id)
    } catch (e: any) {
      webPlayerLog('switch', 'switch_failed', { error: e?.message })
      this.markSwitchEnd()
    }
  }

  private lastDispatchedId = ''

  private pollDataReady(expectedId: string) {
    if (this.lastDispatchedId === expectedId) return
    if (this.pollTimer) clearTimeout(this.pollTimer)
    const t0 = Date.now()
    const poll = () => {
      const uiId = this.getCurrentUIId()
      if (uiId === expectedId) {
        this.markSwitchEnd()
        this.lastDispatchedId = expectedId
        void this.dispatch()
        return
      }
      if (Date.now() - t0 > WebViewSyncManager.POLL_TIMEOUT) {
        this.markSwitchEnd()
        this.lastDispatchedId = ''
        this.fail()
        return
      }
      this.pollTimer = setTimeout(poll, WebViewSyncManager.POLL_INTERVAL)
    }
    this.pollTimer = setTimeout(poll, WebViewSyncManager.POLL_INTERVAL)
  }

  onTrackChanged() {
    if (!this.active || !this.ready || this.isSwitchingTrack) return
    const id = this.getCurrentUIId()
    if (id && id !== this.lastDispatchedId) {
      this.lastDispatchedId = id
      void this.dispatch()
    }
  }

  setReady(ready: boolean) {
    if (!this.active || this.ready === ready) return
    this.ready = ready
    lxmHeadlessServer.setReady(ready)
    if (ready) this.syncCallbacks.forEach((cb) => cb('ready', {}))
  }

  private getNextIndex(direction: 'next' | 'prev', isAutoToggle = false): number {
    if (this.playlist.length === 0) return -1
    if (direction === 'prev')
      return (this.currentIndex - 1 + this.playlist.length) % this.playlist.length
    switch (this.playMode) {
      case 'singleLoop':
        if (isAutoToggle) return this.currentIndex
        return (this.currentIndex + 1) % this.playlist.length
      case 'random': {
        if (this.playlist.length <= 1) return 0
        let next: number
        do {
          next = Math.floor(Math.random() * this.playlist.length)
        } while (next === this.currentIndex)
        return next
      }
      case 'list':
        return this.currentIndex + 1 < this.playlist.length ? this.currentIndex + 1 : -1
      case 'listLoop':
      default:
        return (this.currentIndex + 1) % this.playlist.length
    }
  }

  handleWebViewMessage(event: any) {
    if (!this.active) return
    try {
      const data = JSON.parse(event.nativeEvent.data)
      webPlayerLog('web_to_rn', data.type, data.type === 'log' ? (data.message ?? data) : data)
      switch (data.type) {
        case 'ready':
          this.setReady(true)
          break
        case 'audioReady':
        case 'audioPlaying':
        case 'audioPaused':
        case 'audioPosition':
        case 'audioEnded':
        case 'audioFailed': {
          const a = this.attempt
          if (!a || !this.valid(a) || data.token !== a.token || data.id !== a.id) break
          if (data.type === 'audioReady' && !a.autoplay) this.clearDeadline()
          if (data.type === 'audioPlaying') void this.confirmPlaying(a)
          if (data.type === 'audioPaused' && a.started) this.webPlaying = false
          if (data.type === 'audioEnded' && a.started && !this.isSwitchingTrack) { this.webPlaying = false; this.handleEnded() }
          if (data.type === 'audioFailed') this.fail()
          if (typeof data.position === 'number' && Number.isFinite(data.position)) this.lastPosition = data.position
          break
        }
        case 'playbackState':
          webPlayerLog('playback_state', 'web_reported_playback_state', {
            playing: data.playing,
            paused: data.paused,
            ended: data.ended,
          })
          break
        case 'prev': {
          if (this.canSwitchTrack()) {
            const i = this.getNextIndex('prev')
            webPlayerLog('switch', 'web_request_prev', { index: i })
            if (i >= 0) this.switchToTrack(i)
          }
          break
        }
        case 'next': {
          if (this.canSwitchTrack()) {
            const i = this.getNextIndex('next')
            webPlayerLog('switch', 'web_request_next', { index: i })
            if (i >= 0) this.switchToTrack(i)
          }
          break
        }
        case 'playFromList':
          if (data.index != null && this.canSwitchTrack()) {
            webPlayerLog('switch', 'web_request_play_index', { index: data.index })
            this.switchToTrack(data.index)
          }
          break
        case 'playMode':
          this.setPlayMode(data.mode || 'listLoop')
          break
        case 'needTrackData':
          if (!this.isSwitchingTrack) {
            void this.dispatch()
          }
          break
        case 'exitSync':
          this.destroy()
          webPlayerLog('sync', 'web_request_exit_sync')
          break
        case 'rendered':
          webPlayerLog('render', 'web_reported_render', {
            ok: data.ok,
            reason: data.reason,
            w: data.w,
            h: data.h,
          })
          break
        case 'log':
          break
        default:
          webPlayerLog('web_to_rn', `unknown_message_type: ${data.type}`)
      }
      this.syncCallbacks.forEach((cb) => cb(data.type, data))
    } catch (e: any) {
      webPlayerLog('web_to_rn', 'message_parse_failed', {
        error: e?.message,
        raw: event?.nativeEvent?.data,
      })
    }
  }

  private handleEnded() {
    if (!this.canSwitchTrack()) return
    if (settingState.setting['player.togglePlayMethod'] === MUSIC_TOGGLE_MODE.none) {
      webPlayerLog('playback_state', 'auto_switch_disabled, stop after current track')
      return
    }
    const i = this.getNextIndex('next', true)
    webPlayerLog('playback_state', 'track_ended_naturally, auto_next', { nextIndex: i })
    if (i >= 0) this.switchToTrack(i)
  }

  private async dispatch() {
    if (!this.active || !this.ready) return
    const pMusicInfo = playerState.playMusicInfo?.musicInfo as LX.Music.MusicInfo | null
    const id = this.getCurrentUIId()
    if (!pMusicInfo || !id || (this.expectedSongId && this.expectedSongId !== id) || (this.attempt?.id === id && !this.forceWebPlay)) return
    const nativeIntent = !this.nativePausedByWeb && (playerState.isPlay || getPlayIntent())
    const autoplay = this.forceWebPlay || nativeIntent || this.webPlaying
    this.forceWebPlay = false
    this.cancelAttempt()
    this.webPlaying = false
    this.lastPosition = 0
    const a = this.attempt = { id, token: ++this.sequence, autoplay, nativeIntent, started: false }
    this.deadline = setTimeout(() => { if (this.valid(a)) this.fail() }, 20000)
    this.syncCallbacks.forEach(cb => cb('loading', {}))
    try {
      const url = await lxmHeadlessServer.getSongUrl()
      if (!this.valid(a)) return
      if (!url) { this.fail(); return }
      await lxmHeadlessServer.initProxy()
      if (!this.valid(a)) return
      lxmHeadlessServer.send('prepareAudio', {
        token: a.token, id, title: pMusicInfo.name || '', singer: pMusicInfo.singer || '', url,
        pic: pMusicInfo.meta?.picUrl || '', autoplay,
        position: this.nativeTrackId === id ? playerState.progress.nowPlayTime : 0,
      })
      void lxmHeadlessServer.getLrc().then(lrc => {
        if (lrc && this.valid(a)) lxmHeadlessServer.send('setLyrics', { id, token: a.token, lrc })
      }).catch(() => {})
      const list = await lxmHeadlessServer.getPlaylist()
      if (!this.valid(a)) return
      this.playlist = list
      this.currentIndex = list.findIndex(item => item.id === id)
      lxmHeadlessServer.send('loadPlaylist', { list, currentIndex: this.currentIndex })
      lxmHeadlessServer.send('playMode', { mode: this.playMode })
    } catch {
      if (this.valid(a)) this.fail()
    }
  }

  async setPlayMode(mode: PlayMode) {
    this.playMode = mode
    webPlayerLog('play_mode', 'set_play_mode', { mode })
    try {
      await AsyncStorage.setItem('viz_play_mode', mode)
      const map: Record<string, string> = {
        singleLoop: MUSIC_TOGGLE_MODE.singleLoop,
        random: MUSIC_TOGGLE_MODE.random,
        list: MUSIC_TOGGLE_MODE.list,
      }
      await updateSetting({ 'player.togglePlayMethod': map[mode] || MUSIC_TOGGLE_MODE.listLoop })
      lxmHeadlessServer.send('playMode', { mode })
    } catch {}
  }

  private async loadPlayMode() {
    try {
      const s = await AsyncStorage.getItem('viz_play_mode')
      if (s && ['listLoop', 'singleLoop', 'random', 'list'].includes(s))
        this.playMode = s as PlayMode
    } catch {}
  }

  private parseInterval(s: string | null | undefined): number {
    if (!s || typeof s !== 'string') return 0
    const p = s.split(':')
    return p.length === 2 ? (parseInt(p[0], 10) || 0) * 60 + (parseInt(p[1], 10) || 0) : 0
  }

  destroy() {
    if (!this.active) return
    this.active = false
    const resume = this.webPlaying || (!this.attempt?.started && !!this.attempt?.autoplay)
    this.deactivate()
    this.clearDeadline()
    if (WebViewSyncManager.owner === this) {
      this.cancelAttempt()
      lxmHeadlessServer.setWebViewRef(null)
      WebViewSyncManager.owner = null
    }
    this.restoreNative(resume)
    this.webPlaying = false
    this.syncCallbacks = []
    this.playlist = []
    this.lastDispatchedId = ''
  }
}
