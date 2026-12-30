import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import { test } from 'node:test'

const ts = createRequire(import.meta.url)('typescript')
const read = file => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8')

// hiRes.js 是纯函数模块：去掉 import/export 后直接在沙箱里求值，拿真实实现。
const loadHiRes = () => {
  let source = read('src/utils/musicSdk/qs/hiRes.js')
  source = source.replace(/import[^\n]*\n/, '')
  source = source.replace(/export const /g, 'const ')
  source += '\n;exports.readAudioFormat = readAudioFormat; exports.readMp4AudioFormat = readMp4AudioFormat' +
    '; exports.readHiResFormat = readHiResFormat; exports.isHiResAudioFormat = isHiResAudioFormat'
  const exports = {}
  runInNewContext(source, { exports, Buffer })
  return exports
}
const hiRes = loadHiRes()

// 从 musicDetail.js 里抽出单个变量定义（可带 export），其余依赖全部用 mock 注入。
const loadVariable = (file, name, globals = {}) => {
  const source = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true)
  const node = source.statements.find(statement => ts.isVariableStatement(statement) &&
    statement.declarationList.declarations.some(declaration => declaration.name.getText(source) === name))
  const code = `${node.getText(source).replace(/^export\s+/, '')}\nexports.value = ${name}`
  const exports = {}
  const { outputText } = ts.transpileModule(code, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  })
  runInNewContext(outputText, { exports, ...globals })
  return exports.value
}

// ---- 样本头构造（不联网，全部本地拼） ----

const flacPrefix = (sampleRate, bitDepth) => {
  const buf = Buffer.alloc(42)
  buf.write('fLaC', 0, 'ascii')
  buf[4] = 0
  buf.writeUIntBE(34, 5, 3)
  buf.writeUInt32BE(((sampleRate * 4096) | ((bitDepth - 1) * 16)) >>> 0, 18)
  return buf.toString('base64')
}

const box = (type, content) => {
  const size = Buffer.alloc(4)
  size.writeUInt32BE(content.length + 8)
  return Buffer.concat([size, Buffer.from(type, 'ascii'), content])
}

const mp4Prefix = (codec, sampleRate, bitDepth) => {
  const entryBody = Buffer.alloc(28)
  entryBody.writeUInt16BE(2, 16) // channels
  entryBody.writeUInt16BE(codec === 'alac' ? bitDepth : 16, 18) // sampleSize
  entryBody.writeUInt32BE(sampleRate * 65536, 24) // sampleRate 16.16
  let entryContent = entryBody
  if (codec === 'alac') {
    const cookie = Buffer.alloc(24)
    cookie.writeUInt32BE(4096, 0) // frameLength
    cookie[5] = bitDepth
    cookie[6] = 40; cookie[7] = 10; cookie[8] = 14; cookie[9] = 2
    cookie.writeUInt32BE(sampleRate, 20)
    const atom = box('alac', Buffer.concat([Buffer.alloc(4), cookie]))
    entryContent = Buffer.concat([entryBody, atom])
  }
  const entry = box(codec, entryContent)
  const stsdBody = Buffer.concat([Buffer.alloc(4), Buffer.alloc(4), entry])
  stsdBody.writeUInt32BE(1, 4) // entry count
  const stsd = box('stsd', stsdBody)
  const moov = box('moov', box('trak', box('mdia', box('minf', box('stbl', stsd)))))
  const ftyp = box('ftyp', Buffer.concat([Buffer.from('isom', 'ascii'), Buffer.alloc(4), Buffer.from('isomiso2', 'ascii')]))
  return Buffer.concat([ftyp, moov]).toString('base64')
}

// ---- 头解析与达标判定 ----

test('flac header: 96k/24bit is hi-res, 44.1k/16bit is not', () => {
  const good = hiRes.readAudioFormat(flacPrefix(96000, 24))
  assert.deepEqual([good.codec, good.sampleRate, good.bitDepth], ['flac', 96000, 24])
  assert.equal(hiRes.isHiResAudioFormat(good), true)
  assert.equal(hiRes.readHiResFormat(flacPrefix(96000, 24)), 'flac')
  const bad = hiRes.readAudioFormat(flacPrefix(44100, 16))
  assert.equal(hiRes.isHiResAudioFormat(bad), false)
  assert.equal(hiRes.readHiResFormat(flacPrefix(44100, 16)), undefined)
})

test('mp4 AAC does not qualify as verified Hi-Res at either sample rate', () => {
  const aac441 = hiRes.readMp4AudioFormat(mp4Prefix('mp4a', 44100))
  assert.deepEqual([aac441.codec, aac441.sampleRate, aac441.bitDepth], ['mp4a', 44100, undefined])
  assert.equal(hiRes.isHiResAudioFormat(aac441), false)
  const aac48 = hiRes.readMp4AudioFormat(mp4Prefix('mp4a', 48000))
  assert.equal(hiRes.isHiResAudioFormat(aac48), false)
})

test('mp4 alac header: bit depth decides (48k/24 passes, 48k/16 fails)', () => {
  const good = hiRes.readMp4AudioFormat(mp4Prefix('alac', 48000, 24))
  assert.deepEqual([good.codec, good.sampleRate, good.bitDepth], ['alac', 48000, 24])
  assert.equal(hiRes.isHiResAudioFormat(good), true)
  const bad = hiRes.readMp4AudioFormat(mp4Prefix('alac', 48000, 16))
  assert.equal(hiRes.isHiResAudioFormat(bad), false)
})

// ---- getMusicUrl 的 hires 验档/降标 ----

const buildGetMusicUrl = ({ item, decryptedPrefix, probePrefix, lowerGrade = 'highest' }) => loadVariable(
  'src/utils/musicSdk/qs/musicDetail.js', 'getMusicUrl', {
    resolveQsTrackId: () => '123',
    fetchOriginalWav: async () => null,
    fetchOfficialSizes: async () => null,
    fetchAllQualityItems: async () => ({
      items: [item, { quality: lowerGrade, main_url: `https://v.invalid/${lowerGrade}.m4a` }],
      keySeed: 'k',
    }),
    pickQualityItem: (items, type) => items.find(({ quality }) =>
      quality === { master: 'original', hires: 'hi_res', '320k': 'highest', '128k': 'higher' }[type]),
    decryptQsUrl: url => url,
    isPlain: it => {
      const enc = String((it.video_meta || it).encryption_method || '').toLowerCase()
      return enc === '' || enc === 'none'
    },
    downloadAndDecrypt: async () => ({ url: 'file:///tmp/qs_dec.m4a', ext: 'm4a', prefixBase64: decryptedPrefix }),
    fetchSeoTrack: async () => { throw new Error('no seo fallback expected') },
    selectVideo: () => null,
    parseVideoModel: value => value,
    probeVerifiedClear: async () => null,
    probeAudioRange: async () => probePrefix
      ? { hasBody: true, status: 206, prefixBase64: probePrefix, headers: { get: () => 'bytes 0-1/2' } }
      : null,
    readAudioFormat: hiRes.readAudioFormat,
    isHiResAudioFormat: hiRes.isHiResAudioFormat,
    playHeaders: {},
    log: { warn() {}, error() {} },
  })

test('an unverified original from the fallback list cannot be played as master', async () => {
  const item = { quality: 'original', main_url: 'https://v.invalid/original.m4a' }
  const getMusicUrl = buildGetMusicUrl({ item })
  await assert.rejects(getMusicUrl({ songmid: '123' }, 'master', true).promise, /原始 WAV/)
})

test('encrypted hi_res decrypted to 48k/24bit alac reports hires', async () => {
  const item = {
    quality: 'hi_res', main_url: 'https://v.invalid/enc.m4a', spade_a: 'sp',
    video_meta: { quality: 'hi_res', encryption_method: 'cenc', vtype: 'm4a' },
  }
  const getMusicUrl = buildGetMusicUrl({ item, decryptedPrefix: mp4Prefix('alac', 48000, 24) })
  const result = await getMusicUrl({ songmid: '123' }, 'hires').promise
  assert.equal(result.url, 'file:///tmp/qs_dec.m4a')
  assert.equal(result.type, 'hires')
})

test('automatic playback requests a separate lower tier for unverified Hi-Res', async () => {
  const item = {
    quality: 'hi_res', main_url: 'https://v.invalid/enc.m4a', spade_a: 'sp',
    video_meta: { quality: 'hi_res', encryption_method: 'cenc', vtype: 'm4a' },
  }
  const getMusicUrl = buildGetMusicUrl({ item, decryptedPrefix: mp4Prefix('mp4a', 44100) })
  const result = await getMusicUrl({ songmid: '123' }, 'hires').promise
  assert.equal(result.url, 'https://v.invalid/highest.m4a')
  assert.equal(result.type, '320k')
})

test('plain Hi-Res uses verified headers or tries an available lower stream', async () => {
  const item = {
    quality: 'hi_res', main_url: 'https://v.invalid/plain.flac',
    video_meta: { quality: 'hi_res', encryption_method: 'none', vtype: 'flac' },
  }
  const good = buildGetMusicUrl({ item, probePrefix: flacPrefix(96000, 24) })
  const goodResult = await good({ songmid: '123' }, 'hires').promise
  assert.deepEqual([goodResult.url, goodResult.type], ['https://v.invalid/plain.flac', 'hires'])
  const bad = buildGetMusicUrl({ item, lowerGrade: 'higher' })
  const badResult = await bad({ songmid: '123' }, 'hires').promise
  assert.deepEqual([badResult.url, badResult.type], ['https://v.invalid/higher.m4a', '128k'])
  await assert.rejects(bad({ songmid: '123' }, 'hires', true).promise, /Hi-Res/)
})
