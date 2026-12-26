// PNG writer. A canvas only writes RGBA and rounds translucent colors, so color
// sheets are encoded here to keep their exact palette.

import { crc32 } from './containers/crc32'
import { deflate } from './deflate'

export interface IndexedImage {
  width: number
  height: number
  /** One palette index per pixel. */
  pixels: Uint16Array
  /** 0xRRGGBBAA colors. */
  palette: number[]
}

/** Image pixels as canvas image data. */
export function imageRgba({ pixels, palette }: IndexedImage): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(pixels.length * 4)
  const view = new DataView(out.buffer)
  pixels.forEach((index, i) => view.setUint32(i * 4, palette[index]))
  return out
}

function chunk(tag: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  for (let i = 0; i < 4; i++) out[4 + i] = tag.charCodeAt(i)
  out.set(data, 8)
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
  return out
}

/** Writes an indexed PNG in palette order, or RGBA when asked or when the palette is too big. */
export async function encodePng(image: IndexedImage, rgba = false): Promise<Uint8Array<ArrayBuffer>> {
  const { width, height, pixels, palette } = image
  const indexed = !rgba && palette.length <= 256
  const source = indexed ? pixels : imageRgba(image)
  const stride = width * (indexed ? 1 : 4)
  const rows = new Uint8Array(height * (stride + 1)) // each row starts with filter type 0
  for (let y = 0; y < height; y++) rows.set(source.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1)

  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)
  view.setUint32(0, width)
  view.setUint32(4, height)
  header[8] = 8 // bits per channel or index
  header[9] = indexed ? 3 : 6

  const parts = [Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a), chunk('IHDR', header)]
  if (indexed) {
    parts.push(chunk('PLTE', Uint8Array.from(palette.flatMap(c => [c >>> 24, c >>> 16, c >>> 8]))))
    const alpha = palette.map(c => c & 255)
    if (alpha.some(a => a < 255)) parts.push(chunk('tRNS', Uint8Array.from(alpha)))
  }
  parts.push(chunk('IDAT', await deflate(rows)), chunk('IEND', new Uint8Array(0)))

  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}
