import { getConfiguredUserApiId, resolveUserApiAdapter } from '@/core/userApi'
import { probeAudioRange } from '@/utils/urlProbe'
import { sizeFormate } from '../../index'
import { readHiResFormat } from './hiRes'

const AUDIO_FORMATS = {
  'audio/flac': 'flac',
  'audio/x-flac': 'flac',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/vnd.wave': 'wav',
  'audio/mp4': 'm4a',
  'audio/m4a': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/mpeg': 'mp3',
}
const FORMATS_BY_QUALITY = {
  master: ['wav', 'flac'],
  hires: ['wav', 'flac'],
  flac: ['flac'],
  '320k': ['m4a', 'aac', 'mp3'],
  '128k': ['m4a', 'aac', 'mp3'],
}
const TTL = 60_000
const MAX_ENTRIES = 100
const cache = new Map()

export const getQsPlugin = () => {
  if (!/^user_api/.test(getConfiguredUserApiId('qs'))) return null
  const { adapter } = resolveUserApiAdapter('qs')
  if (!adapter?.getMusicUrl) return null
  const qualities = [...new Set(global.lx?.qualityList?.qs ?? [])].filter(type =>
    Object.prototype.hasOwnProperty.call(FORMATS_BY_QUALITY, type)
  )
  return { adapter, qualities }
}

export const requestQsPlugin = async (plugin, songInfo, type, exact) => {
  const result = await plugin.adapter.getMusicUrl(songInfo, type).promise
  if (typeof result?.url !== 'string' || !/^https?:\/\//i.test(result.url)) {
    throw new Error('plugin returned invalid url')
  }
  if (result.type !== type || (exact && result.isQualityFallback)) {
    throw new Error('plugin did not provide the requested quality')
  }
  return result
}

const read = (plugin, key) => {
  const entry = cache.get(key)
  return entry?.adapter === plugin.adapter && entry.expire > Date.now() ? entry : undefined
}

export const verifyQsPlugin = (plugin, trackId, songInfo, type) => {
  const key = `${trackId}:${type}`
  const cached = read(plugin, key)
  if (cached) return cached.promise

  const entry = { adapter: plugin.adapter, expire: Date.now() + TTL }
  entry.promise = (async () => {
    const result = await requestQsPlugin(plugin, songInfo, type, true)
    if (result.ekey) throw new Error('plugin stream is encrypted')
    const readPrefix = type === 'hires'
    const probe = await probeAudioRange(result.url, {}, 2500, readPrefix)
    const mime = probe?.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase()
    const hasPrefix = probe?.status === 200 || /^bytes\s+0-/i.test(probe?.headers.get('content-range') ?? '')
    const format = readPrefix
      ? (hasPrefix ? readHiResFormat(probe?.prefixBase64) : undefined)
      : AUDIO_FORMATS[mime]
    if (!probe?.hasBody || (probe.status !== 200 && probe.status !== 206) ||
        !FORMATS_BY_QUALITY[type]?.includes(format) ||
        (readPrefix && mime && mime !== 'application/octet-stream' && AUDIO_FORMATS[mime] !== format)) {
      throw new Error('plugin response did not match the requested audio format')
    }
    entry.quality = { size: probe.totalBytes ? sizeFormate(probe.totalBytes) : null, format }
    return { ...result, format }
  })().catch(error => {
    if (cache.get(key) === entry) cache.delete(key)
    throw error
  })
  if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value)
  cache.set(key, entry)
  return entry.promise
}

export const getCachedQsPluginQualities = (trackId) => {
  const plugin = getQsPlugin()
  if (!plugin) return {}
  const qualities = {}
  for (const type of plugin.qualities) {
    const quality = read(plugin, `${trackId}:${type}`)?.quality
    if (quality) qualities[type] = quality
  }
  return qualities
}
