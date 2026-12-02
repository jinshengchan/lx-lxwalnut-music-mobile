import { httpFetch } from '../../request'

export default {
  regExps: {
    relWord: /RELWORD=(.+)/,
  },
  requestObj: null,
  async tipSearchBySong(str) {
    this.cancelTipSearch()
    this.requestObj = httpFetch(
      `https://tips.kuwo.cn/t.s?corp=kuwo&newver=3&p2p=1&notrace=0&c=mbox&w=${encodeURIComponent(str)}&encoding=utf8&rformat=json`,
      {
        headers: { Referer: 'http://www.kuwo.cn/' },
        timeout: 4500,
      }
    )
    return this.requestObj.promise.then(({ body, statusCode }) => {
      if (statusCode !== 200 || !Array.isArray(body?.WORDITEMS)) throw new Error('请求失败')
      return body.WORDITEMS
    })
  },
  handleResult(rawData) {
    return rawData.flatMap((item) => {
      const word = typeof item?.RELWORD === 'string' ? item.RELWORD.trim() : ''
      return word ? [word] : []
    })
  },
  cancelTipSearch() {
    if (this.requestObj && this.requestObj.cancelHttp) this.requestObj.cancelHttp()
    this.requestObj = null
  },
  async search(str) {
    return this.tipSearchBySong(str).then((result) => this.handleResult(result))
  },
}
