import { httpFetch } from '../../request'
import { formatPlayTime } from '../../index'
import { searchLog } from '@/utils/log'
import { getCachedQsQualities } from './musicDetail'

const log = searchLog

const SEARCH_URL = 'https://api-vehicle.volcengine.com/v2/search/type'
const UA = 'com.bytedance.byteautoservice/320001 (Linux; U; Android 11; zh_CN)'

const headers = {
  'User-Agent': UA,
  Accept: 'application/json',
}

// 服务端只接受 10 / 20 / 30 / 50，其它值会被静默归一化。
// 实测 real_offset / offset / page 全都不生效（永远返回第 1 页），
// 所以固定一次取满 50 条，不再做翻页。
const PAGE_SIZE = 50

const pickCover = (item) => {
  if (typeof item.cover_url === 'string' && item.cover_url) return item.cover_url
  if (Array.isArray(item.image_list)) {
    for (const img of item.image_list) {
      if (typeof img === 'string' && img) return img
      if (img && typeof img.url === 'string' && img.url) return img.url
    }
  }
  return ''
}

export default {
  limit: PAGE_SIZE,
  total: 0,
  page: 0,
  allPage: 1,

  musicSearch(str, limit = PAGE_SIZE) {
    const params = {
      keyword: str,
      search_source: 'qishui',
      search_type: 'music',
      limit,
    }

    return httpFetch(SEARCH_URL, { headers, params }).promise.then(({ body }) => {
      return typeof body === 'string' ? JSON.parse(body) : body
    })
  },

  filterData(rawData) {
    const list = []
    const ids = new Set()
    const items = Array.isArray(rawData) ? rawData : rawData?.data?.list
    if (!Array.isArray(items)) return list

    for (const item of items) {
      if (!item || !item.item_id) continue
      const id = String(item.item_id)
      if (ids.has(id)) continue
      // 聚合搜索偶尔混入非音乐条目，media_type 有值时只留 music
      if (item.media_type && item.media_type !== 'music') continue
      ids.add(id)

      const duration = Number(item.duration)
      const qualities = getCachedQsQualities({ songmid: id })
      list.push({
        singer: typeof item.author_info?.name === 'string' ? item.author_info.name : '',
        name: typeof item.title === 'string' ? item.title : '',
        albumName: '',
        songmid: id,
        source: 'qs',
        interval: formatPlayTime(Number.isFinite(duration) ? duration : 0),
        img: pickCover(item),
        lrc: null,
        types: Object.entries(qualities).map(([type, { size }]) => ({ type, size })),
        _types: qualities,
        typeUrl: {},
      })
    }

    return list
  },

  search(str, page = 1) {
    // 服务端忽略所有翻页参数，第 2 页起直接给空结果，避免列表里出现重复条目
    if (page > 1) {
      return Promise.resolve({
        list: [],
        allPage: 1,
        limit: PAGE_SIZE,
        total: 0,
        source: 'qs',
      })
    }

    return this.musicSearch(str, PAGE_SIZE).then((result) => {
      const list = this.filterData(result)
      this.page = 1
      this.total = list.length
      this.allPage = 1
      log.info(`search_done source=qs keyword="${str}" count=${list.length}`)

      return {
        list,
        allPage: 1,
        limit: PAGE_SIZE,
        total: list.length,
        source: 'qs',
      }
    })
  },
}
