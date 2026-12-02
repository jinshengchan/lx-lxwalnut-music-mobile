import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useMotionValue } from 'framer-motion';
// Install Pixi's non-eval shader and uniform sync before a renderer starts under the WebView CSP.
import 'pixi.js/unsafe-eval';
import VisualizerRenderer from '../src/components/visualizer/VisualizerRenderer';
import { useVisualizerSettingsStore } from '../src/stores/useVisualizerSettingsStore';
import { MOTION_SURFACE_IDS, useMotionSettingsStore } from '../src/stores/useMotionSettingsStore';
import { collectVisualizerTunings } from '../src/components/visualizer/tuningRegistry';
import { getVisualizerRegistryEntry } from '../src/components/visualizer/registry';
import { setGlobalVisualizerFrameRate } from '../src/utils/frameRateLimiter';
import { setGlowBlurQuantized } from '../src/utils/glowBlurQuantize';
import { applyFoliaFrameRate, getFoliaBackground, readFoliaTypographyBackup, settingsChannel, syncFoliaSong, useFoliaTypography } from './preferences';
import { useFoliaAssets } from './assets';
import { buildBuiltinDualTheme } from '../src/hooks/themeControllerState';
import { useBridgedAudio } from '../src/entries/useWallpaperBridgedAudio';
import '../src/index.css';
import { createFoliaClock, findFoliaLine, isFoliaExternalPage, resolveFoliaSampledTone, type FoliaMessage, type FoliaSong } from './playback';

// Use the same mobile cap for the shared animation queue and Kinetic's separate iframe.
applyFoliaFrameRate();
const LyricRenderer = React.memo(VisualizerRenderer);

declare global {
    interface Window {
        ReactNativeWebView?: { postMessage(message: string): void };
        lxFoliaReceive?: (message: string) => void;
        lxFoliaVideo?: (trackId: string, url: string) => void;
    }
}

function send(type: string, detail?: object) {
    window.ReactNativeWebView?.postMessage(JSON.stringify({ type, ...detail }));
}

class RenderBoundary extends React.Component<React.PropsWithChildren, { failed: boolean }> {
    state = { failed: false };

    static getDerivedStateFromError() {
        return { failed: true };
    }

    componentDidCatch(error: Error) {
        send('error', { message: error.message });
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
    const videoRef = useRef<HTMLVideoElement>(null);
    const videoRate = useRef(1);
    const [video, setVideo] = useState<{ trackId: string; url: string }>();
    const [foreground, setForeground] = useState(true);
    const stageRef = useRef<HTMLDivElement>(null);
    const [sampledTone, setSampledTone] = useState<string | null>(null);
    const settings = useVisualizerSettingsStore();
    const [text, setText] = useFoliaTypography();
    const assets = useFoliaAssets();
    const background = useMemo(() => {
        const config = getFoliaBackground(settings);
        return { ...config, customImage: assets.monetBackgroundImage, common: { ...config.common, useCoverColorBg: text.coverColor } };
    }, [settings, assets.monetBackgroundImage, text.coverColor]);
    const tunings = useMemo(() => collectVisualizerTunings(settings as unknown as Record<string, unknown>), [settings]);
    const sharedBackdrop = Boolean(song && getVisualizerRegistryEntry(song.mode).background !== false);
    const embeddedUrl = sharedBackdrop && background.mode === 'url'
        ? background.url?.items?.find(item => item.id === background.url?.selectedId)?.url : undefined;
    const externalPage = isFoliaExternalPage(embeddedUrl) ? embeddedUrl : undefined;
    const showVideo = sharedBackdrop && background.mode === 'mv' && Boolean(song?.trackId);
    const videoUrl = showVideo && video?.trackId === song?.trackId ? video?.url : undefined;

    useLayoutEffect(() => {
        window.lxFoliaVideo = (trackId, url) => {
            if (trackId === songRef.current?.trackId && /^https:\/\//.test(url)) setVideo({ trackId, url });
        };
        return () => { delete window.lxFoliaVideo; };
    }, []);
    useEffect(() => {
        send('mv-background', { enabled: showVideo });
        if (!showVideo) setVideo(undefined);
    }, [showVideo]);
    useLayoutEffect(() => {
        document.documentElement.toggleAttribute('data-lx-folia-external-page', Boolean(externalPage));
        send('url-background', { url: externalPage ?? null });
        return () => { document.documentElement.removeAttribute('data-lx-folia-external-page'); };
    }, [externalPage]);
    const captureSpectrum = sharedBackdrop && background.mode === 'sonic' && text.spectrum;
    useEffect(() => { send('spectrum-background', { enabled: captureSpectrum }); }, [captureSpectrum]);
    useEffect(() => {
        const motion = useMotionSettingsStore.getState();
        MOTION_SURFACE_IDS.forEach(surface => {
            if (motion.reducedMotionSurfaces[surface] !== text.reducedMotion) {
                motion.handleToggleReducedMotionSurface(surface, text.reducedMotion);
            }
        });
    }, [text.reducedMotion]);
    useEffect(() => {
        const element = videoRef.current;
        if (playing) void element?.play().catch(() => {});
        else element?.pause();
    }, [playing, videoUrl]);

    useEffect(() => {
        const channel = new BroadcastChannel(settingsChannel);
        channel.onmessage = ({ data }) => {
            if (!data?.settings || !data.text) return;
            const rate = data.settings.visualizerFrameRate;
            if (rate !== useVisualizerSettingsStore.getState().visualizerFrameRate) setGlobalVisualizerFrameRate(rate);
            if (typeof data.settings.glowBlurQuantize === 'boolean') setGlowBlurQuantized(data.settings.glowBlurQuantize);
            useVisualizerSettingsStore.setState(data.settings);
            setText(data.text);
        };
        channel.postMessage('request');
        return () => channel.close();
    }, [setText]);

    useLayoutEffect(() => {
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
            if (current && visible) {
                currentTime.set(message.clock.position);
                setLineIndex(findFoliaLine(current.lines, message.clock.position));
                videoRate.current = message.clock.rate;
                const element = videoRef.current;
                if (element && element.readyState > 0) {
                    if (element.playbackRate !== videoRate.current) element.playbackRate = videoRate.current;
                    if (Math.abs(element.currentTime - message.clock.position) > 0.4) {
                        element.currentTime = Math.min(element.duration || Infinity, message.clock.position);
                    }
                }
            }
            setPlaying(message.clock.playing && visible);
        };
        send('ready', { typography: readFoliaTypographyBackup() });
        return () => { delete window.lxFoliaReceive; };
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
            fontFamily: text.uploadedFont ? assets.font : undefined };
    }, [song?.isDaylight, text.intensity, text.font, text.weight, text.uploadedFont, assets.font]);
    const subtitleTheme = useMemo(() => ({ ...theme, fontStyle: text.subtitleFont || theme.fontStyle,
        fontFamily: text.subtitleUploadedFont ? assets.font : text.subtitleFont ? undefined : theme.fontFamily,
        fontWeight: text.subtitleWeight || (text.subtitleFont ? undefined : theme.fontWeight) }),
    [theme, text.subtitleFont, text.subtitleUploadedFont, text.subtitleWeight, assets.font]);

    const blendEdges = Boolean(song?.blendEdges);
    const isDaylight = Boolean(song?.isDaylight);
    const edgeTone = sampledTone ?? theme.backgroundColor;
    useEffect(() => {
        setSampledTone(null);
    }, [blendEdges, isDaylight, song?.mode, background.mode]);
    useEffect(() => {
        if (!blendEdges || !foreground) return;
        const sample = document.createElement('canvas');
        sample.width = sample.height = 8;
        const context = sample.getContext('2d', { willReadFrequently: true });
        if (!context) return;
        let timer: number;
        let frame: number;
        const read = () => {
            // The first canvas is the base background. Lyrics, subtitles and overlays are outside this layer.
            const source = stageRef.current?.querySelector<HTMLCanvasElement>('[data-lx-folia-backdrop] canvas');
            if (!document.hidden && source?.width && source.height) {
                try {
                    context.clearRect(0, 0, 8, 8);
                    context.drawImage(source, 0, 0, 8, 8);
                    const pixels = context.getImageData(0, 0, 8, 8).data;
                    setSampledTone(previous => resolveFoliaSampledTone(pixels, isDaylight, previous) ?? previous);
                } catch {
                    // Reset the scratch canvas after a read error so a later cover can be sampled.
                    sample.width = 8;
                    setSampledTone(null);
                }
            }
            timer = window.setTimeout(() => { frame = requestAnimationFrame(read); }, playing ? 900 : 2400);
        };
        // Sample in a frame, before the WebGL drawing buffer can be cleared for presentation.
        frame = requestAnimationFrame(read);
        return () => {
            cancelAnimationFrame(frame);
            clearTimeout(timer);
        };
    }, [blendEdges, foreground, playing, isDaylight, song?.mode, background.mode]);

    useEffect(() => {
        if (song?.blendEdges) send('background', { revision: song.revision, color: edgeTone });
    }, [song, edgeTone]);

    const seekLine = React.useCallback((time: number) => {
        if (song?.canSeek) send('seek', { time, revision: song.revision });
    }, [song]);
    if (!song) return null;

    return (
        <div ref={stageRef} className="relative h-full w-full overflow-hidden" data-folia-lyric-surface="player"
            style={{ backgroundColor: externalPage ? 'transparent' : theme.backgroundColor, color: theme.primaryColor, colorScheme: song.isDaylight ? 'light' : 'dark' }}>
            {videoUrl && <video key={videoUrl} ref={videoRef} src={videoUrl} muted playsInline
                className="pointer-events-none absolute inset-0 h-full w-full object-cover"
                onLoadedMetadata={event => {
                    const element = event.currentTarget;
                    element.playbackRate = videoRate.current;
                    element.currentTime = Math.min(element.duration || Infinity, currentTime.get());
                }} />}
            <LyricRenderer
                mode={song.mode}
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
                monetPortraitImage={assets.monetPortraitImage}
                cappellaCustomAvatarImages={assets.cappellaCustomAvatarImages}
                cappellaCustomEmojiImages={assets.cappellaCustomEmojiImages}
                background={background.mode === 'url' ? { ...background, transparent: true } : background}
                backgroundStaticMode={text.reducedMotion}
                isDaylight={song.isDaylight}
                subtitleContentMode={song.subtitles}
                showSubtitleTranslation={song.subtitles !== 'none'}
                audioPower={audioPower}
                audioBands={audioBands}
                songTitle={song.title}
                songArtist={song.artist}
                songAlbum={song.album}
                coverUrl={song.cover}
                paused={!playing}
                seed={song.title}
                onLyricLineSeek={song.canSeek ? seekLine : undefined}
            />
            {song.blendEdges && (
                <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-20"
                    style={{ background: `linear-gradient(${edgeTone} 2px, transparent) top / 100% 28px no-repeat, linear-gradient(to top, ${edgeTone} 2px, transparent) bottom / 100% 28px no-repeat` }} />
            )}
        </div>
    );
}

window.addEventListener('error', (event) => send('error', { message: event.message }));
window.addEventListener('unhandledrejection', (event) => send('error', { message: String(event.reason) }));
const root = createRoot(document.getElementById('root')!);
if (new URLSearchParams(location.search).has('settings')) {
    void import('./settings').then(({ default: Settings }) => {
        root.render(<RenderBoundary><Settings /></RenderBoundary>);
    }).catch((error) => send('error', { message: String(error) }));
} else {
    root.render(<RenderBoundary><FoliaView /></RenderBoundary>);
}
