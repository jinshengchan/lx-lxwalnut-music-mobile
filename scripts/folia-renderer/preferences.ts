import { useState } from 'react';
import type { SubtitleOverlayLayout, Theme } from '../src/types';
import { selectVisualizerSettingsSnapshot, useVisualizerSettingsStore } from '../src/stores/useVisualizerSettingsStore';
import { backgroundTuningConfig } from '../src/components/visualizer/tuningRegistry';
import type { VisualizerBackgroundConfig } from '../src/components/visualizer/backgrounds/definition';
import { parseVisualizerFrameRate, setGlobalVisualizerFrameRate, VISUALIZER_FRAME_RATE_STORAGE_KEY } from '../src/utils/frameRateLimiter';
import { usePlaybackStore } from '../src/stores/usePlaybackStore';
import type { FoliaSong } from './playback';

export const settingsChannel = 'lx-folia-appearance';
const typographyKey = 'lx_folia_typography';
export const defaultTypography = {
    intensity: 'normal' as Theme['animationIntensity'],
    font: 'sans' as Theme['fontStyle'],
    uploadedFont: false,
    weight: 0,
    scale: 1,
    subtitleFont: '' as Theme['fontStyle'] | '',
    subtitleUploadedFont: false,
    subtitleWeight: 0,
    subtitleScale: 1,
    layout: undefined as SubtitleOverlayLayout | undefined,
    subtitleOpacity: 1,
    subtitleBackground: false,
    upcomingBlur: false,
    harmony: false,
    harmonyBackground: false,
    reducedMotion: false,
    spectrum: false,
    coverColor: false,
};

export type PlaybackDetails = Pick<FoliaSong, 'trackId' | 'title' | 'artist' | 'album' | 'lines' | 'duration'>;
export function syncFoliaSong(song: PlaybackDetails) {
    const { trackId, title, artist, album, lines, duration } = song;
    usePlaybackStore.setState({
        currentSong: trackId ? {
            id: trackId, name: title ?? '', artists: artist ? [{ id: '', name: artist }] : [],
            album: { id: '', name: album ?? '' }, durationMs: duration * 1000,
            sourceRef: { kind: 'local', mediaId: trackId },
        } : null,
        lyrics: { lines },
        duration,
    });
}
export type Typography = typeof defaultTypography;

export function useFoliaTypography() {
    return useState<Typography>(() => {
        try { return { ...defaultTypography, ...JSON.parse(localStorage.getItem(typographyKey) ?? '{}') }; }
        catch { return defaultTypography; }
    });
}

export function saveFoliaTypography(value: Typography) {
    localStorage.setItem(typographyKey, JSON.stringify(value));
}

type Settings = ReturnType<typeof useVisualizerSettingsStore.getState>;
export function getFoliaSettings(settings: Settings) {
    return {
        ...Object.fromEntries(Object.entries(selectVisualizerSettingsSnapshot(settings))
            .filter(([, value]) => typeof value !== 'function')),
        lyricRenderQuality: settings.lyricRenderQuality,
        glowBlurQuantize: settings.glowBlurQuantize,
    };
}

export function applyFoliaFrameRate() {
    const stored = localStorage.getItem(VISUALIZER_FRAME_RATE_STORAGE_KEY);
    const rate = stored === null ? 30 : parseVisualizerFrameRate(stored);
    useVisualizerSettingsStore.setState({ visualizerFrameRate: rate });
    setGlobalVisualizerFrameRate(rate);
}

export function getFoliaBackground(settings: Settings): VisualizerBackgroundConfig {
    return {
        ...backgroundTuningConfig(settings as unknown as Record<string, unknown>),
        mode: settings.visualizerBackgroundMode,
        url: { items: settings.urlBackgroundList, selectedId: settings.urlBackgroundSelectedId },
        common: {
            opacity: settings.backgroundOpacity,
            disableVignette: settings.disableVisualizerVignette,
            disableGeometricBackground: settings.disableVisualizerGeometricBackground,
        },
    };
}
