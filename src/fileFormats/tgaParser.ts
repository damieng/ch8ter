// Read Truevision TGA images, which browsers cannot decode. BMFont and other
// game tools write font textures as TGA.
//
// Supports true-colour (24/32-bit) and greyscale (8-bit) images, plain or
// run-length encoded. Colour-mapped images are rejected.

import type { PixelSource } from './bmFontParser'

const HEADER_SIZE = 18
const RLE = 8

export function parseTga(bytes: Uint8Array): PixelSource {
  if (bytes.length < HEADER_SIZE) throw new Error('TGA file is too small')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const type = bytes[2]
  const width = view.getUint16(12, true)
  const height = view.getUint16(14, true)
  const depth = bytes[16]
  const descriptor = bytes[17]

  const grey = (type & ~RLE) === 3
  if (!(grey && depth === 8) && !((type & ~RLE) === 2 && (depth === 24 || depth === 32)))
    throw new Error(`Unsupported TGA image (type ${type}, ${depth} bits per pixel)`)
  if (width === 0 || height === 0) throw new Error('TGA image has no pixels')

  const pixelSize = depth / 8
  const count = width * height
  // The image id and an unused colour map can sit between header and pixels
  const mapBytes = bytes[1] ? view.getUint16(5, true) * Math.ceil(bytes[7] / 8) : 0
  let pos = HEADER_SIZE + bytes[0] + mapBytes
  // A run packet covers at most 128 pixels, so this bounds the allocation below
  const smallest = type & RLE ? Math.ceil(count / 128) * (1 + pixelSize) : count * pixelSize
  if (pos + smallest > bytes.length) throw new Error('TGA image is truncated')

  const data = new Uint8ClampedArray(count * 4)
  const rightToLeft = (descriptor & 0x10) !== 0
  const topToBottom = (descriptor & 0x20) !== 0
  const put = (index: number, src: number) => {
    const col = index % width
    const row = Math.floor(index / width)
    const x = rightToLeft ? width - 1 - col : col
    const y = topToBottom ? row : height - 1 - row
    const out = (y * width + x) * 4
    data[out] = bytes[grey ? src : src + 2]
    data[out + 1] = bytes[grey ? src : src + 1]
    data[out + 2] = bytes[src]
    data[out + 3] = depth === 32 ? bytes[src + 3] : 255
  }

  let index = 0
  while (index < count) {
    const packet = type & RLE ? bytes[pos++] : 0
    const run = packet >= 0x80
    const length = type & RLE ? Math.min((packet & 0x7F) + 1, count - index) : count
    if (pos + (run ? 1 : length) * pixelSize > bytes.length) throw new Error('TGA image is truncated')
    for (let i = 0; i < length; i++) put(index++, run ? pos : pos + i * pixelSize)
    pos += (run ? 1 : length) * pixelSize
  }
  return { width, height, data }
}
