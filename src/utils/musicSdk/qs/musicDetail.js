import { httpFetch } from '../../request'
import { sizeFormate, toOldMusicInfo } from '../../index'
import { searchLog } from '@/utils/log'
import { getCachedQsPluginQualities, getQsPlugin, verifyQsPlugin } from './plugin'

const log = searchLog

const DETAIL_URLS = [
  'https://api.qishui.com/luna/h5/seo_track',
  'https://beta-luna.douyin.com/luna/h5/seo_track',
]
let preferredDetailHost = 0
const GATEWAY_URL = 'http://molan.guoyue2010.cn/qishui2.php'
// 分享页/客户端用的都是这个 UA，直链归属 douyinvod，带上 Referer 更稳
const UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'

const detailHeaders = {
  'User-Agent': UA,
  Accept: 'application/json',
  Referer: 'https://music.douyin.com/',
}

export const QS_MEDIA_HEADERS = {
  'User-Agent': UA,
  Referer: 'https://music.douyin.com/',
}

// track_id -> { expire, data }；直链本身有 24h 有效期，这里只压掉短时间内的重复请求
const trackCache = new Map()
const gatewayCache = new Map()
const CACHE_TTL = 5 * 60 * 1000
const CACHE_MAX = 100

export const resolveQsTrackId = (songInfo) => {
  const raw =
    songInfo?.songmid ||
    songInfo?.meta?.songmid ||
    songInfo?.meta?.songId ||
    songInfo?.meta?.id ||
    songInfo?.id ||
    ''
  return String(raw).replace(/^qs_/, '').trim()
}

const fetchSeoTrack = (trackId) => {
  const now = Date.now()
  const cached = trackCache.get(trackId)
  if (cached && cached.expire > now) return cached.promise

  const entry = { expire: now + CACHE_TTL }
  entry.promise = (async () => {
    let error
    let host = preferredDetailHost
    for (const timeout of [3000, 1500]) {
      try {
        const { body } = await httpFetch(DETAIL_URLS[host], {
          headers: detailHeaders,
          params: { track_id: trackId },
          timeout,
        }).promise
        const data = typeof body === 'string' ? JSON.parse(body) : body
        if (!data || typeof data !== 'object' || (!data.track_player && !data.lyric?.content)) {
          throw new Error('汽水音乐未返回歌曲详情')
        }
        preferredDetailHost = host
        entry.data = data
        return data
      } catch (err) {
        error = err
        host = 1 - host
      }
    }
    throw error
  })().catch(error => {
    if (trackCache.get(trackId) === entry) trackCache.delete(trackId)
    throw error
  })
  if (trackCache.size >= CACHE_MAX) trackCache.delete(trackCache.keys().next().value)
  trackCache.set(trackId, entry)
  return entry.promise
}

const parseVideoModel = (raw) => {
  if (!raw) return null
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw)
    } catch {
      return null
    }
  }
  return typeof raw === 'object' ? raw : null
}

const pad = (value, len) => String(value).padStart(len, '0')

const formatLrcTime = (ms) => {
  const safe = Math.max(0, Math.round(Number(ms) || 0))
  return `[${pad(Math.floor(safe / 60000), 2)}:${pad(Math.floor((safe % 60000) / 1000), 2)}.${pad(
    safe % 1000,
    3
  )}]`
}

// 汽水歌词 content 是 krc：`[行起始ms,行时长ms]<词偏移ms,词时长ms,0>词...`
// 词偏移相对行首，lx 的逐字格式是 `[mm:ss.mmm]<偏移,时长>词`，逐字行必须自己拼。
const SODA_LINE_RE = /^\[(\d+),(\d*)\](.*)$/
const SODA_WORD_RE = /<(\d+),(\d+)(?:,\d+)?>([^<]*)/g
// 与 plugins/lyricWord.ts 的标记保持一致：带这个前缀的歌词无视开关强制逐字
const FORCE_WORD_LYRIC_TAG = '[lx:force-word]'

const parseSodaLyric = (content) => {
  if (typeof content !== 'string' || !content.trim()) return null
  if (!/^\s*\[\d+,\d*\]/m.test(content)) return null

  const lyricLines = []
  const wordLines = []

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const matched = SODA_LINE_RE.exec(line)
    if (!matched) continue

    const lineStart = Number(matched[1])
    if (!Number.isFinite(lineStart)) continue
    const body = matched[3]

    const words = []
    SODA_WORD_RE.lastIndex = 0
    let wordMatched
    while ((wordMatched = SODA_WORD_RE.exec(body)) !== null) {
      // 歌词文本里如果混入尖括号会打断 <偏移,时长> 的解析，直接剔除
      const text = wordMatched[3].replace(/[<>]/g, '')
      if (!text) continue
      words.push({
        offset: Number(wordMatched[1]) || 0,
        duration: Number(wordMatched[2]) || 0,
        text,
      })
    }

    // 没有逐字标签的行（间奏提示、纯文本）只出整行歌词
    if (!words.length) {
      const text = body.replace(/<[^>]*>/g, '').trim()
      if (!text) continue
      lyricLines.push(`${formatLrcTime(lineStart)}${text}`)
      continue
    }

    words[0].text = words[0].text.replace(/^\s+/, '')
    words[words.length - 1].text = words[words.length - 1].text.replace(/\s+$/, '')

    const lineText = words.map((word) => word.text).join('').trim()
    if (!lineText) continue
    lyricLines.push(`${formatLrcTime(lineStart)}${lineText}`)

    const tokens = []
    for (let index = 0; index < words.length; index++) {
      const word = words[index]
      if (!word.text) continue
      const next = words[index + 1]
      const duration =
        word.duration > 0
          ? word.duration
          : next && next.offset > word.offset
            ? next.offset - word.offset
            : 200
      tokens.push(`<${Math.max(0, word.offset)},${duration}>${word.text}`)
    }
    if (tokens.length) wordLines.push(`${formatLrcTime(lineStart)}${tokens.join('')}`)
  }

  if (!lyricLines.length) return null
  return {
    lyric: lyricLines.join('\n'),
    // 汽水只提供 krc 逐字歌词，标记强制逐字，避免受“逐字歌词”开关影响
    lxlyric: wordLines.length ? `${FORCE_WORD_LYRIC_TAG}\n${wordLines.join('\n')}` : '',
  }
}

export const getMusicUrl = (songInfo, type) => {
  const requestObj = {}
  requestObj.promise = (async () => {
    const trackId = resolveQsTrackId(songInfo)
    if (!trackId) throw new Error('汽水音乐缺少 track_id')

    const builtin = VIDEO_META_TYPES.has(type) ? (await fetchBuiltinStreams(trackId)).get(type) : null
    const stream = builtin ?? (await fetchGatewayStreams(trackId)).get(type)
    const url = stream?.url

    if (!url) {
      log.error(`url_extract_failed source=qs track_id=${trackId} reason=empty_result`)
      throw new Error('汽水音乐获取播放地址失败')
    }

    return { url, type, headers: { ...QS_MEDIA_HEADERS } }
  })().catch((err) => {
    log.error(`load_url_failed source=qs stage=get_music_url reason=${err?.message || 'unknown'}`)
    throw err
  })
  return requestObj
}

export const getLyric = (songInfo) => {
  const requestObj = {}
  requestObj.promise = (async () => {
    const trackId = resolveQsTrackId(songInfo)
    if (!trackId) return { lyric: '', tlyric: '', rlyric: '', lxlyric: '' }
    const data = await fetchSeoTrack(trackId)
    const lyricData = data.lyric || {}
    const content = typeof lyricData.content === 'string' ? lyricData.content : ''
    const translated =
      typeof lyricData.translations?.cn === 'string' ? lyricData.translations.cn.trim() : ''

    const parsed = parseSodaLyric(content)
    if (parsed) {
      if (parsed.lxlyric) {
        // release 构建会移除 console.log，这里用 log.warn 才能落进搜索日志
        log.warn(
          `lyric_parse source=qs track_id=${trackId} type=${lyricData.type || 'krc'} lines=${
            parsed.lyric.split('\n').length
          } word_lines=${parsed.lxlyric.split('\n').length - 1}`
        )
      }
      return {
        lyric: parsed.lyric,
        tlyric: translated,
        rlyric: '',
        lxlyric: parsed.lxlyric,
      }
    }

    // type=lrc 或纯文本歌词（无逐字标签）直接透传
    if (content.trim()) {
      return { lyric: content.trim(), tlyric: translated, rlyric: '', lxlyric: '' }
    }

    log.warn(`lyric_empty source=qs track_id=${trackId} type=${lyricData.type || 'none'}`)
    return { lyric: '', tlyric: '', rlyric: '', lxlyric: '' }
  })().catch((err) => {
    log.warn(`lyric_fetch_failed source=qs reason=${err?.message || 'unknown'}`)
    return { lyric: '', tlyric: '', rlyric: '', lxlyric: '' }
  })
  return requestObj
}

// 汽水的档位名称对应应用内的 AAC 档位键。
const VIDEO_META_QUALITY = { highest: '320k', higher: '128k' }
const VIDEO_META_TYPES = new Set(Object.values(VIDEO_META_QUALITY))

const getPlayableStreams = (data) => {
  const model = parseVideoModel(data?.track_player?.video_model)
  const videos = Array.isArray(model?.video_list) ? model.video_list : []
  const streams = new Map()
  for (const video of videos) {
    const meta = parseVideoModel(video?.video_meta)
    const type = VIDEO_META_QUALITY[meta?.quality]
    const url = [video?.main_url, video?.backup_url].find(
      (value) => typeof value === 'string' && /^https?:\/\//i.test(value)
    )
    if ((type !== '320k' && type !== '128k') || !url) continue
    const size = Number(meta?.size)
    const bytes = Number.isFinite(size) && size > 0 ? size : 0
    if (!streams.has(type) || bytes > streams.get(type).bytes) streams.set(type, { url, bytes })
  }
  return streams
}

const GATEWAY_QUALITIES = {
  Q01: { type: 'master', grade: 'original', formats: ['wav', 'flac'] },
  Q02: { type: 'flac', grade: 'lossless', formats: ['flac'] },
  Q06: { type: '320k', grade: 'highest', formats: ['m4a'] },
  Q08: { type: '128k', grade: 'higher', formats: ['m4a'] },
}
const GATEWAY_MEDIA_TYPES = {
  wav: ['audio/wave', 'audio/wav', 'audio/x-wav', 'audio/vnd.wave'],
  flac: ['audio/flac', 'audio/x-flac'],
  m4a: ['audio/mp4', 'audio/m4a', 'audio/x-m4a'],
}
const isGatewayMediaUrl = (url) =>
  typeof url === 'string' &&
  /^https:\/\/(?:[a-z0-9-]+\.)*(?:douyinstatic|douyinvod)\.com\//i.test(url)

const verifyGatewayStream = async (entry) => {
  const grade = GATEWAY_QUALITIES[entry?.code]
  if (
    !grade ||
    entry.quality !== grade.grade ||
    entry.playable !== true ||
    entry.encrypted !== false ||
    !grade.formats.includes(entry.vtype) ||
    !isGatewayMediaUrl(entry.url)
  ) return null

  try {
    const { statusCode, headers, url } = await httpFetch(entry.url, {
      method: 'head',
      headers: QS_MEDIA_HEADERS,
      redirect: 'error',
      timeout: 3500,
      skipBusinessCheck: true,
    }).promise
    const headerValue = (name) => {
      if (!headers) return undefined
      const key = Object.keys(headers).find((k) => k.toLowerCase() === name)
      return key ? headers[key] : undefined
    }
    const contentType = String(headerValue('content-type') || '').split(';', 1)[0].trim().toLowerCase()
    const bytes = Number(headerValue('content-length'))
    if (
      statusCode !== 200 ||
      !isGatewayMediaUrl(url || entry.url) ||
      !GATEWAY_MEDIA_TYPES[entry.vtype].includes(contentType) ||
      !Number.isSafeInteger(bytes) ||
      bytes <= 0
    ) return null
    return [grade.type, { url: entry.url, bytes, format: entry.vtype }]
  } catch {
    return null
  }
}

const fetchGatewayStreams = (trackId) => {
  const now = Date.now()
  const cached = gatewayCache.get(trackId)
  if (cached && cached.expire > now) return cached.promise

  const promise = httpFetch(GATEWAY_URL, {
    headers: { 'User-Agent': UA, Accept: 'application/json', key: 'molan' },
    params: { quality: 'best', id: trackId },
    redirect: 'error',
    timeout: 5000,
  }).promise.then(async ({ body, statusCode }) => {
    const result = parseVideoModel(body)
    const data = result?.data
    if (
      statusCode !== 200 ||
      result?.code !== 0 ||
      String(data?.id) !== trackId ||
      !Array.isArray(data.qualities)
    ) return new Map()

    const streams = await Promise.all(
      Object.keys(GATEWAY_QUALITIES).map((code) =>
        verifyGatewayStream(data.qualities.find((entry) => entry?.code === code))
      )
    )
    return new Map(streams.filter(Boolean))
  }).catch(() => new Map())
  if (gatewayCache.size >= CACHE_MAX) gatewayCache.clear()
  const entry = { expire: now + CACHE_TTL, promise }
  gatewayCache.set(trackId, entry)
  void promise.then((streams) => {
    if (streams.size) entry.streams = streams
    else if (gatewayCache.get(trackId) === entry) gatewayCache.delete(trackId)
  })
  return promise
}

const fetchBuiltinStreams = (trackId) =>
  fetchSeoTrack(trackId).then(getPlayableStreams).catch(() => new Map())

const toQualityMap = streams => Object.fromEntries(
  [...streams].map(([type, { bytes, format }]) => [
    type,
    { size: bytes ? sizeFormate(bytes) : null, format: format || 'm4a' },
  ])
)

export const getCachedQsQualities = (musicInfo, includePlugin = true) => {
  const trackId = resolveQsTrackId(musicInfo)
  const now = Date.now()
  const track = trackCache.get(trackId)
  const gateway = gatewayCache.get(trackId)
  const builtin = track?.expire > now ? getPlayableStreams(track.data) : []
  const streams = new Map([...(gateway?.expire > now ? gateway.streams ?? [] : []), ...builtin])
  return { ...toQualityMap(streams), ...(includePlugin ? getCachedQsPluginQualities(trackId) : {}) }
}

export const fetchActualQualities = async (musicInfo, preferredQuality = '', includePlugin = true) => {
  const trackId = resolveQsTrackId(musicInfo)
  if (!trackId) return {}
  const builtinRequest = fetchBuiltinStreams(trackId)
  let streams
  if (VIDEO_META_TYPES.has(preferredQuality)) {
    const builtin = await builtinRequest
    if (builtin.has(preferredQuality)) streams = builtin
  }
  if (!streams) {
    const [builtin, gateway] = await Promise.all([builtinRequest, fetchGatewayStreams(trackId)])
    streams = new Map([...gateway, ...builtin])
  }
  if (!includePlugin) return toQualityMap(streams)
  const plugin = getQsPlugin()
  if (plugin) {
    const candidates = plugin.qualities.filter(type =>
      !preferredQuality || (type === preferredQuality && !streams.has(type))
    )
    if (candidates.length) {
      const songInfo = toOldMusicInfo(musicInfo)
      await Promise.allSettled(candidates.map(type => verifyQsPlugin(plugin, trackId, songInfo, type)))
    }
  }
  return { ...toQualityMap(streams), ...getCachedQsPluginQualities(trackId) }
}

export const fetchAndApplyDetailedQuality = async (musicInfo, preferredQuality = '', includePlugin = true) => {
  const _qualitys = await fetchActualQualities(musicInfo, preferredQuality, includePlugin)
  const qualitys = Object.entries(_qualitys).map(([type, { size }]) => ({ type, size }))
  return { ...musicInfo, meta: { ...musicInfo.meta, qualitys, _qualitys } }
}

export const getPic = (songInfo) => Promise.resolve(songInfo?.img || songInfo?.meta?.picUrl || '')
export const getMusicDetailPageUrl = (songInfo) => {
  const trackId = resolveQsTrackId(songInfo)
  return trackId ? `https://music.douyin.com/qishui/share/track?track_id=${trackId}` : ''
}
