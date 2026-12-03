import { httpFetch } from '../../request'

const TICKET_URL = 'https://api-vehicle.volcengine.com/v1/video/url'
const headers = { 'User-Agent': 'okhttp/3.12.13', Accept: 'application/json' }
const isFplayUrl = url => typeof url === 'string' &&
  /^https:\/\/(?:[a-z0-9-]+\.)*(?:douyinvod|volcengine|douyin|snssdk)\.com\/video\/fplay(?:\/[a-z0-9_-]+)*\/?\?[^\s#]+$/i.test(url)

const getJson = async (url, params) => {
  const { body, statusCode } = await httpFetch(url, {
    headers, params, redirect: 'error', timeout: 2500,
  }).promise
  if (statusCode !== 200) return null
  return typeof body === 'string' ? JSON.parse(body) : body
}

const listOf = value => Array.isArray(value) ? value : value && typeof value === 'object' ? Object.values(value) : []

const readModel = (value) => {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

const readTicket = async (vid, params) => {
  const body = await getJson(TICKET_URL, { video_id: vid, ...params })
  if (!body || body.errno) return null
  const model = readModel(body.data?.video_model)
  return {
    fallback: body.data?.fallback_api || model?.fallback_api,
    streams: [...listOf(model?.video_list), ...listOf(body.data?.video_list)],
  }
}

export const getOfficialQsCandidates = async (detail) => {
  const vid = detail?.seo_track?.track?.vid
  if (typeof vid !== 'string' || !vid) return []
  const [main, original] = await Promise.all([
    readTicket(vid, { format_type: '6' }).catch(() => null),
    readTicket(vid, { codec_type: '6', format_type: '0' }).catch(() => null),
  ])
  const fplay = isFplayUrl(main?.fallback) ? await getJson(main.fallback).catch(() => null) : null
  return [
    ...listOf(fplay?.video_info?.data?.video_list || fplay?.data?.video_list).map(stream => ({ stream })),
    ...(original?.streams ?? []).map(stream => ({ stream, fromOriginalTicket: true })),
    ...(main?.streams ?? []).map(stream => ({ stream })),
  ]
}
