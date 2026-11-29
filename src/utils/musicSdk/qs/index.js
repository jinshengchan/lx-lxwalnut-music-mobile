import { getConfiguredUserApiId, resolveUserApiAdapter } from '@/core/userApi'
import musicSearch from './musicSearch'
import {
  getMusicUrl as getBuiltinMusicUrl,
  getLyric,
  getPic,
  getMusicDetailPageUrl,
} from './musicDetail'

/**
 * 汽水的取流允许被插件接管：
 * 插件按 { source: 'qs', action: 'musicUrl' } 收到 musicInfo.songmid（track_id）和
 * info.type（音质），直接返回播放地址。
 *
 * 和内置五源不同，qs 始终保留内置实现作为兜底，所以这里返回的是「可选」请求：
 * 没配插件 → 内置；插件报错 → 内置。不会因为插件缺档/超时把歌卡死。
 */
const getPluginRequest = (songInfo, type) => {
  const apiId = getConfiguredUserApiId('qs')
  if (!/^user_api/.test(apiId)) return null
  const { adapter } = resolveUserApiAdapter('qs')
  if (!adapter?.getMusicUrl) return null
  return {
    apiId,
    request: adapter.getMusicUrl(songInfo, type),
  }
}

const qs = {
  musicSearch,

  getMusicUrl(songInfo, type, requireExactQuality = false) {
    const plugin = getPluginRequest(songInfo, type)
    if (!plugin) return getBuiltinMusicUrl(songInfo, type)

    const promise = plugin.request.promise
      .then((result) => {
        if (!result || typeof result.url !== 'string' || !/^https?:\/\//i.test(result.url)) {
          throw new Error('plugin returned invalid url')
        }
        const mustDeclareQuality = requireExactQuality || (type !== '128k' && type !== '320k')
        if (result.type !== type || (mustDeclareQuality && result.isQualityFallback)) {
          throw new Error('plugin did not provide the requested quality')
        }
        console.log(`[QS] load_url_source=plugin plugin=${plugin.apiId} quality=${type}`)
        return result
      })
      .catch((err) => {
        console.log(
          `[QS] load_url_failed stage=plugin plugin=${plugin.apiId} reason=${
            err?.message || 'unknown'
          } action=fallback_builtin`
        )
        return getBuiltinMusicUrl(songInfo, type).promise
      })
    return { promise, canceleFn: plugin.request.canceleFn }
  },

  getLyric,
  getPic,
  getMusicDetailPageUrl,
}

export default qs
