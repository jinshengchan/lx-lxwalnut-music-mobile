import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { commandPinyinPlugin } from '../dev/pinyin/commandPinyinPlugin.mjs';
import { traditionalLocalePlugin } from '../dev/i18n/traditionalLocalePlugin.mjs';
import { icuFoliaDataPlugin } from '../dev/icuFolia/icuFoliaDataPlugin.mjs';
import { nebbiaStrokesPlugin } from '../dev/nebbia/nebbiaStrokesPlugin.mjs';
import foliaPackage from '../package.json' with { type: 'json' };

const revision = 'fe2f2a86a1ffba669f3964555550beacb9bb0140';

export default defineConfig({
    publicDir: 'lx-folia/public',
    build: { rollupOptions: { input: resolve('lx-folia/index.html') } },
    resolve: { alias: { '@': resolve('src') } },
    plugins: [
        commandPinyinPlugin(), traditionalLocalePlugin(), icuFoliaDataPlugin(), nebbiaStrokesPlugin(),
        {
            name: 'lx-folia-renderer-adapters',
            enforce: 'pre',
            transform(code, id) {
                if (id.endsWith('/visualizer/GlowWord.tsx') || id.endsWith('/visualizer/partita/PartitaChunk.tsx')) {
                    const listener = /    useMotionValueEvent\(currentTime, 'change', \(latest: number\) => \{([\s\S]*?)        if \(newStatus !== (\w+)\) (\w+)\(newStatus\);\s*\}\);/;
                    const match = code.match(listener);
                    if (!match) return this.error('Folia lyric timing listener changed');
                    const [original, resolveStatus, state, setState] = match;
                    const initializer = `    const [${state}, ${setState}] = useState<'waiting' | 'active' | 'passed'>('waiting');`;
                    if (!code.includes(initializer)) return this.error('Folia lyric timing initializer changed');
                    // A paused song has no clock events after the current words mount.
                    return code.replace(initializer, '').replace(original, `    const statusAt = (latest: number) => {${resolveStatus}        return newStatus;
    };
    const [${state}, ${setState}] = useState(() => statusAt(currentTime.get()));
    useMotionValueEvent(currentTime, 'change', (latest: number) => {
        const nextStatus = statusAt(latest);
        if (nextStatus !== ${state}) ${setState}(nextStatus);
    });`);
                }
                // LX supplies a decoded image or null so Paper Shader never starts its own unchecked cover load.
                if (id.endsWith('/backgrounds/nomand/entry.tsx')) {
                    const source = 'resolveNomandSourceUrl(fullCover(coverUrl), config?.customImage, { ...DEFAULT_NOMAND_BACKGROUND_TUNING, ...config?.nomand?.tuning }) ?? null';
                    const layer = 'coverUrl={fullCover(coverUrl)}';
                    if (!code.includes(source) || !code.includes(layer)) this.error('Folia Nomand registry changed');
                    return code.replace(source, `config?.lxNomandImage === undefined ? ${source} : config.lxNomandImage?.src ?? null`)
                        .replace(layer, layer + '\n            loadedImage={config?.lxNomandImage}');
                }
                if (id.endsWith('/backgrounds/nomand/NomandBackgroundLayer.tsx')) {
                    const source = 'const sourceUrl = resolveNomandSourceUrl(coverUrl, monetBackgroundImage, tuning);';
                    if (!code.includes(source) || !code.includes('image: sourceUrl,')) this.error('Folia Nomand image loader changed');
                    return code.replace('interface NomandBackgroundLayerProps {', 'interface NomandBackgroundLayerProps {\n    loadedImage?: HTMLImageElement | null;')
                        .replace('    tuning: tuningOverride,', '    loadedImage,\n    tuning: tuningOverride,')
                        .replace(source, 'const sourceUrl = loadedImage === undefined ? resolveNomandSourceUrl(coverUrl, monetBackgroundImage, tuning) : loadedImage?.src;')
                        .replace('image: sourceUrl,', 'image: loadedImage ?? sourceUrl,');
                }
                if (!id.endsWith('/backgrounds/VisualizerBackgroundRenderer.tsx')) return;
                const background = '{getVisualizerBackgroundRegistryEntry(mode).render(props)}';
                if (!code.includes(background)) this.error('Folia background renderer changed');
                return code.replace(background, `<div data-lx-folia-backdrop style={{ display: 'contents' }}>${background}</div>`);
            },
        },
        react(),
    ],
    worker: { format: 'es' },
    define: Object.fromEntries(Object.entries({
        __COMMIT_HASH__: revision,
        __GIT_BRANCH__: 'lx-renderer',
        __BUILD_REPO__: 'Folia-CE/folia-sonnet',
        __BUILD_COMMIT__: revision,
        __BUILD_KIND__: 'embedded',
        __BUILD_HOST__: 'android',
        __APP_VERSION__: foliaPackage.version,
        __APP_VERSION_LABEL__: foliaPackage.version,
        __APP_RELEASE_CHANNEL__: 'development',
        __DOCKER_STACK_VERSION__: '',
    }).map(([key, value]) => [key, JSON.stringify(value)])),
});
