import { httpFetch } from '../../request'
import { weapi } from './utils/crypto'

// Search suggestions for NetEase Cloud. Ported from Q-music (android) 0.4.43;
// uses the same weapi crypto module already present in this repo.
export default {
  requestObj: null,
  cancelTipSearch() {
    if (this.requestObj && this.requestObj.cancelHttp) this.requestObj.cancelHttp()
  },
  tipSearchBySong(str) {
    this.cancelTipSearch()
    this.requestObj = httpFetch('https://music.163.com/weapi/search/suggest/web', {
      method: 'POST',
      headers: {
        referer: 'https://music.163.com/',
        origin: 'https://music.163.com/',
      },
      form: weapi({ s: str }),
    })
    return this.requestObj.promise.then(({ statusCode, body }) => {
      if (statusCode != 200 || body?.code != 200) return Promise.reject(new Error('请求失败'))
      return body.result?.songs
    })
  },
  handleResult(rawData) {
    return Array.isArray(rawData)
      ? rawData.flatMap((info) => typeof info?.name === 'string' && info.name.trim() ? [info.name.trim()] : [])
      : []
  },
  async search(str) {
    return this.tipSearchBySong(str).then((result) => this.handleResult(result))
  },
}
