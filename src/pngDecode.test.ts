import { describe, it, expect } from 'vitest'
import { deflateSync } from 'node:zlib'
import { decodePng } from './pngDecode'
import { encodePng } from './pngEncode'

const chunk = (tag: string, data: number[]) => {
  const n = data.length
  // The reader leaves checksums to others
  return [n >>> 24, n >>> 16, n >>> 8, n, ...[...tag].map(c => c.charCodeAt(0)), ...data, 0, 0, 0, 0]
}

interface Png { width: number; height: number; depth: number; type: number; rows: number[][]; extra?: number[]; interlaced?: boolean }

/** `rows` include the filter type that starts each one. The data is split over two chunks. */
function png({ width, height, depth, type, rows, extra = [], interlaced }: Png): Uint8Array {
  const data = [...deflateSync(Uint8Array.from(rows.flat()))]
  return Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...chunk('IHDR', [0, 0, 0, width, 0, 0, 0, height, depth, type, 0, 0, interlaced ? 1 : 0]),
    ...extra, ...chunk('IDAT', data.slice(0, 5)), ...chunk('IDAT', data.slice(5)), ...chunk('IEND', []),
  ])
}

const read = async (image: Png) => Array.from((await decodePng(png(image)))!.data)
const gray = (...levels: number[]) => levels.flatMap(v => [v, v, v, 255])

describe('decodePng', () => {
  it('keeps the exact color of translucent and transparent pixels', async () => {
    const pixels = [200, 100, 50, 0, 1, 2, 3, 1, 9, 8, 7, 128, 255, 255, 255, 255]
    expect(await read({ width: 2, height: 2, depth: 8, type: 6, rows: [[0, ...pixels.slice(0, 8)], [0, ...pixels.slice(8)]] })).toEqual(pixels)
  })

  it('undoes every row filter', async () => {
    const image = [[10, 20, 40], [15, 90, 200], [250, 5, 7], [30, 60, 61], [1, 255, 3]]
    const predict = [
      () => 0,
      (a: number) => a,
      (_: number, b: number) => b,
      (a: number, b: number) => (a + b) >> 1,
      (a: number, b: number, c: number) =>
        [a, b, c].reduce((best, v) => Math.abs(a + b - c - v) < Math.abs(a + b - c - best) ? v : best),
    ]
    const rows = image.map((row, y) => [y, ...row.map((v, x) =>
      (v - predict[y](row[x - 1] ?? 0, image[y - 1]?.[x] ?? 0, image[y - 1]?.[x - 1] ?? 0)) & 255)])
    expect(await read({ width: 3, height: 5, depth: 8, type: 0, rows })).toEqual(gray(...image.flat()))
  })

  it('reads small and large samples', async () => {
    expect(await read({ width: 9, height: 1, depth: 1, type: 0, rows: [[0, 0b10100000, 0x80]] }))
      .toEqual(gray(255, 0, 255, 0, 0, 0, 0, 0, 255))
    expect(await read({ width: 3, height: 1, depth: 2, type: 0, rows: [[0, 0b00011100]] })).toEqual(gray(0, 85, 255))
    expect(await read({ width: 2, height: 1, depth: 4, type: 0, rows: [[0, 0x3F]] })).toEqual(gray(51, 255))
    expect(await read({ width: 1, height: 1, depth: 16, type: 2, rows: [[0, 255, 255, 128, 128, 0, 0]] })).toEqual([255, 128, 0, 255])
  })

  it('reads palettes, their opacity and gray with alpha', async () => {
    const extra = [...chunk('PLTE', [1, 2, 3, 4, 5, 6]), ...chunk('tRNS', [7])]
    expect(await read({ width: 2, height: 1, depth: 4, type: 3, rows: [[0, 0x01]], extra })).toEqual([1, 2, 3, 7, 4, 5, 6, 255])
    expect(await read({ width: 1, height: 1, depth: 8, type: 4, rows: [[0, 90, 40]] })).toEqual([90, 90, 90, 40])
  })

  it('makes a named color transparent', async () => {
    expect(await read({ width: 2, height: 1, depth: 8, type: 2, rows: [[0, 1, 2, 3, 1, 2, 4]], extra: chunk('tRNS', [0, 1, 0, 2, 0, 3]) }))
      .toEqual([1, 2, 3, 0, 1, 2, 4, 255])
  })

  it('reads what our encoder writes', async () => {
    const image = { width: 2, height: 2, pixels: Uint16Array.of(0, 1, 2, 1), palette: [0, 0x12345601, 0xff0000ff] }
    const expected = [0, 0, 0, 0, 0x12, 0x34, 0x56, 1, 255, 0, 0, 255, 0x12, 0x34, 0x56, 1]
    for (const rgba of [true, false]) expect(Array.from((await decodePng(await encodePng(image, rgba)))!.data)).toEqual(expected)
  })

  it('leaves interlaced images to the browser and rejects damaged ones', async () => {
    const image: Png = { width: 2, height: 2, depth: 8, type: 0, rows: [[0, 1, 2], [0, 3, 4]] }
    expect(await decodePng(png({ ...image, interlaced: true }))).toBeNull()
    await expect(decodePng(new Uint8Array(20))).rejects.toThrow('Not a PNG')
    await expect(decodePng(png({ ...image, height: 3 }))).rejects.toThrow('truncated')
    await expect(decodePng(png({ ...image, type: 5 }))).rejects.toThrow('header')
    await expect(decodePng(png({ ...image, rows: [[9, 1, 2], [0, 3, 4]] }))).rejects.toThrow('damaged')
    await expect(decodePng(png(image).slice(0, 50))).rejects.toThrow()
  })
})
