import { httpFetch } from '../../request'

// Search suggestions for Kugou. Ported from Q-music (android) 0.4.43.
// Endpoint verified reachable 2026-12-02: the response is
// { error_code: 0, data: [{ RecordDatas: [{ HintInfo }, ...] }] }.
export default {
  requestObj: null,
  cancelTipSearch() {
    if (this.requestObj && this.requestObj.cancelHttp) this.requestObj.cancelHttp()
  },
  async search(str) {
    this.cancelTipSearch()
    this.requestObj = httpFetch(
      `https://searchtip.kugou.com/getSearchTip?MusicTipCount=10&keyword=${encodeURIComponent(str)}`,
      {
        headers: {
          referer: 'https://www.kugou.com/',
        },
      }
    )
    const { statusCode, body } = await this.requestObj.promise
    if (statusCode !== 200 || body?.error_code != 0) return []
    const items = body.data?.[0]?.RecordDatas
    return Array.isArray(items)
      ? items.flatMap((item) => typeof item?.HintInfo === 'string' && item.HintInfo.trim() ? [item.HintInfo.trim()] : [])
      : []
  },
}
