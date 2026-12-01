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
            name: 'lx-folia-background-layer',
            enforce: 'pre',
            transform(code, id) {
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
