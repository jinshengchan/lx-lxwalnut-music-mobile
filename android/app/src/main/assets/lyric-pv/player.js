(() => {
  'use strict'

  const canvas = document.getElementById('stage')
  const subtitle = document.getElementById('subtitle')
  const context = canvas.getContext('2d')
  const fps = 30
  const maxCanvasSide = 1280
  const frameInterval = 1000 / fps
  const aspects = [
    ['9:16', 9 / 16], ['3:4', 3 / 4], ['4:5', 4 / 5], ['1:1', 1],
    ['4:3', 4 / 3], ['16:9', 16 / 9], ['21:9', 21 / 9],
  ]

  let model
  let plan
  let renderer
  let aspect
  let scale = 1
  let raf = 0
  let lastFrame = -Infinity
  let redraw = true
  let delivered = false
  let loadedDisplayFont
  let anchor = { time: 0, at: 0, playing: false, rate: 1 }

  const send = (type, revision = 0) => {
    window.ReactNativeWebView?.postMessage(JSON.stringify({ type, revision }))
  }

  const cancelFrame = () => {
    if (raf) cancelAnimationFrame(raf)
    raf = 0
  }

  const fail = () => {
    cancelFrame()
    plan = null
    send('failed', model?.revision)
  }

  const positionAt = (now) =>
    anchor.time + (anchor.playing ? Math.max(0, now - anchor.at) * anchor.rate / 1000 : 0)

  function updateClock(clock, force = false) {
    const now = performance.now()
    const time = Number(clock?.time) || 0
    const rate = Math.max(0.25, Math.min(4, Number(clock?.rate) || 1))
    const playing = clock?.playing === true
    const jumped = Math.abs(positionAt(now) - time) > 0.18
    if (force || jumped || anchor.playing !== playing || anchor.rate !== rate) {
      anchor = { time, at: now, playing, rate }
      redraw = true
    }
  }

  function makeProject(aspect) {
    const project = J.defaultProject()
    const preset = model.preset
    project.lyrics = model.lines.map((line) => line.text).join('\n')
    project.aspect = aspect
    project.seed = model.seed
    project.fps = fps
    project.timing = { ...project.timing, offset: 0, snap: false }
    project.extra = true
    Object.assign(project, {
      wa: !preset, typo: true, kinetic: true, extra2: false, horror: false,
    }, preset?.sets)

    if (preset) {
      project.style = preset.style
      project.mood = preset.mood
      // The chosen display face has a bundled Chinese fallback in J.fontCSS.
      project.fonts = { display: preset.font, serif: preset.font, body: preset.font }
      project.fx = {
        ...project.fx, flash: false, glitch: 0, chroma: 0, texture: 0,
        hud: 'off', koma: 0, onTwos: false, ...preset.fx,
      }
      project.unify = project.fx.flash
      for (const group of J.GROUP_KEYS) {
        let keys = preset.groups[group]
        if (!keys) {
          const matches = J.taggedWith(group, preset.mood).filter((key) => J.randomOk(project, group, key))
          if (group === 'trans') keys = []
          else if (matches.length >= 2) keys = matches
        }
        if (keys) {
          project.enabled[group] = Object.fromEntries(J.order(group).map((key) => [key, keys.includes(key)]))
        }
      }
    } else {
      Object.assign(project, J.omakase(project, J.rng(model.seed)))
      if (loadedDisplayFont) project.fonts.display = loadedDisplayFont
      project.fx = {
        ...project.fx, motion: Math.min(0.72, project.fx.motion),
        density: Math.min(0.6, project.fx.density), decor: Math.min(0.61, project.fx.decor),
        texture: Math.min(0.55, project.fx.texture), glitch: Math.min(0.28, project.fx.glitch),
        chroma: Math.min(0.53, project.fx.chroma), onTwos: false, koma: 0, flash: false,
      }
    }

    for (const key of ['invert', 'strobe', 'mirrorFlash', 'whiteFrame', 'blackFrame']) {
      project.enabled.fx[key] = false
    }
    project.enabled.trans.flashCross = false
    return project
  }

  function limitFlash(plan, timedAccents) {
    // LX only supplies line timing. Use occasional line starts when there are no beat markers.
    if (timedAccents) {
      for (let i = 0; i < plan.lines.length; i += 3) {
        const line = plan.lines[i]
        if (!line.interlude) plan.events.push({ t: line.start, type: 'flash', amp: 0.16, dur: 3 / fps })
      }
      plan.events.sort((a, b) => a.t - b.t)
    }
    let lastFlash = -Infinity
    plan.events = plan.events.filter((event) => {
      if (event.type !== 'flash') return true
      if (event.t - lastFlash < 2) return false
      lastFlash = event.t
      event.amp = Math.min(event.amp, 0.22)
      return true
    })
  }

  function resize() {
    if (!model) return
    const width = Math.max(1, document.documentElement.clientWidth)
    const height = Math.max(1, document.documentElement.clientHeight)
    const ratio = width / height
    const nextAspect = aspects.reduce((closest, item) =>
      Math.abs(Math.log(ratio / item[1])) < Math.abs(Math.log(ratio / closest[1])) ? item : closest
    )[0]

    if (!plan || nextAspect !== aspect) {
      const project = makeProject(nextAspect)
      const suppliedLyrics = {
        meta: {},
        lines: model.lines.map((line, index) => ({
          text: line.text, lrc: line.time / 1000, src: index,
          interlude: !line.text, secs: null, note: null, impact: false,
          emph: [], manual: null, gapBefore: false,
        })),
      }
      plan = J.plan(project, { duration: model.duration }, suppliedLyrics)
      limitFlash(plan, project.fx.flash)
      aspect = nextAspect
    }

    scale = Math.min(
      width / plan.W, height / plan.H,
      maxCanvasSide / Math.max(plan.W, plan.H)
    )
    canvas.width = Math.max(1, Math.round(plan.W * scale))
    canvas.height = Math.max(1, Math.round(plan.H * scale))
    redraw = true
    cancelFrame()
    render(performance.now())
  }

  function render(now) {
    raf = 0
    if (!plan || document.hidden) return
    const time = Math.max(0, Math.min(positionAt(now), plan.duration))
    const elapsed = now - lastFrame + 0.01
    if (redraw || elapsed >= frameInterval) {
      try {
        renderer ||= new J.Renderer()
        renderer.frame(context, plan, time, { scale, fast: true, noGhost: model.preset?.noGhost === true })
        const cut = J.cutAt(plan, time)
        const line = cut && model.lines[cut.line]
        // JIZURA assigns a generated instrumental cut to the preceding lyric row.
        const text = line && (cut.layout !== 'interlude' || !line.text)
          ? line.subtitles.join('\n')
          : ''
        if (subtitle.textContent !== text) subtitle.textContent = text
        subtitle.hidden = !text
        lastFrame = redraw ? now : lastFrame + Math.floor(elapsed / frameInterval) * frameInterval
        redraw = false
        if (!delivered) {
          delivered = true
          send('rendered', model.revision)
        }
      } catch {
        fail()
        return
      }
    }
    if (anchor.playing && time < plan.duration) schedule()
  }

  function schedule() {
    if (!raf && plan && !document.hidden) raf = requestAnimationFrame(render)
  }

  function receive(event) {
    if (typeof event.data !== 'string') return
    let message
    try {
      message = JSON.parse(event.data)
    } catch {
      return
    }

    if (message?.type === 'load' && Number.isSafeInteger(message.revision) &&
        Array.isArray(message.lines) && message.lines.length && message.revision > (model?.revision ?? 0)) {
      model = message
      plan = null
      delivered = false
      updateClock(message.clock, true)
      try {
        resize()
      } catch {
        fail()
      }
    } else if (message?.type === 'clock' && plan && message.revision === model.revision) {
      updateClock(message, message.force === true)
      if (!anchor.playing && redraw && !document.hidden) {
        cancelFrame()
        render(performance.now())
      } else if (anchor.playing) {
        schedule()
      }
    }
  }

  if (!context || typeof J === 'undefined' || !J.Renderer || !J.plan || !J.omakase) {
    fail()
    return
  }

  document.addEventListener('message', receive)
  window.addEventListener('resize', () => {
    try {
      resize()
    } catch {
      fail()
    }
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) cancelFrame()
    else {
      redraw = true
      schedule()
    }
  })
  const faces = Array.from(document.fonts || [])
    .map((face) => ({ face, family: face.family.replace(/^["']|["']$/g, '') }))
    .filter(({ family }) => family.startsWith('LX PV '))
  Promise.all(faces.map(({ face }) => face.load())).then(() => {
    for (const { face, family } of faces) {
      const key = family.slice('LX PV '.length)
      J.FONTS[key] = {
        ...J.FONTS[key], family: `"${family}"`, weight: Number(face.weight), user: true,
        kind: J.FONTS[key]?.kind || 'mincho', label: family, fb: 'sans-serif',
      }
      if (key !== 'sc') loadedDisplayFont = key
    }
    send('ready')
  }, fail)
})()
