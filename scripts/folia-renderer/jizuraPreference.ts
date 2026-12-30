import { useSyncExternalStore } from 'react';

const key = 'lx_folia_jizura_extra_effects';
const changeEvent = 'lx-folia-jizura-effects-change';
let fallback = false;

const read = () => {
    try { return localStorage.getItem(key) === '1' || fallback; }
    catch { return fallback; }
};

const subscribe = (notify: () => void) => {
    const onStorage = (event: StorageEvent) => {
        if (event.key === key || event.key === null) {
            fallback = false;
            notify();
        }
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener(changeEvent, notify);
    return () => {
        window.removeEventListener('storage', onStorage);
        window.removeEventListener(changeEvent, notify);
    };
};

export const useJizuraExtraEffects = () => useSyncExternalStore(subscribe, read, () => false);

export function setJizuraExtraEffects(enabled: boolean) {
    fallback = enabled;
    try {
        localStorage.setItem(key, enabled ? '1' : '0');
        fallback = false;
    } catch { /* The current WebView can still try the option. */ }
    window.dispatchEvent(new Event(changeEvent));
}
