import { getQsPlugin, requestQsPlugin, verifyQsPlugin } from './plugin'
import musicSearch from './musicSearch'
import {
  getMusicUrl as getBuiltinMusicUrl,
  getLyric,
  getPic,
  getMusicDetailPageUrl,
  resolveQsTrackId,
} from './musicDetail'

/**
 * 汽水的取流允许被插件接管：
 * 插件按 { source: 'qs', action: 'musicUrl' } 收到 musicInfo.songmid（track_id）和
 * info.type（音质），直接返回播放地址。
 *
 * 和内置五源不同，qs 始终保留内置实现作为兜底，所以这里返回的是「可选」请求：
 * 没配插件 → 内置；插件报错 → 内置。不会因为插件缺档/超时把歌卡死。
 */
const qs = {
  musicSearch,

  getMusicUrl(songInfo, type, requireExactQuality = false) {
    const plugin = getQsPlugin()
    if (!plugin) return getBuiltinMusicUrl(songInfo, type)

    const standard = type === '128k' || type === '320k'
    const request = requireExactQuality || !standard
      ? verifyQsPlugin(plugin, resolveQsTrackId(songInfo), songInfo, type)
      : requestQsPlugin(plugin, songInfo, type, false)
    return {
      promise: request.catch((err) => {
        console.log(`[QS] load_url_failed stage=plugin reason=${err?.message || 'unknown'} action=fallback_builtin`)
        return getBuiltinMusicUrl(songInfo, type).promise
      }),
    }
  },

  getLyric,
  getPic,
  getMusicDetailPageUrl,
}

export default qs
