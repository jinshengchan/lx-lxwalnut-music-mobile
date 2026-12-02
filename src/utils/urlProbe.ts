import { NativeModules } from 'react-native'

export const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36'

export interface FileProbeResult {
  status: number
  headers: { get: (name: string) => string | null }
  totalBytes: number
  hasBody: boolean
}

export const probeAudioRange = async (
  url: string,
  extraHeaders: Record<string, string> = {},
  timeout = 10000
): Promise<FileProbeResult | null> => {
  try {
    const result: { status: number; headers: Record<string, string>; hasBody: boolean } =
      await NativeModules.UtilsModule.probeAudioRange(url, extraHeaders, timeout)
    const get = (name: string): string | null => result.headers[name.toLowerCase()] ?? null
    const rangeLength = get('content-range')?.match(/\/(\d+)\s*$/)?.[1]
    const fullLength = result.status === 200 ? get('content-length') : null
    const total = Number(rangeLength ?? fullLength ?? 0)
    return {
      status: result.status,
      headers: { get },
      totalBytes: Number.isSafeInteger(total) && total > 0 ? total : 0,
      hasBody: result.hasBody,
    }
  } catch {
    return null
  }
}
