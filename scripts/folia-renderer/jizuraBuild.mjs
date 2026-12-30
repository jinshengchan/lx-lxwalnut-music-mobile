import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const JIZURA_REVISION = '46a33b7efda08eab72c14e458394f6350959a798';

export function replaceJizuraMarker(text, marker, replacement) {
    if (text.split(marker).length !== 2) throw new Error(`JIZURA adapter anchor changed: ${marker}`);
    return text.replace(marker, () => replacement);
}

export function prepareJizuraExtra({ source, dest, editor, render }) {
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: source, encoding: 'utf8' }).trim();
    if (head !== JIZURA_REVISION) throw new Error(`Expected JIZURA ${JIZURA_REVISION}, received ${head}`);
    const version = readFileSync(join(source, 'VERSION'), 'utf8').trim();
    const files = readdirSync(join(source, 'src')).filter(file => /^\d.*\.js$/.test(file)).sort();
    if (files.pop() !== '12_ui.js') throw new Error('JIZURA engine sources changed');
    const license = readFileSync(join(source, 'LICENSE'), 'utf8');
    const engine = files.map(file => readFileSync(join(source, 'src', file), 'utf8')).join('\n')
        .replaceAll('@VERSION@', version);
    // Use the upstream effect-set switch on both sides of the existing Folia bridge.
    const enable = `
(() => {
    const plan = J.plan;
    const omakase = J.omakase;
    J.plan = (project, ...args) => plan({ ...project, extra2: true }, ...args);
    J.omakase = (project, ...args) => ({ ...omakase({ ...project, extra2: true }, ...args), extra2: true });
    const setOn = J.setOn;
    J.setOn = (project, set) => set === 'extra2' || setOn(project, set);
})();
`;
    writeFileSync(join(dest, 'jizura.extra.engine.js'), `/*\n${license}\n*/\n${engine}\n${enable}`);
    writeFileSync(join(dest, 'render-extra.html'), replaceJizuraMarker(render, './jizura.engine.js', './jizura.extra.engine.js'));
    // Retain the Simplified Chinese Folia editor UI, transport patches and bundled MP4 library.
    const start = '<script>\n/* ============================================================\n   JIZURA — util:';
    const ui = '\n/* ============================================================\n   JIZURA — editor UI';
    const at = editor.indexOf(start);
    const end = editor.indexOf(ui);
    if (at < 0 || end <= at || editor.indexOf(start, at + 1) >= 0 || editor.indexOf(ui, end + 1) >= 0) {
        throw new Error('Folia JIZURA editor/engine boundary changed');
    }
    const prefix = editor.slice(0, at);
    const previousEngine = editor.slice(at, end);
    // Preserve Folia's localized labels for existing styles while allowing the new pack definitions.
    const localeStart = '/* Simplified Chinese part names';
    const locale = previousEngine.slice(previousEngine.indexOf(localeStart));
    if (!locale.startsWith(localeStart)) throw new Error('Folia JIZURA Chinese labels changed');
    writeFileSync(join(dest, 'editor-extra.html'),
        prefix + '<script src="./jizura.extra.engine.js"></script>\n<script>\n' + locale
        + editor.slice(end).replace("'jizura.project.v1'", "'jizura.project.lx-extra-v1'").replaceAll("'0.10.1'", JSON.stringify(version)));
    writeFileSync(join(dest, 'LICENSE-JIZURA.txt'), license);
    writeFileSync(join(dest, 'JIZURA-SOURCE.txt'), `https://github.com/852wa/JIZURA/tree/${JIZURA_REVISION}\n`);
}

export function adaptKineticSource(code, file) {
    if (file === 'kineticProjectMemory.ts') {
        let result = code.replaceAll('const readMap = ()', 'const readMap = (storageKey: string)')
            .replace('const writeMap = (map: StoredMap)', 'const writeMap = (map: StoredMap, storageKey: string)')
            .replaceAll('localStorage.getItem(STORAGE_KEY)', 'localStorage.getItem(storageKey)')
            .replaceAll('localStorage.setItem(STORAGE_KEY,', 'localStorage.setItem(storageKey,')
            .replaceAll('songKey: string | null | undefined)', 'songKey: string | null | undefined, extra = false)')
            .replace('project: KineticProjectSnapshot | null) =>', 'project: KineticProjectSnapshot | null, extra = false) =>')
            .replace('const entry = readMap()', "const entry = readMap(extra ? STORAGE_KEY + '_lx_extra' : STORAGE_KEY)")
            .replace('const map = readMap();', "const storageKey = extra ? STORAGE_KEY + '_lx_extra' : STORAGE_KEY;\n    const map = readMap(storageKey);")
            .replaceAll('writeMap(map);', 'writeMap(map, storageKey);');
        result = replaceJizuraMarker(result, 'localStorage.removeItem(STORAGE_KEY);', "localStorage.removeItem(STORAGE_KEY);\n    localStorage.removeItem(STORAGE_KEY + '_lx_extra');");
        if (!result.includes('readMap(storageKey)') || result.includes('writeMap(map);') || !result.includes('project: KineticProjectSnapshot | null, extra = false)')) {
            throw new Error('Folia Kinetic project storage changed');
        }
        return result;
    }
    const editor = file === 'KineticEditorOverlay.tsx';
    const component = editor ? 'KineticEditorOverlay' : 'VisualizerKinetic';
    const props = editor ? 'Props' : 'VisualizerKineticProps';
    const page = editor ? 'editor' : 'render';
    const marker = `const ${component}: React.FC<${props}> = `;
    code = replaceJizuraMarker(code, marker, `const KineticView: React.FC<${props} & { extraEffects: boolean }> = `);
    code = editor
        ? replaceJizuraMarker(code, 'const KineticView: React.FC<Props & { extraEffects: boolean }> = ({', 'const KineticView: React.FC<Props & { extraEffects: boolean }> = ({\n    extraEffects,')
        : replaceJizuraMarker(code, '= (props) => {', '= ({ extraEffects, ...props }) => {');
    code = replaceJizuraMarker(code, `src="/jizura/${page}.html"`, `src={extraEffects ? "/jizura/${page}-extra.html" : "/jizura/${page}.html"}`);
    code = replaceJizuraMarker(code, "new BroadcastChannel('kinetic-project')", "new BroadcastChannel(extraEffects ? 'kinetic-project-lx-extra' : 'kinetic-project')");
    code = editor
        ? replaceJizuraMarker(replaceJizuraMarker(code, 'readKineticProject(current.songKey)', 'readKineticProject(current.songKey, extraEffects)'), 'writeKineticProject(songKey, toSave)', 'writeKineticProject(songKey, toSave, extraEffects)')
        : replaceJizuraMarker(code, 'readKineticProject(songKey)', 'readKineticProject(songKey, extraEffects)');
    const exported = `export default ${component};`;
    code = replaceJizuraMarker(code, exported, `const ${component}: React.FC<${props}> = props => {
    const extraEffects = useJizuraExtraEffects();
    return <KineticView key={String(extraEffects)} {...props} extraEffects={extraEffects} />;
};
${exported}`);
    return "import { useJizuraExtraEffects } from '../../../../lx-folia/jizuraPreference';\n" + code;
}
