import { Buffer } from 'buffer'

const WAVE_PCM_GUID = '0100000000001000800000aa00389b71'

const isHiRes = (sampleRate, bitDepth) => sampleRate >= 48_000 && bitDepth >= 24 && bitDepth <= 32

export const readHiResFormat = (prefixBase64) => {
  if (!prefixBase64) return undefined
  const head = Buffer.from(prefixBase64, 'base64')
  const magic = head.toString('ascii', 0, 4)
  if (magic === 'fLaC' && head.length >= 42 &&
      (head[4] & 0x7f) === 0 && head.readUIntBE(5, 3) === 34) {
    const info = head.readUInt32BE(18)
    if (isHiRes(info >>> 12, ((info >>> 4) & 0x1f) + 1)) return 'flac'
    return undefined
  }
  const wav = readPcmWav(head)
  if (wav && isHiRes(wav.sampleRate, wav.bitDepth)) return 'wav'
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
