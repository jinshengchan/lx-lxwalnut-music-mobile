// Downloaded packages remain in origin-local IndexedDB. Never add scripts to the LX document.
import { unzipSync, strFromU8 } from 'fflate';
import { parse } from 'es-module-lexer/js';
import { findCommunityStyle, type CommunityStyle } from './communityCatalog';
const limit = 8 * 1024 * 1024;
const maxFile = 4 * 1024 * 1024;
const js = /\.(?:mjs|js)$/;
const assetMime: Record<string, string> = {
    woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf',
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml',
};
const mimeOf = (path: string) => assetMime[path.split('.').at(-1) ?? ''];
export type CommunityProgram = { entry: string; modules: Record<string, string>; assets: Record<string, { mime: string; bytes: Uint8Array }> };

function fileKey(path: string) {
    if (!/^[A-Za-z0-9_./-]+$/.test(path) || path.startsWith('/') || path.split('/').some(p => p === '..' || p === '.')) throw Error('不支持的文件路径');
    return path;
}
function resolveImport(importer: string, spec: string) {
    if (!spec.startsWith('./') && !spec.startsWith('../')) throw Error('模组依赖外部代码');
    const out = importer.split('/').slice(0, -1);
    for (const token of spec.split('/')) {
        if (token === '.') continue;
        if (token === '..') {
            if (!out.length) throw Error('模组路径超出目录');
            out.pop();
        } else out.push(token);
    }
    return fileKey(out.join('/'));
}
export async function decodeCommunityProgram(style: CommunityStyle, base64: string): Promise<CommunityProgram> {
    if (typeof base64 !== 'string' || base64.length !== 4 * Math.ceil(style.size / 3)) throw Error('下载不完整');
    const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
    if (bytes.length !== style.size) throw Error('下载不完整');
    const actual = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join('');
    if (actual !== style.sha256) throw Error('校验失败');
    let total = 0, count = 0;
    const files = unzipSync(bytes, { filter: f => {
        fileKey(f.name);
        total += f.originalSize;
        if (++count > 120 || total > limit || f.originalSize > maxFile) throw Error('模组超出大小限制');
        return js.test(f.name) || Boolean(mimeOf(f.name)) || f.name.endsWith('/mod.json') || f.name === 'mod.json';
    } });
    const prefix = files[`${style.id}/mod.json`] ? `${style.id}/` : '';
    const manifest = JSON.parse(strFromU8(files[prefix + 'mod.json']));
    const experimental = manifest.experimental ?? [];
    const safeExperiments = Array.isArray(experimental) && (experimental.length === 0 ||
        (style.id === 'visualizer52hz' && experimental.length === 1 && experimental[0] === 'ponder.targets'));
    if (manifest.id !== style.id || manifest.version !== style.version || manifest.folium !== 1 || manifest.main ||
        manifest.permissions?.length || !safeExperiments || manifest.depends?.length ||
        typeof manifest.client !== 'string') throw Error('模组与此版 LX 不兼容');
    const entry = fileKey(prefix + manifest.client.replace(/^\.\//, ''));
    const modules: Record<string, string> = Object.create(null);
    const assets: CommunityProgram['assets'] = Object.create(null);
    const visit = (path: string) => {
        if (Object.hasOwn(modules, path)) return;
        if (!js.test(path) || !path.startsWith(prefix) || !files[path]) throw Error('模组文件缺失');
        let source = strFromU8(files[path]);
        modules[path] = '';
        const [imports] = parse(source);
        for (const imp of imports.slice().reverse()) {
            if (imp.d === -2) continue; // import.meta is local to its blob URL.
            if (typeof imp.n !== 'string') throw Error('模组包含不支持的动态依赖');
            const target = resolveImport(path, imp.n);
            visit(target);
            const spec = 'lx-mod:' + target;
            source = source.slice(0, imp.s) + (imp.d < 0 ? spec : JSON.stringify(spec)) + source.slice(imp.e);
        }
        source = source.replace(/new URL\(\s*(['"])(\.[^'"]+)\1\s*,\s*import\.meta\.url\s*\)/g, (_match, _quote, relative: string) => {
            const target = resolveImport(path, relative);
            const mime = mimeOf(target);
            if (!target.startsWith(prefix) || !mime || !files[target]) throw Error('模组资源缺失');
            assets[target] = { mime, bytes: files[target] };
            return `new URL(globalThis.__lxCommunityAsset(${JSON.stringify(target)}))`;
        });
        modules[path] = source;
    };
    visit(entry);
    return { entry, modules, assets };
}
export function communityStorage<T>(mode: string, kind: 'read' | 'write' | 'delete', value?: T): Promise<T | undefined> {
    return new Promise((resolve, reject) => {
        const style = findCommunityStyle(mode);
        if (!style) { reject(Error('未知社区样式')); return; }
        const key = `${mode}@${style.sha256}`;
        const request = indexedDB.open('lx-folia-community', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('packs');
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
            const db = request.result;
            const tx = db.transaction('packs', kind === 'read' ? 'readonly' : 'readwrite');
            const store = tx.objectStore('packs');
            const result = kind === 'read' ? store.get(key) : kind === 'write' ? store.put(value, key) : store.delete(key);
            tx.oncomplete = () => { db.close(); resolve(result.result as T); };
            tx.onabort = tx.onerror = () => { db.close(); reject(tx.error ?? Error('无法存取社区样式')); };
        };
    });
}
