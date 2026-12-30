(() => {
    'use strict';
    const stage = document.getElementById('stage');
    const origin = new URL(location.href).origin;
    const report = (type, detail) => parent.postMessage({ area: 'lx-community', type, ...detail }, origin);
    const frame = window.requestAnimationFrame.bind(window);
    let state = {}, started = false, mounted = false;
    let callbacks = new Map(), next = 0;
    const stop = (error) => { if (error instanceof Error) console.warn('[LX community renderer]', error.message); callbacks.clear(); report('error'); };
    window.requestAnimationFrame = fn => { callbacks.set(++next, fn); return next; };
    window.cancelAnimationFrame = id => callbacks.delete(id);
    const eventSet = () => {
        const set = new Set();
        return {
            add(fn) { set.add(fn); return () => set.delete(fn); },
            emit(...args) { for (const fn of [...set]) fn(...args); },
        };
    };
    const change = eventSet(), clock = eventSet(), ticks = eventSet(), resized = eventSet(), cleanup = eventSet();
    const getSize = () => ({ width: stage.clientWidth, height: stage.clientHeight });
    const observer = new ResizeObserver(() => resized.emit(getSize()));
    observer.observe(stage);
    window.addEventListener('error', stop);
    window.addEventListener('unhandledrejection', stop);
    const awaitFrame = () => new Promise(resolve => frame(resolve));
    const defaultSettings = def => Object.fromEntries(
        (Array.isArray(def.settings) ? def.settings : []).flatMap(s => typeof s?.id === 'string' ? [[s.id, s.defaultValue ?? s.default]] : typeof s?.key === 'string' ? [[s.key, s.defaultValue ?? s.default]] : [])
    );
    let dispose;
    window.addEventListener('pagehide', () => {
        observer.disconnect();
        try { if (typeof dispose === 'function') dispose(); cleanup.emit(); } catch {}
    });
    async function mount(data) {
        const urls = {};
        const assets = Object.fromEntries(Object.entries(data.program.assets ?? {}).map(([path, file]) =>
            [path, URL.createObjectURL(new Blob([file.bytes], { type: file.mime }))]));
        globalThis.__lxCommunityAsset = key => {
            if (!Object.hasOwn(assets, key)) throw Error('Unknown local asset');
            return assets[key];
        };
        for (const [path, code] of Object.entries(data.program.modules)) {
            urls['lx-mod:' + path] = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
        }
        const map = document.createElement('script');
        map.type = 'importmap';
        map.textContent = JSON.stringify({ imports: urls });
        document.head.appendChild(map);
        const mod = await import('lx-mod:' + data.program.entry);
        const entries = [];
        const api = {
            host: { folium: { major: 1, minor: 10 }, folia: '0.8.2' },
            env: { context: 'player' },
            log: { info() {}, warn() {}, error() {} },
            registries: {
                visualizers: { register: def => { entries.push(def); return () => {}; } },
                settingsSections: { register: def => ({ settings: { get: () => defaultSettings(def), onChange: () => () => {} }, dispose() {} }) },
            },
            lyrics: { segmentWords: ({ fullText }) => {
                if (typeof Intl.Segmenter === 'function') return [...new Intl.Segmenter('zh', { granularity: 'word' }).segment(fullText)];
                let index = 0;
                return Array.from(fullText, segment => {
                    const word = { segment, index, isWordLike: /[\p{L}\p{N}]/u.test(segment) };
                    index += segment.length;
                    return word;
                });
            } },
            theme: {
                resolveFontStack: theme => theme.fontStyle === 'serif' ? 'serif' : theme.fontStyle === 'mono' ? 'monospace' : 'sans-serif',
                resolveFontWeight: (_theme, fallback) => fallback ?? 500,
            },
        };
        if (typeof mod.default !== 'function') throw Error('Missing client entry');
        await mod.default(api);
        if (entries.length !== 1 || typeof entries[0]?.mount !== 'function') throw Error('Expected one lyric style');
        const def = entries[0], settings = defaultSettings(def);
        const time = { get: () => state.position, on: (_key, fn) => clock.add(fn) };
        const bands = { bass: 0, lowMid: 0, mid: 0, vocal: 0, treble: 0 };
        const ctx = {
            lines: data.lines, song: { id: data.seed, title: '音乐', artist: '', album: null, source: null, ref: null }, seed: data.seed, isPreview: false,
            staticMode: data.staticMode, staticLineIndex: data.staticMode ? state.index : null,
            staticTime: data.staticMode ? state.position : null,
            lyricTime: time, currentTime: time, getSize,
            getLineIndex: () => state.index, getDuration: () => data.duration,
            isPaused: () => state.paused, getTheme: () => state.theme, getSubtitleTheme: () => state.theme,
            getCoverUrl: () => null, getLayout: () => null,
            getDisplay: () => ({ ...data.display, showText: true }),
            getSurface: () => ({ transparent: false, hostBackground: false }),
            getSettings: () => settings,
            audio: { getPower: () => state.power || 0, getBands: () => Object.assign(bands, state.bands), getSpectrum: () => null },
            onLyricTime: clock.add, subscribe: change.add, onChange: change.add, onFrame: ticks.add,
            onResize: listener => { const off = resized.add(listener); listener(getSize()); return off; },
            onDispose: fn => { cleanup.add(fn); },
            every: (ms, fn) => {
                let last = -Infinity;
                return ticks.add(now => { if (now - last >= Math.max(16, ms)) { last = now; fn(); } });
            },
        };
        dispose = await def.mount(stage, ctx);
        mounted = true;
        draw();
        await awaitFrame();
        await awaitFrame();
        report('ready', { subtitles: def.hostLayers?.subtitles !== false });
    }
    function draw() {
        clock.emit(state.position);
        ticks.emit(performance.now());
        const render = callbacks;
        callbacks = new Map();
        const now = performance.now();
        for (const fn of render.values()) fn(now);
    }
    addEventListener('message', event => {
        if (event.source !== parent || event.origin !== origin || event.data?.area !== 'lx-community') return;
        const data = event.data;
        if (data.type === 'mount' && !started) {
            started = true;
            state = data.state;
            void mount(data).catch(stop);
        } else if (data.type === 'tick' && started) {
            const previous = state;
            state = data.state;
            if (!mounted) return;
            try {
                if (state.paused !== previous.paused || state.index !== previous.index || data.change) change.emit();
                draw();
            } catch { stop(); }
        }
    });
    report('boot');
})();
