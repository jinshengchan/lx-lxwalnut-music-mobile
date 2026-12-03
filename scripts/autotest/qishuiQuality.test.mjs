import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import { test } from 'node:test'

const ts = createRequire(import.meta.url)('typescript')
const trackId = '7423807498975507456'
const music = { source: 'qs', songmid: trackId, meta: { qualitys: [], _qualitys: {} } }
const builtin = {
  track_player: { video_model: { video_list: [
    { main_url: 'https://fixture.test/standard.m4a', video_meta: { quality: 'higher', size: 2_000_000 } },
  ] } },
}

function fixture({
  format = 'audio/flac', type = 'flac', declared = ['flac'], failPrimary = false, prefix, official, gateway,
} = {}) {
  const requests = []
  const pluginRequests = []
  const mediaRequests = []
  let adapter = {
    getMusicUrl(info, quality) {
      pluginRequests.push([info.songmid, quality])
      return { promise: Promise.resolve({ type, url: 'https://fixture.test/plugin-audio' }) }
    },
  }
  const globals = { lx: { qualityList: { qs: declared } } }
  const httpFetch = (url, options) => {
    requests.push([url, options.timeout])
    let response = null
    if (url.includes('/seo_track') && !(failPrimary && url.includes('api.qishui.com'))) {
      response = { body: { ...builtin, seo_track: official && { track: { vid: 'fixture-video' } } }, statusCode: 200 }
    } else if (url.endsWith('/v1/video/url') && official) {
      response = { statusCode: 200, body: { data: options.params.codec_type === '6'
        ? { video_list: official.master ?? [], video_model: official.originalModel }
        : { fallback_api: official.fallback ?? 'https://vas-lf-x.snssdk.com/video/fplay/1/fixture/video?ticket=opaque' } } }
    } else if (url.includes('/video/fplay') && url.endsWith('?ticket=opaque') && official) {
      response = { statusCode: 200, body: { video_info: { data: { video_list: official.list } } } }
    } else if (url.includes('/qishui2.php') && gateway) {
      response = { statusCode: 200, body: { code: 0, data: { id: trackId, qualities: gateway } } }
    } else if (options.method === 'head' &&
        (url.startsWith('https://audio.douyinvod.com/') || url.startsWith('https://v3-hscy.ixigua.com/'))) {
      const contentType = url.endsWith('.wav') ? 'audio/wav' : url.endsWith('.m4a') ? 'audio/mp4' : 'audio/flac'
      response = { statusCode: 200, url, headers: { 'content-type': contentType, 'content-length': '8000000' } }
    }
    return { promise: response ? Promise.resolve(response) : Promise.reject(new Error('fixture timeout')) }
  }
  const modules = new Map()
  function load(name) {
    if (modules.has(name)) return modules.get(name)
    const exports = {}
    modules.set(name, exports)
    const source = readFileSync(new URL(`../../src/utils/musicSdk/qs/${name}.js`, import.meta.url), 'utf8')
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    })
    runInNewContext(outputText, { exports, console, global: globals, require(dependency) {
      if (dependency === '../../request') return { httpFetch }
      if (dependency === '../../index') return { sizeFormate: String, formatPlayTime: String, toOldMusicInfo: info => info }
      if (dependency === '@/utils/log') return { searchLog: { warn() {}, info() {}, error() {} } }
      if (dependency === 'buffer') return { Buffer }
      if (dependency === '@/core/userApi') return {
        getConfiguredUserApiId: () => 'user_api_fixture',
        resolveUserApiAdapter: () => ({ id: 'user_api_fixture', adapter }),
      }
      if (dependency === '@/utils/urlProbe') return {
        probeAudioRange: async (url, headers, timeout, readPrefix) => {
          mediaRequests.push({ url, readPrefix })
          return {
            status: 206, hasBody: true, totalBytes: 8_000_000,
            headers: { get: name => name === 'content-range' ? 'bytes 0-4095/8000000' : format },
            prefixBase64: readPrefix ? prefix?.toString('base64') : undefined,
          }
        },
      }
      if (dependency.startsWith('./')) return load(dependency.slice(2).replace(/\.js$/, ''))
      throw new Error(`Unexpected dependency ${dependency}`)
    } })
    return exports
  }
  return {
    details: load('musicDetail'),
    player: load('index').default,
    search: load('musicSearch').default,
    requests, pluginRequests, mediaRequests,
    async songById() {
      const source = readFileSync(new URL('../../src/utils/sourceTest/songById.ts', import.meta.url), 'utf8')
      const { outputText } = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
      })
      const exports = {}
      runInNewContext(outputText, { exports, setTimeout, clearTimeout, require(dependency) {
        if (dependency === '@/utils/musicSdk/qs/musicDetail.js') return load('musicDetail')
        if (dependency === '@/utils/log') return { sourceTestLog: { info() {} } }
        return {}
      } })
      return exports.songByIdForTest('qs', trackId, 'QS')
    },
    unloadPlugin() { adapter = undefined },
  }
}

test('Qishui exposes a plugin-only FLAC and reuses its verified stream for playback', async () => {
  const { details, player, pluginRequests, mediaRequests } = fixture()
  const qualities = await details.fetchActualQualities(music)
  assert.equal(qualities.flac?.size, '8000000')
  assert.equal(qualities.flac?.format, 'flac')
  assert.equal(qualities['128k']?.format, 'm4a')
  assert.equal((await player.getMusicUrl(music, 'flac', true).promise).type, 'flac')
  assert.deepEqual(pluginRequests, [[trackId, 'flac']])
  assert.equal(mediaRequests.length, 1)
})

test('Qishui does not publish a downgraded or incorrectly labelled FLAC', async () => {
  for (const options of [{ type: '128k' }, { format: 'audio/mp4' }]) {
    const { details, player } = fixture(options)
    assert.equal((await details.fetchActualQualities(music)).flac, undefined)
    await assert.rejects(player.getMusicUrl(music, 'flac', true).promise)
  }
})

test('Qishui details retry a backup host and reuse the last successful host', async () => {
  const { details, requests } = fixture({ failPrimary: true })
  const first = await details.fetchActualQualities(music, '128k', false)
  assert.equal(first['128k']?.size, '2000000')
  const next = await details.fetchActualQualities({ ...music, songmid: trackId + '1' }, '128k', false)
  assert.equal(next['128k']?.size, '2000000')
  const detailRequests = requests.filter(([url]) => url.includes('/seo_track'))
  assert.deepEqual(detailRequests.map(([url]) => new URL(url).hostname), [
    'api.qishui.com', 'beta-luna.douyin.com', 'beta-luna.douyin.com',
  ])
  assert.ok(detailRequests[0][1] <= 3000)
  assert.ok(detailRequests[1][1] <= 1500)
})

test('Qishui search badges read verified cache without new requests and drop a disconnected plugin', async () => {
  const { details, search, requests, pluginRequests, unloadPlugin } = fixture()
  const rows = [{ item_id: trackId }, { item_id: trackId + '1' }]
  assert.equal(search.filterData(rows)[0].types.length, 0)
  assert.equal(requests.length, 0)
  await details.fetchActualQualities(music)
  const requestCount = requests.length
  assert.ok(search.filterData(rows)[0]._types.flac)
  assert.equal(search.filterData(rows)[1].types.length, 0)
  unloadPlugin()
  assert.equal(search.filterData(rows)[0]._types.flac, undefined)
  assert.equal(requests.length, requestCount)
  assert.equal(pluginRequests.length, 1)
})

test('Qishui full quality lookup feeds downloads and ID tests while background lookup skips the plugin', async () => {
  const { details, songById, pluginRequests } = fixture()
  const background = await details.fetchAndApplyDetailedQuality(music, '', false)
  assert.equal(background.meta._qualitys.flac, undefined)
  assert.equal(pluginRequests.length, 0)
  const download = await details.fetchAndApplyDetailedQuality(music)
  assert.ok(download.meta.qualitys.some(item => item.type === 'flac' && item.size === '8000000'))
  const byId = await songById()
  assert.equal(byId.item._types.flac?.size, '8000000')
  assert.deepEqual(pluginRequests, [[trackId, 'flac']])
})

test('Qishui on-demand size matches the verified plugin when both providers offer the same tier', async () => {
  const { details, player } = fixture({ type: '128k', declared: ['128k'], format: 'audio/mpeg' })
  const qualities = await details.fetchActualQualities(music)
  assert.equal(qualities['128k']?.size, '8000000')
  assert.equal(qualities['128k']?.format, 'mp3')
  const stream = await player.getMusicUrl(music, '128k', true).promise
  assert.equal(stream.format, 'mp3')
  assert.equal(stream.url, 'https://fixture.test/plugin-audio')
})

const flacHeader = (sampleRate, bits) => {
  const header = Buffer.alloc(42)
  header.write('fLaC')
  header[4] = 0x80
  header[7] = 34
  header.writeUInt16BE(4096, 8)
  header.writeUInt16BE(4096, 10)
  header.writeUInt32BE((sampleRate << 12 | 1 << 9 | (bits - 1) << 4) >>> 0, 18)
  return header
}

const wavHeader = (sampleRate, bits, format = 1) => {
  const header = Buffer.alloc(44)
  header.write('RIFF')
  header.write('WAVEfmt ', 8)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(format, 20)
  header.writeUInt16LE(2, 22)
  header.writeUInt32LE(sampleRate, 24)
  header.writeUInt16LE(bits, 34)
  header.write('data', 36)
  return header
}

const extensibleWavHeader = (sampleRate, validBits) => {
  const header = Buffer.alloc(68)
  wavHeader(sampleRate, 32, 0xfffe).copy(header, 0, 0, 36)
  header.writeUInt32LE(40, 16)
  header.writeUInt16LE(22, 36)
  header.writeUInt16LE(validBits, 38)
  Buffer.from('0100000000001000800000aa00389b71', 'hex').copy(header, 44)
  header.write('data', 60)
  return header
}

test('Qishui verifies Hi-Res using FLAC or PCM WAV header data', async () => {
  for (const [format, prefix] of [
    ['audio/flac', flacHeader(96000, 24)],
    ['application/octet-stream', flacHeader(48000, 24)],
    ['audio/wav', wavHeader(48000, 24)],
    ['audio/wav', extensibleWavHeader(48000, 24)],
  ]) {
    const { details, player, mediaRequests } = fixture({ type: 'hires', declared: ['hires'], format, prefix })
    assert.ok((await details.fetchActualQualities(music)).hires)
    assert.equal((await player.getMusicUrl(music, 'hires', true).promise).type, 'hires')
    assert.equal(mediaRequests.length, 1)
    assert.equal(mediaRequests[0].readPrefix, true)
  }
})

test('Qishui hides Hi-Res when the stream is standard resolution, incomplete or unsupported', async () => {
  for (const [format, prefix] of [
    ['audio/flac', flacHeader(96000, 16)],
    ['audio/flac', flacHeader(44100, 24)],
    ['audio/flac', Buffer.from('fLaC')],
    ['audio/wav', wavHeader(96000, 24, 2)],
    ['audio/wav', extensibleWavHeader(96000, 20)],
    ['audio/mp4', undefined],
  ]) {
    const { details, player } = fixture({ type: 'hires', declared: ['hires'], format, prefix })
    assert.equal((await details.fetchActualQualities(music)).hires, undefined)
    await assert.rejects(player.getMusicUrl(music, 'hires', true).promise)
  }
})

test('Qishui does not treat a plugin Dolby Digital Plus MIME type as verified Atmos', async () => {
  const { details, pluginRequests } = fixture({ type: 'atmos', declared: ['atmos'], format: 'audio/eac3' })
  assert.equal((await details.fetchActualQualities(music)).atmos, undefined)
  assert.equal(pluginRequests.length, 0)
})

const officialTrack = (quality, format, suffix, encryption_method = 'none') => ({
  main_url: `https://v3-hscy.ixigua.com/${suffix}.${format}`,
  video_meta: { quality, vtype: format, encryption_method },
})

test('Qishui prefers exact official playable tiers and reuses them without calling the gateway', async () => {
  const { details, requests } = fixture({
    declared: [],
    prefix: flacHeader(96000, 24),
    official: {
      master: [officialTrack('original', 'wav', 'master')],
      list: {
        a: officialTrack('lossless', 'flac', 'lossless'),
        b: officialTrack('hi_res', 'flac', 'hires'),
        c: officialTrack('higher', 'm4a', 'backup-aac'),
      },
    },
  })
  const qualities = await details.fetchActualQualities(music)
  assert.equal(qualities.master?.format, 'wav')
  assert.equal(qualities.flac?.format, 'flac')
  assert.equal(qualities.hires?.format, 'flac')
  assert.equal(qualities['128k']?.size, '2000000')
  assert.equal((await details.getMusicUrl(music, 'master').promise).url, 'https://v3-hscy.ixigua.com/master.wav')
  assert.equal(requests.filter(([url]) => url.includes('/video/fplay')).length, 1)
  assert.ok(!requests.some(([url]) => url.includes('qishui2.php')))
})

test('Qishui skips protected and untrusted official links and preserves exact gateway fallback', async () => {
  const { details, requests } = fixture({
    declared: [],
    official: {
      fallback: 'https://untrusted.test/video/fplay?ticket=opaque',
      master: [officialTrack('original', 'wav', 'encrypted', 'cenc')],
      list: [],
    },
    gateway: [{ code: 'Q01', quality: 'original', playable: true, encrypted: false,
      vtype: 'wav', url: 'https://audio.douyinvod.com/gateway.wav' }],
  })
  const result = await details.getMusicUrl(music, 'master').promise
  assert.equal(result.type, 'master')
  assert.ok(result.url.endsWith('/gateway.wav'))
  assert.ok(requests.some(([url]) => url.endsWith('/v1/video/url')))
  assert.ok(!requests.some(([url]) => url.includes('untrusted.test') || url.includes('encrypted.wav')))
  await assert.rejects(details.getMusicUrl(music, 'hires').promise)
})

test('Qishui confirms an unlabelled original ticket from its PCM WAV header', async () => {
  const track = { main_url: 'https://v3-hscy.ixigua.com/original.wav', definition: '240p' }
  const { details, requests, mediaRequests } = fixture({
    declared: [],
    prefix: wavHeader(44100, 16),
    official: {
      master: [track],
      originalModel: JSON.stringify({ video_list: [{ quality: 'original', vtype: 'wav', main_url: 'opaque' }] }),
      list: [],
    },
  })
  assert.equal((await details.fetchActualQualities(music, 'master')).master?.format, 'wav')
  assert.equal((await details.getMusicUrl(music, 'master').promise).url, track.main_url)
  assert.equal(mediaRequests.length, 1)
  assert.equal(mediaRequests[0].readPrefix, true)
  assert.ok(!requests.some(([url]) => url.includes('qishui2.php')))
})

test('Qishui does not infer original quality from a different ticket or mislabelled audio', async () => {
  const track = { main_url: 'https://v3-hscy.ixigua.com/original.wav', definition: '240p' }
  for (const options of [
    { prefix: wavHeader(44100, 16), official: { list: [track] } },
    { prefix: flacHeader(44100, 16), official: { master: [track], list: [] } },
    { prefix: wavHeader(44100, 16), official: { master: [{ ...track, quality: 'higher' }], list: [] } },
  ]) {
    const { details } = fixture({ declared: [], ...options })
    await assert.rejects(details.getMusicUrl(music, 'master').promise)
  }
})
