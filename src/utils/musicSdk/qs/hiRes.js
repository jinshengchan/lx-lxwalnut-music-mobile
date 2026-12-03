import { Buffer } from 'buffer'

const WAVE_PCM_GUID = '0100000000001000800000aa00389b71'

const isHiRes = (sampleRate, bitDepth) => sampleRate >= 48_000 && bitDepth >= 24 && bitDepth <= 32

// Hi-Res 达标判定口径：
// - 无损格式（flac / wav / alac 等能读到位深的）：沿用既有口径，
//   sampleRate >= 48000 且 24 <= bitDepth <= 32。
// - AAC（mp4a）没有位深概念，stsd 里的 sampleSize 恒写 16、不能当位深用，
//   这类只看采样率：sampleRate > 44100 才算达标（48000 及以上过，44100 不过）。
export const isHiResAudioFormat = (fmt) => {
  if (!fmt || !Number.isFinite(fmt.sampleRate) || fmt.sampleRate <= 0) return false
  if (fmt.bitDepth != null) return isHiRes(fmt.sampleRate, fmt.bitDepth)
  return fmt.sampleRate > 44_100
}

// 解析 FLAC STREAMINFO（位于 'fLaC' 后的第一个 metadata block）。
const readFlacFormat = (head) => {
  if (head.length < 42) return undefined
  if ((head[4] & 0x7f) !== 0 || head.readUIntBE(5, 3) !== 34) return undefined
  const info = head.readUInt32BE(18)
  const sampleRate = info >>> 12
  const bitDepth = ((info >>> 4) & 0x1f) + 1
  if (!sampleRate) return undefined
  return { format: 'flac', codec: 'flac', sampleRate, bitDepth }
}

// 在 [start, end) 里找指定类型的 MP4 box，返回 { contentStart, end }。
const findMp4Box = (head, start, end, type) => {
  for (let offset = start; offset + 8 <= end;) {
    let size = head.readUInt32BE(offset)
    const boxType = head.toString('ascii', offset + 4, offset + 8)
    let headerSize = 8
    if (size === 1) {
      if (offset + 16 > end) return undefined
      size = Number(head.readBigUInt64BE(offset + 8))
      headerSize = 16
    } else if (size === 0) {
      size = end - offset
    }
    if (size < headerSize) return undefined
    // 只拿到文件头前缀时，外层 box 声明大小会超过已有数据：钳到 end 继续往里找，
    // 但没法再跳到下一个同级 box，直接结束。
    const boxEnd = Math.min(offset + size, end)
    if (boxType === type) return { contentStart: offset + headerSize, end: boxEnd }
    if (offset + size > end) return undefined
    offset += size
  }
  return undefined
}

// 解析 MP4 头：moov>trak>mdia>minf>stbl>stsd，读第一条音轨的 codec 与采样率。
// mp4a（AAC）不给位深（见 isHiResAudioFormat 的口径注释）；
// alac 条目里带 magic cookie，能读出真实位深与采样率。
export const readMp4AudioFormat = (prefixBase64) => {
  if (!prefixBase64) return undefined
  try {
    const head = Buffer.from(prefixBase64, 'base64')
    if (head.length < 16 || head.toString('ascii', 4, 8) !== 'ftyp') return undefined
    const moov = findMp4Box(head, 0, head.length, 'moov')
    if (!moov) return undefined
    const trak = findMp4Box(head, moov.contentStart, moov.end, 'trak')
    if (!trak) return undefined
    const mdia = findMp4Box(head, trak.contentStart, trak.end, 'mdia')
    if (!mdia) return undefined
    const minf = findMp4Box(head, mdia.contentStart, mdia.end, 'minf')
    if (!minf) return undefined
    const stbl = findMp4Box(head, minf.contentStart, minf.end, 'stbl')
    if (!stbl) return undefined
    const stsd = findMp4Box(head, stbl.contentStart, stbl.end, 'stsd')
    if (!stsd || stsd.contentStart + 8 > stsd.end) return undefined
    const entryStart = stsd.contentStart + 8
    if (entryStart + 36 > head.length) return undefined
    const codec = head.toString('ascii', entryStart + 4, entryStart + 8)
    if (codec === 'mp4a') {
      const sampleRate = head.readUInt32BE(entryStart + 32) >>> 16
      if (!sampleRate) return undefined
      return { format: 'mp4', codec, sampleRate }
    }
    if (codec === 'alac') {
      // stsd 条目内嵌 alac atom：atom 头后是 version/flags(4) + magic cookie，
      // cookie 布局：frameLength(4) compatibleVersion(1) bitDepth(1) pb(1) mb(1)
      // kb(1) numChannels(1) maxRun(2) maxFrameBytes(4) avgBitRate(4) sampleRate(4)
      const entryEnd = Math.min(entryStart + head.readUInt32BE(entryStart), head.length)
      for (let i = entryStart + 8; i + 8 <= entryEnd; i++) {
        if (head.toString('ascii', i + 4, i + 8) !== 'alac') continue
        const dataStart = i + 8 + 4
        if (dataStart + 24 > head.length) return undefined
        const bitDepth = head[dataStart + 5]
        const sampleRate = head.readUInt32BE(dataStart + 20)
        if (!sampleRate || !bitDepth) return undefined
        return { format: 'mp4', codec, sampleRate, bitDepth }
      }
      return undefined
    }
    return undefined
  } catch {
    return undefined
  }
}

// 统一读音频头实际参数：flac / wav / mp4(m4a) 都支持，读不到返回 undefined。
// 返回 { format, codec, sampleRate, bitDepth? }。
export const readAudioFormat = (prefixBase64) => {
  if (!prefixBase64) return undefined
  const head = Buffer.from(prefixBase64, 'base64')
  if (head.length < 8) return undefined
  const magic = head.toString('ascii', 0, 4)
  if (magic === 'fLaC') return readFlacFormat(head)
  if (magic === 'RIFF') {
    const wav = readPcmWav(head)
    if (wav) return { format: 'wav', codec: 'pcm', sampleRate: wav.sampleRate, bitDepth: wav.bitDepth }
    return undefined
  }
  return readMp4AudioFormat(prefixBase64)
}

export const readHiResFormat = (prefixBase64) => {
  const fmt = readAudioFormat(prefixBase64)
  return fmt && isHiResAudioFormat(fmt) ? fmt.format : undefined
}

export const hasPcmWavHeader = prefixBase64 =>
  Boolean(prefixBase64 && readPcmWav(Buffer.from(prefixBase64, 'base64')))

function readPcmWav(head) {
  if (head.toString('ascii', 0, 4) !== 'RIFF' || head.toString('ascii', 8, 12) !== 'WAVE') return undefined
  for (let offset = 12; offset + 8 <= head.length;) {
    const start = offset + 8
    const size = head.readUInt32LE(offset + 4)
    if (start + size > head.length) return undefined
    if (head.toString('ascii', offset, offset + 4) === 'fmt ') {
      if (size < 16 || head.readUInt16LE(start + 2) === 0) return undefined
      const codec = head.readUInt16LE(start)
      const sampleRate = head.readUInt32LE(start + 4)
      const bitsPerSample = head.readUInt16LE(start + 14)
      if (sampleRate === 0 || bitsPerSample === 0 || bitsPerSample > 32) return undefined
      if (codec === 1) return { sampleRate, bitDepth: bitsPerSample }
      if (codec === 0xfffe && size >= 40 && head.readUInt16LE(start + 16) >= 22 &&
          head.toString('hex', start + 24, start + 40) === WAVE_PCM_GUID) {
        const validBits = head.readUInt16LE(start + 18)
        if (validBits > 0 && validBits <= bitsPerSample) return { sampleRate, bitDepth: validBits }
      }
      return undefined
    }
    offset = start + size + (size & 1)
  }
}
