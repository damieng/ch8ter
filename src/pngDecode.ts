// PNG reader. A canvas multiplies colors by their opacity, which changes
// translucent colors and wipes transparent ones. Font textures keep glyphs in
// separate channels, so their pixels have to be read exactly.

import { inflate } from './deflate'

export interface RgbaImage {
  width: number
  height: number
  data: Uint8ClampedArray
}

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
/** Samples per pixel for each color type. */
const SAMPLES: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }
const INDEXED = 3
const MAX_PIXELS = 1 << 27

/** Undo the row filters in place. Each row starts with its filter type. */
function unfilter(rows: Uint8Array, stride: number, height: number, bpp: number) {
  for (let y = 0; y < height; y++) {
    const start = y * (stride + 1) + 1
    const above = start - stride - 1
    const filter = rows[start - 1]
    if (filter > 4) throw new Error('PNG image is damaged')
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? rows[start + x - bpp] : 0
      const b = y > 0 ? rows[above + x] : 0
      const c = x >= bpp && y > 0 ? rows[above + x - bpp] : 0
      let guess = 0
      if (filter === 1) guess = a
      else if (filter === 2) guess = b
      else if (filter === 3) guess = (a + b) >> 1
      else if (filter === 4) {
        const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c)
        guess = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      rows[start + x] += guess
    }
  }
}

/** Decode a PNG, or return null for an interlaced one, which this doesn't read. */
export async function decodePng(bytes: Uint8Array): Promise<RgbaImage | null> {
  if (SIGNATURE.some((b, i) => bytes[i] !== b)) throw new Error('Not a PNG image')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let width = 0, height = 0, depth = 0, type = -1
  let palette: Uint8Array = new Uint8Array(0)
  let transparency: Uint8Array | null = null
  const parts: Uint8Array[] = []

  for (let pos = 8; pos + 12 <= bytes.length;) {
    const length = view.getUint32(pos)
    const tag = String.fromCharCode(...bytes.subarray(pos + 4, pos + 8))
    const data = bytes.subarray(pos + 8, pos + 8 + length)
    if (data.length < length) throw new Error('PNG image is truncated')
    if (tag === 'IHDR' && length >= 13) {
      width = view.getUint32(pos + 8)
      height = view.getUint32(pos + 12)
      depth = data[8]
      type = data[9]
      if (data[12] !== 0) return null
    } else if (tag === 'PLTE') palette = data
    else if (tag === 'tRNS') transparency = data
    else if (tag === 'IDAT') parts.push(data)
    else if (tag === 'IEND') break
    pos += 12 + length
  }

  const samples = SAMPLES[type]
  if (!samples || ![1, 2, 4, 8, 16].includes(depth) || width === 0 || height === 0) throw new Error('PNG image has a bad header')
  if (width * height > MAX_PIXELS) throw new Error('PNG image is too large')

  const packed = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let offset = 0
  for (const part of parts) {
    packed.set(part, offset)
    offset += part.length
  }
  const rows = await inflate(packed)
  const stride = Math.ceil(width * samples * depth / 8)
  if (rows.length < height * (stride + 1)) throw new Error('PNG image is truncated')
  unfilter(rows, stride, height, Math.max(1, samples * depth >> 3))

  const out = new Uint8ClampedArray(width * height * 4)
  const max = (1 << depth) - 1
  // A gray or RGB image can name one color as transparent, at full precision
  const key = transparency && type !== INDEXED && samples !== 4 && transparency.length >= samples * 2
    ? Array.from({ length: samples }, (_, i) => transparency[i * 2] << 8 | transparency[i * 2 + 1])
    : null
  const sample = [0, 0, 0, 0]
  for (let y = 0, o = 0; y < height; y++) {
    const start = y * (stride + 1) + 1
    for (let x = 0; x < width; x++, o += 4) {
      for (let s = 0; s < samples; s++) {
        const i = x * samples + s
        sample[s] = depth === 16 ? rows[start + i * 2] << 8 | rows[start + i * 2 + 1]
          : depth === 8 ? rows[start + i]
          : rows[start + (i * depth >> 3)] >> (8 - depth - (i * depth & 7)) & max
      }
      if (type === INDEXED) {
        const entry = sample[0]
        for (let k = 0; k < 3; k++) out[o + k] = palette[entry * 3 + k] ?? 0
        out[o + 3] = transparency?.[entry] ?? 255
        continue
      }
      const gray = samples < 3
      for (let k = 0; k < 3; k++) out[o + k] = sample[gray ? 0 : k] * 255 / max
      const alpha = samples === 2 || samples === 4
      out[o + 3] = alpha ? sample[samples - 1] * 255 / max : key?.every((v, i) => v === sample[i]) ? 0 : 255
    }
  }
  return { width, height, data: out }
}
