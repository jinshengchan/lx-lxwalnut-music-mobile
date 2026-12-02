import React, { Suspense, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import i18n from '../src/i18n/config';
import { buildBuiltinDualTheme } from '../src/hooks/themeControllerState';
import { getVisualizerRegistryEntry } from '../src/components/visualizer/registry';
import { getVisualizerModeLabel } from '../src/utils/visualizerModeLabel';
import { getVisualizerBackgroundRegistryEntry, getVisualizerBackgroundModeLabel } from '../src/components/visualizer/backgrounds/registry';
import { backgroundTuningActions, collectVisualizerTunings, getVisualizerTuning } from '../src/components/visualizer/tuningRegistry';
import SubtitleOverlayRowsSetting from '../src/components/visualizer/window/SubtitleOverlayRowsSetting';
import { useVisualizerSettingsStore } from '../src/stores/useVisualizerSettingsStore';
import { LYRIC_RENDER_SCALES, LYRIC_ANTIALIAS_MODES, DEFAULT_LYRIC_RENDER_QUALITY } from '../src/utils/lyricRenderQuality';
import { VISUALIZER_FRAME_RATE_OPTIONS } from '../src/utils/frameRateLimiter';
import type { VisualizerBackgroundMode } from '../src/types';
import { PlayerState } from '../src/types';
import { usePlaybackStore } from '../src/stores/usePlaybackStore';
import { uploadAndRegisterLyricsFont } from '../src/services/customLyricsFont';
import { FOLIA_MODES, type FoliaMode } from './playback';
import { defaultTypography, getFoliaBackground, getFoliaSettings, readFoliaTypographyBackup, saveFoliaTypography, settingsChannel, syncFoliaSong, type PlaybackDetails, useFoliaTypography } from './preferences';
import { createFoliaTypographyBackup } from './typography';
import { useFoliaAssets } from './assets';
import './settings.css';

type SettingsState = { mode: 'native' | FoliaMode; random: boolean; pool: FoliaMode[]; isDaylight: boolean; translation: boolean; romanization: boolean };
declare global {
    interface Window {
        lxFoliaSettings?: (state: SettingsState) => void;
        lxFoliaSpectrumPermission?: (granted: boolean) => void;
        lxFoliaEditorSong?: (song: PlaybackDetails) => void;
        lxFoliaEditorClock?: (time: number, playing: boolean) => void;
    }
}
const tabs = ['样式', '背景', '文字', '性能'] as const;
const backgrounds = ['latent', 'common', 'monet', 'nomand', 'sora', 'particles', 'sonic', 'mv', 'url'] as const;
function post(message: object) {
    window.ReactNativeWebView?.postMessage(JSON.stringify(message));
}
function Choice<T extends string | number>({ label, value, choices, change, name }: {
    label: string; value: T; choices: readonly T[]; change: (value: T) => void; name?: (value: T) => string;
}) {
    return <label className="lx-row">{label}<select value={value} onChange={event => {
        const next = choices.find(item => String(item) === event.target.value);
        if (next !== undefined) change(next);
    }}>{choices.map(item => <option key={item} value={item}>{name?.(item) ?? item}</option>)}</select></label>;
}
function Range({ label, value, min, max, step, change }: {
    label: string; value: number; min: number; max: number; step: number; change: (value: number) => void;
}) {
    return <label className="lx-row">{label}<span>{value}</span>
        <input type="range" min={min} max={max} step={step} value={value} onChange={e => change(e.target.valueAsNumber)} />
    </label>;
}
const Toggle = ({ label, checked, change }: { label: string; checked: boolean; change: (checked: boolean) => void }) =>
    <label className="lx-row">{label}<input type="checkbox" checked={checked} onChange={e => change(e.target.checked)} /></label>;
const fonts = ['sans', 'serif', 'mono'] as const;
const fontName = (font: string) => ({ sans: '无衬线', serif: '衬线', mono: '等宽', '': '跟随主歌词' })[font] ?? font;

export default function Settings() {
    const [state, setState] = useState<SettingsState>();
    const [tab, setTab] = useState<typeof tabs[number]>('样式');
    const settings = useVisualizerSettingsStore();
    const [text, setText] = useFoliaTypography();
    const assets = useFoliaAssets();
    const [fontError, setFontError] = useState('');
    const assetStamp = JSON.stringify([assets.storedMonetBackgroundImage?.id, assets.storedMonetPortraitImage?.id,
        assets.storedCappellaAvatarPack.map(item => item.id), assets.storedCappellaEmojiPack.map(item => item.id), assets.font]);
    const { t } = useTranslation();
    const baseTheme = useMemo(() => buildBuiltinDualTheme(), []);
    const theme = state?.isDaylight ? baseTheme.light : baseTheme.dark;
    useLayoutEffect(() => {
        window.lxFoliaSettings = setState;
        window.lxFoliaEditorSong = syncFoliaSong;
        window.lxFoliaEditorClock = (time, playing) => {
            usePlaybackStore.getState().setPlayerState(playing ? PlayerState.PLAYING : PlayerState.PAUSED);
            window.dispatchEvent(new CustomEvent('kinetic:time', { detail: { time } }));
        };
        const seek = (event: Event) => post({ type: 'editor-seek', time: (event as CustomEvent).detail?.time });
        const play = (event: Event) => post({ type: 'editor-playing', playing: (event as CustomEvent).detail?.playing });
        window.addEventListener('kinetic:seek', seek);
        window.addEventListener('kinetic:toggle-play', play);
        void i18n.changeLanguage('zh-CN');
        post({ type: 'settings-ready', typography: readFoliaTypographyBackup() });
        return () => {
            delete window.lxFoliaSettings;
            delete window.lxFoliaEditorSong;
            delete window.lxFoliaEditorClock;
            window.removeEventListener('kinetic:seek', seek);
            window.removeEventListener('kinetic:toggle-play', play);
        };
    }, []);
    useEffect(() => {
        const channel = new BroadcastChannel(settingsChannel);
        const publish = () => channel.postMessage({ settings: getFoliaSettings(useVisualizerSettingsStore.getState()), text });
        channel.onmessage = event => { if (event.data === 'request') publish(); };
        publish();
        return () => channel.close();
    }, [settings, text]);
    useEffect(() => {
        const channel = new BroadcastChannel(settingsChannel);
        channel.postMessage('assets');
        channel.close();
    }, [assetStamp]);

    const updateText = (patch: Partial<typeof text>) => {
        const next = { ...text, ...patch };
        saveFoliaTypography(next);
        setText(next);
        const typography = createFoliaTypographyBackup(next);
        if (JSON.stringify(typography) !== JSON.stringify(createFoliaTypographyBackup(text))) {
            post({ type: 'settings-typography', typography });
        }
    };
    useEffect(() => {
        window.lxFoliaSpectrumPermission = spectrum => updateText({ spectrum });
        return () => { delete window.lxFoliaSpectrumPermission; };
    }, [text]);
    if (!state) return null;
    const savedBackground = getFoliaBackground(settings);
    const config = { ...savedBackground, customImage: assets.monetBackgroundImage,
        common: { ...savedBackground.common, useCoverColorBg: text.coverColor } };
    const mode = state.mode;
    const entry = mode === 'native' ? null : getVisualizerRegistryEntry(mode);
    const tuner = entry && getVisualizerTuning(entry.mode);
    const actions = settings as unknown as Record<string, any>;
    const background = getVisualizerBackgroundRegistryEntry(config.mode ?? 'latent');
    const bgActions = {
        common: {
            onCoverColorChange: (coverColor: boolean) => updateText({ coverColor }),
            onOpacityChange: settings.handleSetBackgroundOpacity,
            onDisableVignetteChange: settings.handleToggleDisableVisualizerVignette,
            onDisableGeometricChange: settings.handleToggleDisableVisualizerGeometricBackground,
        },
        url: {
            onAdd: settings.handleAddUrlBackgroundItem,
            onUpdate: settings.handleUpdateUrlBackgroundItem,
            onDelete: settings.handleDeleteUrlBackgroundItem,
            onSelect: settings.handleSetUrlBackgroundSelectedId,
        },
        customImage: {
            onUpload: settings.handleUploadMonetBackgroundImage,
            onClear: settings.handleClearMonetBackgroundImage,
            isLoading: assets.isLoadingMonetBackgroundImage,
        },
        ...backgroundTuningActions(actions),
    };
    const panel = { t, theme: { ...theme, animationIntensity: text.intensity }, isDaylight: state.isDaylight,
        controlCardBg: 'var(--st-card)', rangeInputClass: 'w-full' };
    const reset = () => {
        switch (tab) {
            case '样式':
                updateText({ intensity: defaultTypography.intensity });
                if (tuner?.settingsResetterKey) actions[tuner.settingsResetterKey]?.();
                break;
            case '背景':
                background.resetSettings?.(bgActions);
                settings.handleResetVisualizerBackgroundMode();
                updateText({ spectrum: false, coverColor: false });
                break;
            case '文字':
                updateText({ ...defaultTypography, intensity: text.intensity, reducedMotion: text.reducedMotion,
                    spectrum: text.spectrum, coverColor: text.coverColor });
                settings.handleSetVisualizerOpacity(1);
                break;
            case '性能':
                settings.handleSetVisualizerFrameRate(30);
                settings.handleSetLyricRenderQuality(DEFAULT_LYRIC_RENDER_QUALITY);
                settings.handleToggleGlowBlurQuantize(false);
                updateText({ reducedMotion: false });
                break;
        }
    };
    return <main className={`lx-settings ${state.isDaylight ? 'lx-light' : ''}`}>
        <nav aria-label="Folia 设置分类">{tabs.map(item =>
            <button key={item} type="button" aria-pressed={tab === item} onClick={() => setTab(item)}>{item}</button>)}</nav>
        <section aria-label={tab}>
            <button type="button" className="lx-reset" onClick={reset}>恢复本页默认</button>
            {tab === '样式' && <>
                <Choice label="歌词样式" choices={['native', 'random', ...FOLIA_MODES] as const} value={state.random ? 'random' : mode}
                    name={id => id === 'native' ? '原生' : id === 'random' ? '随机' : getVisualizerModeLabel(id, t)}
                    change={id => {
                        setState({ ...state, mode: id === 'random' ? mode : id, random: id === 'random' });
                        post({ type: 'settings-mode', mode: id });
                    }} />
                <div className="lx-row"><span className="lx-row-label">动效强度</span>
                    <div className="lx-segments" role="group" aria-label="动效强度">
                        {(['calm', 'normal', 'chaotic'] as const).map(intensity =>
                            <button key={intensity} type="button" aria-pressed={text.intensity === intensity}
                                onClick={() => updateText({ intensity })}>{t(`animation.${intensity}`)}</button>)}
                    </div>
                </div>
                {state.random && <details><summary>随机候选 · {state.pool.length}/{FOLIA_MODES.length}</summary>
                    {FOLIA_MODES.map(id => <Toggle key={id} label={getVisualizerModeLabel(id, t)} checked={state.pool.includes(id)} change={on => {
                        const pool = on ? [...state.pool, id] : state.pool.filter(item => item !== id);
                        if (!pool.length) return;
                        setState({ ...state, pool });
                        post({ type: 'settings-pool', pool });
                    }} />)}
                </details>}
                <Suspense fallback={null}>{entry?.renderSettingsPanel?.({ ...panel, settings: { ...settings, ...assets },
                    tuning: tuner?.read(collectVisualizerTunings(actions)),
                    onTuningChange: patch => { if (tuner) actions[tuner.settingsSetterKey]?.(patch); } })}</Suspense>
            </>}
            {tab === '背景' && <>
                <Choice<VisualizerBackgroundMode> label="背景类型" value={config.mode ?? 'latent'} choices={backgrounds}
                    name={id => getVisualizerBackgroundModeLabel(id, t)} change={settings.handleSetVisualizerBackgroundMode} />
                {entry?.background === false && <p>此样式使用自带背景</p>}
                {background.mode === 'sonic' && <Toggle label="实时频谱" checked={text.spectrum} change={enabled => {
                    if (enabled) post({ type: 'settings-spectrum-permission' });
                    else updateText({ spectrum: false });
                }} />}
                {background.mode === 'mv' ? <p>仅歌曲有可播放的 MV 时显示，视频静音并跟随歌词时间。</p> :
                    <Suspense fallback={null}>{background.renderSettingsPanel?.({ ...panel, config, actions: bgActions })}</Suspense>}
            </>}
            {tab === '文字' && <>
                <h3>主歌词</h3>
                <Choice label="字体" value={text.font} choices={fonts} name={fontName} change={font => updateText({ font })} />
                <label className="lx-row">导入字体<input type="file" accept=".ttf,.otf,.woff,.woff2" onChange={event => {
                    const file = event.currentTarget.files?.[0];
                    if (!file) return;
                    void uploadAndRegisterLyricsFont(file).then(({ meta }) => {
                        assets.setFont(meta.family);
                        setFontError('');
                    }).catch(error => setFontError(String(error)));
                }} /></label>
                {fontError && <p role="status">{fontError}</p>}
                {assets.font && <Toggle label="主歌词使用导入字体" checked={text.uploadedFont} change={uploadedFont => updateText({ uploadedFont })} />}
                <Range label="字号倍率" value={text.scale} min={0.5} max={2} step={0.05} change={scale => updateText({ scale })} />
                <Range label="字重（0 为自动）" value={text.weight} min={0} max={900} step={100} change={weight => updateText({ weight })} />
                <Range label="透明度" value={settings.visualizerOpacity} min={0.2} max={1} step={0.05} change={settings.handleSetVisualizerOpacity} />
                <h3>字幕</h3>
                <Toggle label="显示翻译" checked={Boolean(state.translation)} change={translation => {
                    setState({ ...state, translation });
                    post({ type: 'settings-subtitles', translation, romanization: Boolean(state.romanization) });
                }} />
                <Toggle label="显示罗马音" checked={Boolean(state.romanization)} change={romanization => {
                    setState({ ...state, romanization });
                    post({ type: 'settings-subtitles', translation: Boolean(state.translation), romanization });
                }} />
                <Choice label="字幕字体" value={text.subtitleFont} choices={['', ...fonts]} name={fontName}
                    change={subtitleFont => updateText({ subtitleFont })} />
                {assets.font && <Toggle label="字幕使用导入字体" checked={text.subtitleUploadedFont}
                    change={subtitleUploadedFont => updateText({ subtitleUploadedFont })} />}
                <Range label="字幕字号倍率" value={text.subtitleScale} min={0.5} max={2} step={0.05} change={subtitleScale => updateText({ subtitleScale })} />
                <Range label="字幕字重（0 为自动）" value={text.subtitleWeight} min={0} max={900} step={100} change={subtitleWeight => updateText({ subtitleWeight })} />
                <SubtitleOverlayRowsSetting layout={text.layout ?? 'current+translation'} onChange={layout => updateText({ layout })} t={t} />
                <Range label="字幕透明度" value={text.subtitleOpacity} min={0.2} max={1} step={0.05}
                    change={subtitleOpacity => updateText({ subtitleOpacity })} />
                <Toggle label="字幕底色" checked={text.subtitleBackground} change={subtitleBackground => updateText({ subtitleBackground })} />
                <Toggle label="即将播放的歌词虚化" checked={text.upcomingBlur} change={upcomingBlur => updateText({ upcomingBlur })} />
                <Toggle label="显示和声字幕" checked={text.harmony} change={harmony => updateText({ harmony })} />
                {text.harmony && <Toggle label="和声字幕底色" checked={text.harmonyBackground}
                    change={harmonyBackground => updateText({ harmonyBackground })} />}
            </>}
            {tab === '性能' && <>
                <Choice label="渲染帧率" value={settings.visualizerFrameRate} choices={[...VISUALIZER_FRAME_RATE_OPTIONS, 'off']}
                    name={rate => rate === 'off' ? '不限帧' : `${rate} 帧`} change={settings.handleSetVisualizerFrameRate} />
                <Choice label="渲染倍率" value={settings.lyricRenderQuality.scale} choices={LYRIC_RENDER_SCALES}
                    name={scale => `${Math.round(scale * 100)}%`} change={scale => settings.handleSetLyricRenderQuality({ scale })} />
                <Choice label="抗锯齿" value={settings.lyricRenderQuality.antialias} choices={LYRIC_ANTIALIAS_MODES}
                    name={id => ({ auto: '自动', on: '开启', off: '关闭' })[id]} change={antialias => settings.handleSetLyricRenderQuality({ antialias })} />
                <Toggle label="减少动效" checked={text.reducedMotion} change={reducedMotion => updateText({ reducedMotion })} />
                <Toggle label="优化辉光渲染" checked={settings.glowBlurQuantize} change={settings.handleToggleGlowBlurQuantize} />
            </>}
        </section>
    </main>;
}
