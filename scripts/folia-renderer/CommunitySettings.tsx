import React, { useEffect, useRef, useState } from 'react';
import { COMMUNITY_STYLES, findCommunityStyle, type CommunityMode } from './communityCatalog';
import { communityStorage, decodeCommunityProgram } from './communityPackage';

declare global {
    interface Window {
        lxFoliaCommunityDownloaded?: (mode: CommunityMode, base64: string | null, done?: boolean) => void;
    }
}

export default function CommunitySettings({ selected, onMode }: { selected?: string; onMode: (mode: CommunityMode | 'classic') => void }) {
    const [available, setAvailable] = useState<boolean>();
    const [installed, setInstalled] = useState(new Set<string>());
    const [busy, setBusy] = useState<CommunityMode>();
    const [notice, setNotice] = useState('');
    const pending = useRef<CommunityMode>();
    const download = useRef('');
    useEffect(() => {
        let active = true;
        void fetch('/community/index.html', { cache: 'no-store' }).then(r => { if (active) setAvailable(r.ok && Boolean(crypto.subtle) && HTMLScriptElement.supports?.('importmap') === true); }, () => { if (active) setAvailable(false); });
        void Promise.all(COMMUNITY_STYLES.map(async s => (await communityStorage(s.mode, 'read')) ? s.mode : null))
            .then(keys => { if (active) setInstalled(new Set(keys.filter(x => x !== null))); })
            .catch(() => { if (active) setNotice('无法读取已安装样式'); });
        return () => { active = false; };
    }, []);
    useEffect(() => {
        let active = true;
        window.lxFoliaCommunityDownloaded = async (mode, chunk, done = true) => {
            if (mode !== pending.current) return;
            const style = findCommunityStyle(mode);
            try {
                if (!style || !chunk) throw Error('下载失败，请重试');
                download.current += chunk;
                if (download.current.length > 4 * Math.ceil(style.size / 3)) throw Error('下载不完整');
                if (!done) return;
                const base64 = download.current;
                download.current = '';
                await decodeCommunityProgram(style, base64);
                if (!active) return;
                await communityStorage(mode, 'write', base64);
                if (!active) return;
                setInstalled(prev => new Set([...prev, mode]));
                setNotice(`${style.label}已安装，可点使用。`);
            } catch (error) {
                if (active) setNotice(error instanceof Error ? error.message : '安装失败');
                done = true;
            } finally {
                if (active && done) { pending.current = undefined; download.current = ''; setBusy(undefined); }
            }
        };
        return () => { active = false; delete window.lxFoliaCommunityDownloaded; };
    }, []);
    return <details>
        <summary>社区样式（实验）</summary>
        <p>仅列出 LX 已验证的 Folium 版本。下载后可离线使用。</p>
        {available === false && <p>此设备的 Android WebView 不支持隔离社区样式。</p>}
        {notice && <p role="status">{notice}</p>}
        {COMMUNITY_STYLES.map(style => <div key={style.mode} className="lx-row">
            <span>{style.label}</span>
            {installed.has(style.mode) ? <>
                <button type="button" disabled={selected === style.mode} onClick={() => onMode(style.mode)}>{selected === style.mode ? '使用中' : '使用'}</button>
                <button type="button" onClick={() => {
                    void communityStorage(style.mode, 'delete').then(() => {
                        setInstalled(prev => { const next = new Set(prev); next.delete(style.mode); return next; });
                        if (selected === style.mode) onMode('classic');
                    }).catch(() => setNotice('无法移除样式'));
                }}>移除</button>
            </> : <button type="button" disabled={!available || Boolean(busy)} onClick={() => {
                if (!window.ReactNativeWebView) { setNotice('请在 LX 安卓客户端安装'); return; }
                pending.current = style.mode;
                download.current = '';
                setBusy(style.mode);
                setNotice('');
                window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'community-download', mode: style.mode }));
            }}>{busy === style.mode ? '下载中…' : '下载'}</button>}
        </div>)}
    </details>;
}
