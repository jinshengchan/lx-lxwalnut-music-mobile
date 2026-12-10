// Keep the bundled visualizer's UI and DSP intact. Only this adapter starts RN-supplied audio.
(function () {
  var current = null
  function stop() {
    var c = current
    if (!c) return
    current = null
    c.remove.forEach(function (fn) { fn() })
    c.audio.pause()
    c.audio.removeAttribute('src')
    c.audio.load()
  }
  window.lxVisualizerReceive = function (json) {
    var d = typeof json === 'string' ? JSON.parse(json) : json
    var original = window.__handleRNMessage
    if (!original) return
    function ui(fields) { original(JSON.stringify(Object.assign({type: 'loadAndPlay'}, fields))) }
    if (d.type === 'stopPrepared') { stop(); return }
    if (d.type === 'prepareAudio') {
      stop()
      var engine = window.qt
      var c = current = { token: d.token, id: d.id, audio: engine.audioElement, remove: [] }
      var audio = c.audio
      function post(type, extra) {
        if (current !== c) return
        window.ReactNativeWebView.postMessage(JSON.stringify(Object.assign({type: type, token: c.token, id: c.id}, extra)))
      }
      function listen(event, fn) {
        audio.addEventListener(event, fn)
        c.remove.push(function () { audio.removeEventListener(event, fn) })
      }
      // Start silently: the native player keeps playing until the browser confirms actual playback.
      audio.muted = true
      ui({title: d.title, singer: d.singer, pic: d.pic, lrc: ''})
      var ready = false
      listen('canplay', function () {
        if (ready || current !== c) return
        ready = true
        post('audioReady')
        if (d.position > 0 && Number.isFinite(audio.duration)) {
          try { audio.currentTime = Math.min(d.position, Math.max(0, audio.duration - 0.1)) } catch (_) {}
        }
        if (d.autoplay) engine.play()
      })
      listen('playing', function () { if (!audio.paused) post('audioPlaying') })
      listen('pause', function () { if (audio.paused && !audio.ended) post('audioPaused', {position: audio.currentTime}) })
      listen('timeupdate', function () {
        var sec = Math.floor(audio.currentTime)
        if (sec !== c.second && !audio.paused && !audio.muted) { c.second = sec; post('audioPosition', {position: sec}) }
      })
      listen('ended', function () { post('audioEnded') })
      listen('error', function () { post('audioFailed') })
      engine.loadUrl(d.url)
      return
    }
    if (d.type === 'commitAudio' || d.type === 'setLyrics') {
      if (!current || current.token !== d.token || current.id !== d.id) return
      if (d.type === 'commitAudio') current.audio.muted = false
      else ui({lrc: d.lrc || ''})
      return
    }
    original(json)
  }
})()
