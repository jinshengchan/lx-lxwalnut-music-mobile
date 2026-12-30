import VisualizerSubtitleOverlay from '../src/components/visualizer/VisualizerSubtitleOverlay';
import CommunityFrame from './CommunityFrame';
import { findCommunityStyle } from './communityCatalog';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useMotionValue } from 'framer-motion';
// Install Pixi's non-eval shader and uniform sync before a renderer starts under the WebView CSP.
import 'pixi.js/unsafe-eval';
import VisualizerRenderer from '../src/components/visualizer/VisualizerRenderer';
import { HARMONY_TOP_PX, HarmonyTopContext } from '../src/components/visualizer/VisualizerHarmonyOverlay';
import { StyleFrameContext } from '../src/components/visualizer/styleTransition/VisualizerStyleTransition';
import { FirstFrameContext } from '../src/components/visualizer/styleTransition/firstFrame';
import { resolveNomandSourceUrl } from '../src/components/visualizer/backgrounds/nomand/NomandBackgroundLayer';
import { getOriginalCoverUrl } from '../src/utils/coverUrl';
import { DEFAULT_NOMAND_BACKGROUND_TUNING } from '../src/types';
import { useVisualizerSettingsStore } from '../src/stores/useVisualizerSettingsStore';
import { useMotionSettingsStore } from '../src/stores/useMotionSettingsStore';
import { useGyroSettingsStore } from '../src/stores/useGyroSettingsStore';
import { useAppViewStore } from '../src/stores/useAppViewStore';
import { useLyricFlatSettingsStore } from '../src/stores/useLyricFlatSettingsStore';
import { collectVisualizerTunings, getVisualizerTuning } from '../src/components/visualizer/tuningRegistry';
import { openMachiCameraBar } from '../src/components/visualizer/machi/cameraBar';
import { getVisualizerRegistryEntry } from '../src/components/visualizer/registry';
import { setGlobalVisualizerFrameRate } from '../src/utils/frameRateLimiter';
import { setGlowBlurQuantized } from '../src/utils/glowBlurQuantize';
import { applyFoliaFrameRate, getFoliaBackground, readFoliaTypographyBackup, settingsChannel, syncFoliaSong, useFoliaTypography } from './preferences';
import { useFoliaAssets } from './assets';
import { buildBuiltinDualTheme } from '../src/hooks/themeControllerState';
import { useBridgedAudio } from '../src/entries/useWallpaperBridgedAudio';
import '../src/index.css';
import {
    createFoliaClock, createFoliaEdgeSampleBurst, findFoliaLine, isFoliaExternalPage, resolveFoliaEdgeTones, resolveFoliaSampledTone,
    type FoliaEdgeTones, type FoliaMessage, type FoliaSong,
} from './playback';

// Use the same mobile cap for the shared animation queue and Kinetic's separate iframe.
applyFoliaFrameRate();
const LyricRenderer = React.memo(VisualizerRenderer);
const LANDSCAPE_EDGE_FADE = 'linear-gradient(to right, black, transparent)';

declare global {
    interface Window {
        ReactNativeWebView?: { postMessage(message: string): void };
        lxFoliaStartRequested?: boolean;
        lxFoliaStart?: () => void;
        lxFoliaReceive?: (message: string) => void;
        lxFoliaVideo?: (trackId: string, url: string) => void;
        lxFoliaNomandCover?: (request: number, data: string | null) => void;
        lxFoliaClassicRotation?: (enabled: boolean) => void;
    }
}

function send(type: string, detail?: object) {
    window.ReactNativeWebView?.postMessage(JSON.stringify({ type, ...detail }));
}

function FoliaStyleFrame({ revision, children }: { revision?: number; children: React.ReactNode }) {
    const parentReport = React.useContext(FirstFrameContext);
    const waitsForDraw = useRef(false);
    const [drawn, setDrawn] = useState(false);
    const report = useMemo(() => ({
        claim: () => {
            waitsForDraw.current = true;
            parentReport?.claim();
        },
        drawn: () => {
            parentReport?.drawn();
            setDrawn(true);
        },
    }), [parentReport]);
    useLayoutEffect(() => {
        // Canvas styles report after drawing. DOM styles are ready on mount.
        if (revision == null || (waitsForDraw.current && !drawn)) return;
        let paintFrame = 0;
        const commitFrame = requestAnimationFrame(() => {
            paintFrame = requestAnimationFrame(() => send('first-frame', { revision }));
        });
        return () => {
            cancelAnimationFrame(commitFrame);
            cancelAnimationFrame(paintFrame);
        };
    }, [revision, drawn]);
    return <FirstFrameContext.Provider value={report}>{children}</FirstFrameContext.Provider>;
}

declare module '../src/components/visualizer/backgrounds/definition' {
    interface VisualizerBackgroundConfig {
        lxNomandImage?: HTMLImageElement | null;
    }
}

let nomandCoverRequest = 0;

function useNomandImage(source: string | undefined | null, cover: string | undefined | null, revision: number | undefined) {
    const [loaded, setLoaded] = useState<{ source: string; image: HTMLImageElement }>();
    useEffect(() => {
        send('background-error', { message: null });
        if (!source) {
            setLoaded(undefined);
            return;
        }

        let active = true;
        const request = ++nomandCoverRequest;
        const fail = () => {
            if (active) send('background-error', { message: '漫游图片无法加载，已使用纯色背景' });
        };
        const load = async (url: string) => {
            const image = new Image();
            if (url.startsWith('https://')) image.crossOrigin = 'anonymous';
            image.src = url;
            await image.decode();
            if (active) setLoaded({ source, image });
        };
        window.lxFoliaNomandCover = (id, data) => {
            if (id !== request) return;
            if (data) void load(data).catch(fail);
            else fail();
        };
        void load(source).catch(() => {
            if (!active) return;
            if (cover?.startsWith('https://') && source === cover && window.ReactNativeWebView) {
                send('nomand-cover', { request, revision });
            } else fail();
        });
        return () => {
            active = false;
            delete window.lxFoliaNomandCover;
        };
    }, [source, cover, revision]);
    return loaded && loaded.source === source ? loaded.image : null;
}

class RenderBoundary extends React.Component<React.PropsWithChildren, { failed: boolean }> {
    state = { failed: false };

    static getDerivedStateFromError() {
        return { failed: true };
    }

    componentDidCatch(error: unknown) {
        send('error', { message: describePageError(error) });
    }

    render() {
        return this.state.failed ? null : this.props.children;
    }
}

function FoliaView() {
    const clock = useMemo(createFoliaClock, []);
    const currentTime = useMotionValue(0);
    const { audioPower, audioBands } = useBridgedAudio();
    const [song, setSong] = useState<FoliaSong>();
    const [lineIndex, setLineIndex] = useState(-1);
    const [playing, setPlaying] = useState(false);
    const songRef = useRef<FoliaSong | undefined>(undefined);
    const nativeClassicRotation = useRef<boolean | undefined>(undefined);
    const videoRef = useRef<HTMLVideoElement>(null);
    const videoRate = useRef(1);
    const [video, setVideo] = useState<{ trackId: string; url: string }>();
    const [foreground, setForeground] = useState(true);
    const stageRef = useRef<HTMLDivElement>(null);
    const [sampledTone, setSampledTone] = useState<string | FoliaEdgeTones | null>(null);
    const settings = useVisualizerSettingsStore();
    const [text, setText] = useFoliaTypography();
    const assets = useFoliaAssets();
    const systemReducedMotion = useMotionSettingsStore(state => state.systemPrefersReducedMotion);
    const reducedMotion = text.reducedMotion || (text.followSystemMotion && systemReducedMotion);
    const background = useMemo(() => {
        const config = getFoliaBackground(settings);
        return { ...config, customImage: assets.monetBackgroundImage, common: { ...config.common, useCoverColorBg: text.coverColor } };
    }, [settings, assets.monetBackgroundImage, text.coverColor]);
    const tunings = useMemo(() => collectVisualizerTunings(settings as unknown as Record<string, unknown>), [settings]);
    const communityMode = findCommunityStyle(song?.mode);
    const [availableRevision, setAvailableRevision] = useState<number>();
    const [communityHostSubtitles, setCommunityHostSubtitles] = useState(false);
    const builtInMode = communityMode ? 'classic' : song?.mode as Parameters<typeof getVisualizerRegistryEntry>[0];
    const entry = song && getVisualizerRegistryEntry(builtInMode);
    const communityVisible = Boolean(communityMode && foreground && !text.staticRendering && !reducedMotion);
    const communityReady = communityVisible && availableRevision === song?.revision;
    useEffect(() => { if (!communityVisible) setAvailableRevision(undefined); }, [communityVisible]);
    const sharedBackdrop = Boolean(entry && entry.background !== false && (entry.showsBackground?.(tunings) ?? true));
    const nomandActive = sharedBackdrop && background.mode === 'nomand';
    const nomandCover = useMemo(() => {
        if (!nomandActive) return null;
        return song?.cover?.startsWith('https://') ? getOriginalCoverUrl(song.cover) : song?.cover;
    }, [nomandActive, song?.cover]);
    const nomandSource = nomandActive
        ? resolveNomandSourceUrl(nomandCover || null, background.customImage, { ...DEFAULT_NOMAND_BACKGROUND_TUNING, ...background.nomand?.tuning })
        : null;
    const nomandImage = useNomandImage(nomandSource, nomandCover, song?.revision);
    const embeddedUrl = sharedBackdrop && background.mode === 'url'
        ? background.url?.items?.find(item => item.id === background.url?.selectedId)?.url : undefined;
    const externalPage = isFoliaExternalPage(embeddedUrl) ? embeddedUrl : undefined;
    const showVideo = sharedBackdrop && background.mode === 'mv' && Boolean(song?.trackId) && !text.staticRendering;
    const videoUrl = showVideo && video?.trackId === song?.trackId ? video?.url : undefined;

    useLayoutEffect(() => {
        window.lxFoliaVideo = (trackId, url) => {
            if (trackId === songRef.current?.trackId && /^https:\/\//.test(url)) setVideo({ trackId, url });
        };
        return () => { delete window.lxFoliaVideo; };
    }, []);
    useEffect(() => {
        setVideo(undefined);
        send('mv-background', { enabled: showVideo, resolution: text.mvResolution });
    }, [showVideo, text.mvResolution]);
    useLayoutEffect(() => {
        document.documentElement.toggleAttribute('data-lx-folia-external-page', Boolean(externalPage));
        send('url-background', { url: externalPage ?? null });
        return () => { document.documentElement.removeAttribute('data-lx-folia-external-page'); };
    }, [externalPage]);
    const audioBackground = sharedBackdrop && ['sonic', 'particles', 'common', 'latent'].includes(background.mode ?? '');
    const captureSpectrum = text.spectrum && (audioBackground || (song?.mode === 'monet' && settings.monetTuning.showAudioVisualization));
    useEffect(() => { send('spectrum-background', { enabled: captureSpectrum }); }, [captureSpectrum]);
    useEffect(() => {
        const motion = useMotionSettingsStore.getState();
        (['uiMicroMotion', 'monetBackground', 'settingsScroll'] as const).forEach(surface => {
            if (motion.reducedMotionSurfaces[surface] !== reducedMotion) {
                motion.handleToggleReducedMotionSurface(surface, reducedMotion);
            }
        });
    }, [reducedMotion]);
    useLayoutEffect(() => {
        useLyricFlatSettingsStore.getState().setFlatLyrics(text.flatLyrics);
    }, [text.flatLyrics]);
    useEffect(() => {
        const element = videoRef.current;
        if (playing) void element?.play().catch(() => {});
        else element?.pause();
    }, [playing, videoUrl]);

    useEffect(() => {
        const channel = new BroadcastChannel(settingsChannel);
        channel.onmessage = ({ data }) => {
            if (data === 'machi-camera') {
                if (songRef.current?.mode === 'machi') openMachiCameraBar();
                return;
            }
            if (!data?.settings || !data.text) return;
            const rate = data.settings.visualizerFrameRate;
            if (rate !== useVisualizerSettingsStore.getState().visualizerFrameRate) setGlobalVisualizerFrameRate(rate);
            if (typeof data.settings.glowBlurQuantize === 'boolean') setGlowBlurQuantized(data.settings.glowBlurQuantize);
            const rotation = nativeClassicRotation.current;
            useVisualizerSettingsStore.setState(rotation !== undefined && data.settings.classicTuning
                ? { ...data.settings, classicTuning: { ...data.settings.classicTuning, enableWordRotation: rotation } }
                : data.settings);
            if (data.gyro) useGyroSettingsStore.setState(data.gyro);
            setText(data.text);
        };
        channel.postMessage('request');
        return () => channel.close();
    }, [setText]);

    useLayoutEffect(() => {
        window.lxFoliaClassicRotation = enabled => {
            nativeClassicRotation.current = enabled;
            const { classicTuning } = useVisualizerSettingsStore.getState();
            if (classicTuning.enableWordRotation !== enabled) {
                useVisualizerSettingsStore.setState({ classicTuning: { ...classicTuning, enableWordRotation: enabled } });
            }
        };
        window.lxFoliaReceive = (raw) => {
            const message: FoliaMessage = JSON.parse(raw);
            const now = performance.now();
            if (message.type === 'clock' && message.clock.revision !== songRef.current?.revision) return;
            if (!clock.accept(message.clock, now)) return;
            const visible = message.clock.foreground !== false;
            setForeground(visible);
            if (message.type === 'song') {
                songRef.current = message.song;
                if (message.song.mode === 'kinetic') syncFoliaSong(message.song);
                setSong(message.song);
            }
            const current = songRef.current;
            if (current && (visible || message.type === 'song')) {
                currentTime.set(message.clock.position);
                setLineIndex(findFoliaLine(current.lines, message.clock.position));
                videoRate.current = message.clock.rate;
                const element = videoRef.current;
                if (visible && element && element.readyState > 0) {
                    if (element.playbackRate !== videoRate.current) element.playbackRate = videoRate.current;
                    if (Math.abs(element.currentTime - message.clock.position) > 0.4) {
                        element.currentTime = Math.min(element.duration || Infinity, message.clock.position);
                    }
                }
            }
            setPlaying(message.clock.playing && visible);
        };
        // The host can finish loading the document before React installs its receiver.
        window.lxFoliaStart = () => send('ready', { typography: readFoliaTypographyBackup() });
        if (window.lxFoliaStartRequested) window.lxFoliaStart();
        return () => {
            delete window.lxFoliaStart;
            delete window.lxFoliaClassicRotation;
            delete window.lxFoliaReceive;
        };
    }, [clock, currentTime]);

    useEffect(() => {
        if (!song || !playing) return;
        let frame: number;
        const update = (now: number) => {
            const time = Math.min(clock.at(now), song.duration || Infinity);
            currentTime.set(time);
            setLineIndex(findFoliaLine(song.lines, time));
            frame = requestAnimationFrame(update);
        };
        frame = requestAnimationFrame(update);
        return () => cancelAnimationFrame(frame);
    }, [clock, currentTime, playing, song]);

    useEffect(() => {
        const onContextLoss = () => send('error', { message: 'WebGL context lost' });
        document.addEventListener('webglcontextlost', onContextLoss, true);
        return () => document.removeEventListener('webglcontextlost', onContextLoss, true);
    }, []);

    const theme = useMemo(() => {
        const dual = buildBuiltinDualTheme();
        return { ...(song?.isDaylight ? dual.light : dual.dark), animationIntensity: text.intensity,
            fontStyle: text.font, fontWeight: text.weight || undefined,
            fontFamilyStack: text.fontFallbacks, wordColors: text.wordColors,
            fontFamily: text.uploadedFont ? assets.font : undefined };
    }, [song?.isDaylight, text.intensity, text.font, text.weight, text.uploadedFont, text.fontFallbacks, text.wordColors, assets.font]);
    const subtitleTheme = useMemo(() => ({ ...theme, fontStyle: text.subtitleFont || theme.fontStyle,
        fontFamily: text.subtitleUploadedFont ? assets.font : text.subtitleFont ? undefined : theme.fontFamily,
        fontFamilyStack: text.subtitleFontFallbacks.length || text.subtitleFont || text.subtitleUploadedFont
            ? text.subtitleFontFallbacks : theme.fontFamilyStack,
        fontWeight: text.subtitleWeight || (text.subtitleFont ? undefined : theme.fontWeight) }),
    [theme, text.subtitleFont, text.subtitleUploadedFont, text.subtitleWeight, text.subtitleFontFallbacks, assets.font]);

    const blendEdges = song?.blendEdges;
    const songMode = song?.mode;
    const isDaylight = Boolean(song?.isDaylight);
    const edgeTones = blendEdges === 'left' && typeof sampledTone !== 'string' ? sampledTone : null;
    const edgeTone = (blendEdges === 'left' ? edgeTones?.[1] : typeof sampledTone === 'string' ? sampledTone : null)
        ?? theme.backgroundColor;
    useEffect(() => {
        setSampledTone(null);
    }, [blendEdges, isDaylight, songMode, background.mode, song?.trackId, song?.cover]);
    useEffect(() => {
        if (!blendEdges || !foreground) return;
        const sampleLeftEdge = blendEdges === 'left';
        const fallbackTone = theme.backgroundColor;
        const sample = document.createElement('canvas');
        sample.width = 8;
        sample.height = sampleLeftEdge ? 9 : 8;
        const context = sample.getContext('2d', { willReadFrequently: true });
        if (!context) return;
        const stage = stageRef.current;
        if (!stage) return;
        const read = (): string | FoliaEdgeTones | null => {
            if (document.hidden) return null;
            const backdrop = stage.querySelector<HTMLCanvasElement>('[data-lx-folia-backdrop] canvas');
            // A style may own its full-size scene; never sample a smaller overlay such as the spectrum.
            const scene = sampleLeftEdge && !backdrop
                ? stage.querySelector<HTMLCanvasElement>(`[data-visualizer-style="${songMode}"] canvas`) : null;
            const fullScene = scene && scene.clientWidth >= stage.clientWidth && scene.clientHeight >= stage.clientHeight;
            const source = backdrop ?? (fullScene ? scene : null);
            if (!source?.width || !source.height) return null;
            try {
                context.clearRect(0, 0, sample.width, sample.height);
                const sourceWidth = sampleLeftEdge ? Math.max(1, Math.round(source.width * 0.08)) : source.width;
                context.drawImage(source, 0, 0, sourceWidth, source.height, 0, 0, sample.width, sample.height);
                const pixels = context.getImageData(0, 0, sample.width, sample.height).data;
                // Judge stability using the unsmoothed sample, not the previous tone returned for empty pixels.
                const raw = sampleLeftEdge ? resolveFoliaEdgeTones(pixels, isDaylight, fallbackTone)
                    : resolveFoliaSampledTone(pixels, isDaylight);
                if (raw !== null) setSampledTone(previous => sampleLeftEdge
                    ? resolveFoliaEdgeTones(pixels, isDaylight, fallbackTone, typeof previous === 'string' ? null : previous)
                    : resolveFoliaSampledTone(pixels, isDaylight, typeof previous === 'string' ? previous : null));
                return raw;
            } catch {
                sample.width = 8; // reset tainted scratch surface; bounded retries handle transient read failures
                return null;
            }
        };
        const burst = createFoliaEdgeSampleBurst(read, {
            frame: cb => window.requestAnimationFrame(cb), cancelFrame: id => window.cancelAnimationFrame(id),
            delay: (cb, ms) => window.setTimeout(cb, ms), cancelDelay: id => window.clearTimeout(id),
        });
        const refresh = () => { if (!document.hidden) burst.restart(150); };
        const onVisibility = () => { if (document.hidden) burst.cancel(); else burst.restart(); };
        // ResizeObserver also covers changes to the lyric pane with unchanged screen orientation.
        let width = stage.clientWidth, height = stage.clientHeight;
        const onResize = () => {
            if (width === stage.clientWidth && height === stage.clientHeight) return;
            width = stage.clientWidth; height = stage.clientHeight;
            refresh();
        };
        const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onResize);
        observer?.observe(stage);
        window.addEventListener('resize', onResize);
        document.addEventListener('visibilitychange', onVisibility);
        onVisibility();
        return () => {
            burst.cancel();
            observer?.disconnect();
            window.removeEventListener('resize', onResize);
            document.removeEventListener('visibilitychange', onVisibility);
        };
    }, [blendEdges, foreground, playing, isDaylight, songMode, song?.trackId, song?.cover, background,
        sharedBackdrop, nomandImage, videoUrl, reducedMotion, text.staticRendering, theme.backgroundColor]);

    useEffect(() => {
        if (song?.blendEdges) send('background', { revision: song.revision, color: edgeTone, edgeTones });
    }, [song, edgeTone, edgeTones]);

    const seekLine = React.useCallback((time: number) => {
        if (song?.canSeek) send('seek', { time, revision: song.revision });
    }, [song]);
    const onTuningChange = React.useCallback((patch: object) => {
        const mode = songRef.current?.mode;
        const tuning = mode && !findCommunityStyle(mode) && getVisualizerTuning(mode as Parameters<typeof getVisualizerTuning>[0]);
        if (!tuning) return;
        const state = useVisualizerSettingsStore.getState() as unknown as Record<string, (value: object) => void>;
        state[tuning.settingsSetterKey]?.(patch);
    }, []);
    const revision = song?.revision;
    const styleFrame = React.useCallback<NonNullable<React.ContextType<typeof StyleFrameContext>>>((mode, content) => (
        <FoliaStyleFrame revision={mode === (findCommunityStyle(songMode) ? 'classic' : songMode) ? revision : undefined}>{content}</FoliaStyleFrame>
    ), [songMode, revision]);
    if (!song) return null;
    const statusBarInset = song.statusBarInset ?? 0;

    return (
        <div ref={stageRef} className="relative h-full w-full overflow-hidden" data-folia-lyric-surface="player"
            style={{ backgroundColor: externalPage ? 'transparent' : theme.backgroundColor,
                color: theme.primaryColor, colorScheme: song.isDaylight ? 'light' : 'dark' }}>
            {videoUrl && <video key={videoUrl} ref={videoRef} src={videoUrl} muted playsInline
                className="pointer-events-none absolute inset-0 h-full w-full object-cover"
                onLoadedMetadata={event => {
                    const element = event.currentTarget;
                    element.playbackRate = videoRate.current;
                    element.currentTime = Math.min(element.duration || Infinity, currentTime.get());
                }} />}
            {externalPage && <div aria-hidden="true" className="pointer-events-none absolute inset-0"
                style={{ background: 'linear-gradient(to bottom, rgba(0,0,0,0.15), rgba(0,0,0,0.35))' }} />}
            <HarmonyTopContext.Provider value={HARMONY_TOP_PX + statusBarInset}>
                <StyleFrameContext.Provider value={styleFrame}>
                    {!communityReady && <LyricRenderer
                        mode={builtInMode}
                        animateStyleSwitch={foreground && text.animateStyleSwitch && !reducedMotion}
                        currentTime={currentTime}
                        duration={song.duration}
                        currentLineIndex={lineIndex}
                        lines={song.lines}
                        theme={theme}
                        subtitleTheme={subtitleTheme}
                        lyricsFontScale={text.scale}
                        subtitleFontScale={text.subtitleScale}
                        subtitleOverlayLayout={text.layout}
                        subtitleOverlayOpacity={text.subtitleOpacity}
                        subtitleOverlayBackground={text.subtitleBackground}
                        subtitleUpcomingLyricsBlur={text.upcomingBlur}
                        showHarmonySubtitle={text.harmony}
                        harmonySubtitleBackground={text.harmonyBackground}
                        visualizerOpacity={settings.visualizerOpacity}
                        visualizerTunings={tunings}
                        onVisualizerTuningChange={onTuningChange}
                        monetPortraitImage={assets.monetPortraitImage}
                        cappellaCustomAvatarImages={assets.cappellaCustomAvatarImages}
                        cappellaCustomEmojiImages={assets.cappellaCustomEmojiImages}
                        background={background.mode === 'url' ? { ...background, transparent: true }
                            : background.mode === 'nomand' ? { ...background, lxNomandImage: nomandImage } : background}
                        staticMode={text.staticRendering}
                        backgroundStaticMode={reducedMotion || !playing}
                        isDaylight={song.isDaylight}
                        hideTranslationSubtitle={text.hideBottomSubtitle}
                        subtitleContentMode={text.subtitleContent === 'inherit' ? song.subtitles : text.subtitleContent}
                        showSubtitleTranslation={(text.subtitleContent === 'inherit' ? song.subtitles : text.subtitleContent) !== 'none'}
                        audioPower={audioPower}
                        audioBands={audioBands}
                        songTitle={song.title}
                        songArtist={song.artist}
                        songAlbum={song.album}
                        coverUrl={song.cover}
                        paused={!playing}
                        seed={song.title}
                        onLyricLineSeek={song.canSeek ? seekLine : undefined}
                    />}
                    {communityVisible && <CommunityFrame key={song.revision} song={song} time={currentTime} paused={!playing}
                        staticMode={false} visible={communityReady} index={lineIndex} theme={theme} scale={text.scale} power={audioPower} bands={audioBands}
                        cap={Number(useVisualizerSettingsStore.getState().visualizerFrameRate) || 30}
                        onAvailable={(ok, subtitles) => {
                            setAvailableRevision(ok ? song.revision : undefined);
                            setCommunityHostSubtitles(ok && Boolean(subtitles));
                            if (ok) send('first-frame', { revision: song.revision });
                        }} />}
                    {communityReady && communityHostSubtitles && <VisualizerSubtitleOverlay showText
                        activeLine={song.lines[lineIndex] ?? null}
                        recentCompletedLine={lineIndex < 0 ? [...song.lines].reverse().find(line => line.endTime <= currentTime.get()) ?? null : null}
                        nextLines={lineIndex < 0 ? song.lines.filter(line => line.startTime > currentTime.get()).slice(0, 2) : song.lines.slice(lineIndex + 1, lineIndex + 3)}
                        theme={theme} subtitleTheme={subtitleTheme} translationFontSize="1rem" upcomingFontSize="0.85rem"
                        subtitleFontScale={text.subtitleScale} subtitleOverlayLayout={text.layout}
                        subtitleOverlayOpacity={text.subtitleOpacity} subtitleOverlayBackground={text.subtitleBackground}
                        subtitleUpcomingLyricsBlur={text.upcomingBlur}
                        hideTranslationSubtitle={text.hideBottomSubtitle || (text.subtitleContent === 'inherit' ? song.subtitles : text.subtitleContent) === 'none'} />}
                </StyleFrameContext.Provider>
            </HarmonyTopContext.Provider>
            {blendEdges === 'left' ? (
                <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 z-20" data-folia-edge="left"
                    style={{ width: '10%', minWidth: 24, maxWidth: 80,
                        maskImage: LANDSCAPE_EDGE_FADE, WebkitMaskImage: LANDSCAPE_EDGE_FADE,
                        background: `linear-gradient(${(edgeTones ?? [edgeTone, edgeTone, edgeTone]).join(', ')})` }} />
            ) : blendEdges && (
                <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-20"
                    style={{ background: `linear-gradient(${edgeTone} 2px, transparent) top / 100% 28px no-repeat, linear-gradient(to top, ${edgeTone} 2px, transparent) bottom / 100% 28px no-repeat` }} />
            )}
        </div>
    );
}

function describePageError(error: unknown) {
    if (error instanceof Error && error.message) return error.message;
    if (typeof error === 'string' && error.trim()) return error;
    return '渲染脚本未提供错误详情';
}

window.addEventListener('error', (event) => send('error', { message: describePageError(event.error ?? event.message) }));
window.addEventListener('unhandledrejection', (event) => send('error', { message: describePageError(event.reason) }));
const root = createRoot(document.getElementById('root')!);
if (new URLSearchParams(location.search).has('settings')) {
    void import('./settings').then(({ default: Settings }) => {
        root.render(<RenderBoundary><Settings /></RenderBoundary>);
    }).catch((error) => send('error', { message: describePageError(error) }));
} else {
    useAppViewStore.getState().setView('player');
    root.render(<RenderBoundary><FoliaView /></RenderBoundary>);
}
