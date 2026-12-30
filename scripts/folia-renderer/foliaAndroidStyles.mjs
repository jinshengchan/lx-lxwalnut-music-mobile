// AGPL-3.0-only. Source-level backports from whycfawa/folia-android, v0.8.2-android.522
// https://github.com/whycfawa/folia-android/tree/698e117a8fc6cf7c2f4e926bc130c69b51c1e4a8
// 8eb5490f (Lumiere GPU texture limit), 0a84c516 (Metaphor follow camera),
// ab852b02 (Monet clamped title shadow). No native player or Android shell changes.
// Offsets refer to the exact pinned Folia source, before Vite/React transforms.
// Using an in-memory transform leaves upstream sources unmodified between builds.
import { createHash } from 'node:crypto';

const digest = text => createHash('sha256').update(text).digest('hex');
const files = [
    [
        "src/components/visualizer/lumiere/createLumierePixiRuntime.ts",
        "49ac7390bb94b457b71b02f9b8622508852d9567ef625da77846d2ba176bae39",
        "b42f269b7676c9713324559b143019e8d5a482a4b671c7db6715d06d1c2f610b",
        [
            [80, 0, "const TEXT_FILTER_SPAN = 1.25;\n"],
            [99, 0, "    private maxTexturePx: number | null = null;\n"],
            [100, 1, "        bloom: 1, textBloom: 1, graphicsResolution: null, bloomLevelDrop: 0, passthrough: null, textResolution: null,\n"],
            [162, 0, "        const gl = (app.renderer as { gl?: WebGLRenderingContext | WebGL2RenderingContext }).gl;\n        const maxTexturePx = gl ? Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) : NaN;\n"],
            [163, 0, "        runtime.maxTexturePx = Number.isFinite(maxTexturePx) && maxTexturePx > 0 ? Math.floor(maxTexturePx) : null;\n"],
            [234, 0, "        const textFilterWidth = this.width * TEXT_FILTER_SPAN;\n        const textFilterHeight = this.height * TEXT_FILTER_SPAN;\n        const textTextureLimit = this.maxTexturePx ?? Number.POSITIVE_INFINITY;\n        const textResolution = Math.min(\n            this.renderResolution,\n            textTextureLimit / textFilterWidth,\n            textTextureLimit / textFilterHeight,\n        );\n"],
            [238, 0, "        this.quality.textResolution = textResolution < this.renderResolution ? textResolution : null;\n"],
        ],
    ],
    [
        "src/components/visualizer/lumiere/lumiereSceneEntry.ts",
        "f20cc63902646cde6ebffcb2e91b40b357e121d047d9cd58587c390e4554ca50",
        "15413df85dec641e6ff6f1a9a2135f69f0cad420d7e5f5b15934a9e78a06ead5",
        [
            [31, 0, "    /** 文字组 filter 分辨率；null = 跟随渲染器。 */\n    textResolution: number | null;\n"],
            [64, 1, "        resolution: quality.textResolution,\n"],
        ],
    ],
    [
        "src/components/visualizer/lumiere/scene.ts",
        "1f702da031f1d9ef946bf905e882cd2f1c035c68ff8ee27d0f74a70d55aa8f7b",
        "42c4112ce3dcf70ddb7648f207d35267a1ea7b0e195bd144dd581671d5edbaae",
        [
            [362, 1, "    // 区域只比画面略大：旧安卓 WebView 的 MAX_TEXTURE_SIZE 常见只有 4096，3 倍视口乘满分辨率会超上限。\n    text.filterArea = new pixi.Rectangle(-width * 0.125, -height * 0.125, width * 1.25, height * 1.25);\n"],
        ],
    ],
    [
        "src/components/visualizer/metaphor/metaphorCamera.ts",
        "e058fe592d17924d563b603b890828826cfa02881f446cb25df1cb591138ed09",
        "ada9fb72c2eb12e5a8012803b31f20f72eb06e0f62b1279689551bbdba8ff7a3",
        [
            [221, 0, "/** 算出来要挪的比这还小（画面短边的几成）就不切：这么小的硬切看着像画面抖了一下，字也只差一点点。 */\nconst MIN_SHIFT = 0.06;\n/** 这几种镜头切过去时连同后面紧接着要唱、还装得下的词一起摆进画里，不然一个词一切。 */\nconst LOOK_AHEAD = new Set<MetaphorShot['kind']>(['close', 'pushin']);\n"],
            [255, 0, "};\n\n/** rect 整个（不论摆在哪）装不装得进视口的 inner 那一圈。 */\nconst fitsWithin = (pose: MetaphorPose, rect: MetaphorRect, aspect: number, inner: number) => {\n    const { half, low, high } = frame(pose, rect, aspect, inner);\n    return high[0] - low[0] <= 2 * half[0] && high[1] - low[1] <= 2 * half[1];\n};\n\n/**\n * 切过去时要摆进画里的范围：正在唱的词，特写和冲镜再连同紧接着要唱（按开唱先后）、在这一段的机位里还装得下的几个词。\n * 只摆当前这个词的话它总落在画边上，下一个词一开唱就又出去。\n */\nconst placeTarget = (shot: MetaphorShot, order: readonly SungUnit[], unit: SungUnit, poses: readonly MetaphorPose[], aspect: number): MetaphorRect => {\n    if (!LOOK_AHEAD.has(shot.kind)) return unit;\n    let target: MetaphorRect = unit;\n    for (let index = order.indexOf(unit) + 1; index < order.length; index += 1) {\n        const next = order[index];\n        const grown = {\n            x0: Math.min(target.x0, next.x0), y0: Math.min(target.y0, next.y0),\n            x1: Math.max(target.x1, next.x1), y1: Math.max(target.y1, next.y1),\n        };\n        if (!poses.every(pose => fitsWithin(pose, grown, aspect, KEEP_IN))) break;\n        target = grown;\n    }\n    return target;\n"],
            [307, 0, "    /** 词按开唱先后排（留位置时往后数）。 */\n    order: readonly SungUnit[];\n"],
            [325, 1, "    const fresh: KeepTrack = { shot, aspect, motion, units, skip: anchor >= 0 ? units[anchor] : null, order: [...units].sort((a, b) => a.t0 - b.t0), times: checkpoints(shot, units), next: 0, still: null, shiftX: 0, shiftY: 0 };\n"],
            [366, 2, "    // 出画了：照分镜的机位还在画里就切回去，不然挪到刚好摆进去（特写、冲镜连同后面装得下的词）；\n    // 挪完到那一段末尾还会出去，就按末尾的机位只摆这个词\n    fitShift(planned, placeTarget(shot, track.order, unit, [planned, later], aspect), aspect, KEEP_IN, need);\n"],
            [369, 0, "    // 要挪的太小就不切（按画面短的那条边算：竖屏的窄边上一点点也可能就是出画）\n    const visible = 2 * planned.distance * Math.tan((planned.fov * Math.PI) / 360) * Math.min(1, aspect);\n    if (Math.hypot(need.x - track.shiftX, need.y - track.shiftY) < MIN_SHIFT * visible) return;\n"],
        ],
    ],
    [
        "src/components/visualizer/monet/VisualizerMonet.tsx",
        "4d8d8eceb49f0484aac9fc47049e6519772349be7c7ba9eae118a6be9862ef85",
        "f6c9b3061e1e29601c47d99200295fe8ea19db3dd74eb9c7c254b91e2fcc7cf3",
        [
            [354, 15, "                                        ~0.13em left over keeps a descender from crowding the album line below.\n                                        The shadow is the wrapper's filter, not a text-shadow: a text-shadow is painted\n                                        inside the clamp's clip box, which cut its soft edge off square (#1301); the\n                                        filter shadows the clipped result from outside it. Its blur is half the old 36px:\n                                        drop-shadow takes the Gaussian's deviation, text-shadow twice that. */}\n                                    <div style={{ filter: `drop-shadow(0 14px 18px ${colorWithAlpha(theme.backgroundColor, 0.28)})` }}>\n                                        <div\n                                            className=\"line-clamp-2 font-semibold leading-[1.06]\"\n                                            style={{\n                                                color: theme.primaryColor,\n                                                fontSize: `clamp(1.45rem, 3.3vw, ${titleMaxRem}rem)`,\n                                                letterSpacing: 0,\n                                                overflowWrap: 'anywhere',\n                                                paddingBlock: '0.25em',\n                                                marginTop: '-0.25em',\n                                                marginBottom: '-0.12em',\n                                            }}\n                                        >\n                                            {songTitle || 'Monet'}\n                                        </div>\n"],
        ],
    ],
];

export function patchFoliaAndroidStyle(source, moduleId) {
    const id = moduleId.replaceAll('\\', '/').split('?')[0];
    const record = files.find(([path]) => id.endsWith('/' + path));
    if (!record) return null;
    const [path, before, after, hunks] = record;
    const normalized = source.replace(/\r\n/g, '\n');
    if (digest(normalized) !== before) throw new Error('Unexpected Folia Android style source: ' + path);
    const lines = normalized.match(/[^\n]*\n|[^\n]+$/g) ?? [];
    for (const [at, remove, insert] of [...hunks].reverse()) lines.splice(at, remove, insert);
    const result = lines.join('');
    if (digest(result) !== after) throw new Error('Invalid Folia Android style patch: ' + path);
    return result;
}

// Must run before LX's existing render adapters, which can further adapt the same file.
export const foliaAndroidStylesPlugin = () => ({
    name: 'lx-folia-android-style-fixes',
    enforce: 'pre',
    transform(code, id) { return patchFoliaAndroidStyle(code, id); },
});
