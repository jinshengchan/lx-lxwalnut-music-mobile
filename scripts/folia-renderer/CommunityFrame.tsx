import React, { useEffect, useRef, useState } from 'react';
import type { MotionValue } from 'framer-motion';
import { findCommunityStyle } from './communityCatalog';
import { communityStorage, decodeCommunityProgram, type CommunityProgram } from './communityPackage';
import type { FoliaSong } from './playback';
type Input = { song: FoliaSong; time: MotionValue<number>; paused: boolean; staticMode: boolean; index: number;
    theme: Record<string, unknown>; scale: number; power?: MotionValue<number>; bands?: Record<string, MotionValue<number>>;
    visible: boolean; onAvailable: (value: boolean, subtitles?: boolean) => void; cap: number };
export default function CommunityFrame(props: Input) {
    const iframe = useRef<HTMLIFrameElement>(null);
    const live = useRef(props);
    live.current = props;
    const [program, setProgram] = useState<CommunityProgram>();
    const [boot, setBoot] = useState(false);
    const [failed, setFailed] = useState(false);
    const started = useRef(false);
    const send = (data: object) => iframe.current?.contentWindow?.postMessage({ area: 'lx-community', ...data }, '*');
    const snapshot = () => {
        const p = live.current;
        return { position: p.time.get(), paused: p.paused, index: p.index, theme: p.theme, power: p.power?.get(), bands: p.bands ? Object.fromEntries(Object.entries(p.bands).map(([k,v]) => [k,v.get()])) : undefined };
    };
    useEffect(() => {
        let active = true;
        const style = findCommunityStyle(props.song.mode);
        const fail = () => { if (active) { setFailed(true); live.current.onAvailable(false); } };
        const timer = window.setTimeout(fail, 5000);
        const onMessage = (event: MessageEvent) => {
            if (event.source !== iframe.current?.contentWindow || event.origin !== 'null' || event.data?.area !== 'lx-community') return;
            if (event.data.type === 'boot') setBoot(true);
            else if (event.data.type === 'ready') { clearTimeout(timer); live.current.onAvailable(true, event.data.subtitles !== false); }
            else if (event.data.type === 'error') fail();
        };
        window.addEventListener('message', onMessage);
        if (style) void communityStorage<string>(style.mode, 'read').then(raw => {
            if (!raw) throw Error('missing');
            return decodeCommunityProgram(style, raw);
        }).then(p => { if (active) setProgram(p); }).catch(fail);
        else fail();
        return () => { active = false; clearTimeout(timer); window.removeEventListener('message', onMessage); };
    }, []);
    useEffect(() => {
        if (!boot || !program || started.current || failed) return;
        started.current = true;
        send({ type: 'mount', program, lines: props.song.lines, seed: String(props.song.trackId ?? 'community'),
            duration: props.song.duration, staticMode: props.staticMode, state: snapshot(), display: { lyricsFontScale: props.scale, subtitleFontScale: 1 } });
    }, [boot, program, failed]);
    useEffect(() => {
        if (!boot || !program || failed) return;
        let last = -Infinity;
        const tick = (change: boolean) => {
            const now = performance.now();
            if (!change && now - last < 1000 / Math.min(30, props.cap)) return;
            last = now;
            send({ type: 'tick', state: snapshot(), change });
        };
        tick(true);
        return props.time.on('change', () => tick(false));
    }, [boot, program, failed, props.time, props.paused, props.theme, props.cap, props.index]);
    if (failed || !program) return null;
    return <iframe ref={iframe} title="社区歌词样式" sandbox="allow-scripts" src="/community/index.html"
        className="absolute inset-0 w-full h-full border-0 pointer-events-none" style={{ visibility: props.visible ? 'visible' : 'hidden' }} />;
}
