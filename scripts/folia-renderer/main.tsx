import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useMotionValue } from 'framer-motion';
// Install Pixi's non-eval shader and uniform sync before a renderer starts under the WebView CSP.
import 'pixi.js/unsafe-eval';
import VisualizerRenderer from '../src/components/visualizer/VisualizerRenderer';
import { buildBuiltinDualTheme } from '../src/hooks/themeControllerState';
import { useBridgedAudio } from '../src/entries/useWallpaperBridgedAudio';
import '../src/index.css';
import { createFoliaClock, findFoliaLine, type FoliaMessage, type FoliaSong } from './playback';

declare global {
    interface Window {
        ReactNativeWebView?: { postMessage(message: string): void };
        lxFoliaReceive?: (message: string) => void;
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

    useLayoutEffect(() => {
        window.lxFoliaReceive = (raw) => {
            const message: FoliaMessage = JSON.parse(raw);
            const now = performance.now();
            if (message.type === 'clock' && message.clock.revision !== songRef.current?.revision) return;
            if (!clock.accept(message.clock, now)) return;
            if (message.type === 'song') {
                songRef.current = message.song;
                setSong(message.song);
            }
            const current = songRef.current;
            if (current) {
                currentTime.set(message.clock.position);
                setLineIndex(findFoliaLine(current.lines, message.clock.position));
            }
            setPlaying(message.clock.playing);
        };
        send('ready');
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
        return song?.isDaylight ? dual.light : dual.dark;
    }, [song?.isDaylight]);

    useEffect(() => {
        if (song?.blendEdges) send('background', { revision: song.revision, color: theme.backgroundColor });
    }, [song, theme.backgroundColor]);

    if (!song) return null;

    return (
        <div className="relative h-full w-full overflow-hidden" data-folia-lyric-surface="player"
            style={{ backgroundColor: theme.backgroundColor, color: theme.primaryColor, colorScheme: song.isDaylight ? 'light' : 'dark' }}>
            <VisualizerRenderer
                mode={song.mode}
                currentTime={currentTime}
                duration={song.duration}
                currentLineIndex={lineIndex}
                lines={song.lines}
                theme={theme}
                subtitleTheme={theme}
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
                onLyricLineSeek={song.canSeek ? (time) => send('seek', { time, revision: song.revision }) : undefined}
            />
            {song.blendEdges && (
                <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-20"
                    style={{ background: `linear-gradient(${theme.backgroundColor} 2px, transparent) top / 100% 28px no-repeat, linear-gradient(to top, ${theme.backgroundColor} 2px, transparent) bottom / 100% 28px no-repeat` }} />
            )}
        </div>
    );
}

window.addEventListener('error', (event) => send('error', { message: event.message }));
window.addEventListener('unhandledrejection', (event) => send('error', { message: String(event.reason) }));
createRoot(document.getElementById('root')!).render(<RenderBoundary><FoliaView /></RenderBoundary>);
