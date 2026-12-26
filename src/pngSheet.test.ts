import { inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { setBit } from './bitUtils'
import { crc32 } from './containers/crc32'
import { bmFontDescriptorText, packBmFontAtlas, renderAtlas } from './fileFormats/bmFontWriter'
import { extractColors, extractGlyphs } from './fileFormats/pngImport'
import type { FontColor } from './fontColor'
import { encodePng, imageRgba, type IndexedImage } from './pngEncode'
import { defaultExportSettings, type ExportSettings } from './pngExportLayout'
import { renderSheet } from './pngSheet'

const RED = 0xff0000ff, GLASS = 0x0000ff80, WHITE = 0xffffffff

/** Two 3×2 glyphs. Digits are palette entries. */
function font(rows = ['12.', '..3', '333', '1.1'], palette = [0, RED, GLASS, WHITE], textColor?: number) {
  const pixels = Uint8Array.from(rows.join(''), c => c === '.' ? 0 : Number(c))
  const fontData = new Uint8Array(rows.length)
  pixels.forEach((index, i) => { if (index) setBit(fontData, Math.floor(i / 3), i % 3) })
  const color: FontColor = { pixels, palette: palette.map((rgba, i) => i === textColor ? { rgba, text: true } : { rgba }) }
  return { fontData, color, glyphWidth: 3, glyphHeight: 2, glyphCount: rows.length / 2, startChar: 65,
    baseline: 1, meta: null, glyphMeta: null, fontName: 'T' }
}

const settings = (over: Partial<ExportSettings> = {}): ExportSettings =>
  ({ ...defaultExportSettings(32), gapX: 0, gapY: 0, borderX: 0, borderY: 0, bgTransparent: true, ...over })

const rows = ({ width, height, pixels }: IndexedImage) =>
  Array.from({ length: height }, (_, y) => Array.from(pixels.subarray(y * width, (y + 1) * width)).join(''))

const imageData = (image: IndexedImage) =>
  ({ width: image.width, height: image.height, data: imageRgba(image) }) as unknown as ImageData

describe('renderSheet', () => {
  it('keeps the palette in order, with the background first', () => {
    const image = renderSheet(font(), settings())
    expect(rows(image)).toEqual(['120333', '003101'])
    expect(image.palette).toEqual([0, RED, GLASS, WHITE])
  })

  it('draws mono fonts and the text color in the foreground', () => {
    const { color: _, ...mono } = font()
    const image = renderSheet(mono, settings({ fg: '#123456', bg: '#abcdef', bgTransparent: false }))
    expect(rows(image)).toEqual(['110111', '001101'])
    expect(image.palette).toEqual([0xabcdefff, 0x123456ff])
    expect(renderSheet(font(undefined, undefined, 3), settings({ fg: '#123456' })).palette).toEqual([0, RED, GLASS, 0x123456ff])
    expect(renderSheet(font(undefined, undefined, 2), settings({ fg: '#123456' })).palette).toEqual([0, RED, 0x12345680, WHITE])
  })

  it('blends translucent colors into a solid background', () => {
    const { palette } = renderSheet(font(), settings({ bg: '#ffffff', bgTransparent: false }))
    expect(palette).toEqual([WHITE, RED, 0x7f7fffff, WHITE])
  })

  it('scales glyphs and draws the border and divisions around them', () => {
    const image = renderSheet(font(['1.1', '.1.', '111', '...'], [0, RED]),
      settings({ scale: 2, gapX: 1, borderX: 1, borderY: 1, borderColor: '#000000', divisionColor: '#00ff00' }))
    expect(rows(image)).toEqual([
      '222222222222222', '211001131111112', '211001131111112', '200110030000002', '200110030000002', '222222222222222',
    ])
    expect(image.palette).toEqual([0, RED, 0x000000ff, 0x00ff00ff])
  })

  it('comes back unchanged through PNG import', () => {
    const f = font()
    const layout = settings({ scale: 3, gapX: 2, gapY: 1, borderX: 2, borderY: 3, cols: 1 })
    const image = imageData(renderSheet(f, layout))
    const grid = { ...layout, glyphWidth: 3, glyphHeight: 2 }
    const back = extractGlyphs(image, grid, undefined, null, extractColors(image, grid))
    expect(back.fontData).toEqual(f.fontData)
    const colors = (c: FontColor) => Array.from(c.pixels, i => c.palette[i].rgba)
    expect(colors(back.color!)).toEqual(colors(f.color))
  })
})

/** Minimal reader for the files encodePng writes. */
function decode(png: Uint8Array) {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  const chunks: Record<string, Uint8Array> = {}
  expect(Array.from(png.subarray(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
  for (let at = 8; at < png.length;) {
    const size = view.getUint32(at)
    chunks[String.fromCharCode(...png.subarray(at + 4, at + 8))] = png.slice(at + 8, at + 8 + size)
    expect(view.getUint32(at + 8 + size)).toBe(crc32(png.subarray(at + 4, at + 8 + size)))
    at += size + 12
  }
  const width = new DataView(chunks.IHDR.buffer).getUint32(0)
  const height = new DataView(chunks.IHDR.buffer).getUint32(4)
  const type = chunks.IHDR[9]
  const raw = inflateSync(chunks.IDAT)
  const stride = raw.length / height
  expect(stride).toBe(1 + width * (type === 3 ? 1 : 4))
  const data = Array.from({ length: height }, (_, y) => Array.from(raw.subarray(y * stride + 1, (y + 1) * stride)))
  return { width, height, type, data: data.flat(), chunks }
}

describe('encodePng', () => {
  const image: IndexedImage = { width: 3, height: 2, pixels: Uint16Array.of(0, 1, 2, 2, 1, 0), palette: [0, RED, GLASS] }

  it('writes an indexed PNG with the palette in order', async () => {
    const png = decode(await encodePng(image))
    expect([png.width, png.height, png.type]).toEqual([3, 2, 3])
    expect(png.data).toEqual([0, 1, 2, 2, 1, 0])
    expect(Array.from(png.chunks.PLTE)).toEqual([0, 0, 0, 255, 0, 0, 0, 0, 255])
    expect(Array.from(png.chunks.tRNS)).toEqual([0, 255, 128])
    expect(decode(await encodePng({ ...image, palette: [WHITE, RED, 255] })).chunks.tRNS).toBeUndefined()
  })

  it('writes RGBA on request and for more than 256 colors', async () => {
    const png = decode(await encodePng(image, true))
    expect(png.type).toBe(6)
    expect(png.data).toEqual(Array.from(imageRgba(image)))
    const palette = Array.from({ length: 258 }, (_, i) => (i * 256 + 255) >>> 0)
    const big = decode(await encodePng({ width: 2, height: 1, pixels: Uint16Array.of(1, 257), palette }))
    expect(big.type).toBe(6)
    expect(big.data).toEqual([0, 0, 1, 255, 0, 1, 1, 255])
  })
})

describe('color BMFont', () => {
  it('draws the atlas in the font colors, with the text color in white', () => {
    const f = font(['12.', '..3', '...', '.1.'], [0, RED, GLASS, 0x112233ff], 3)
    const atlas = packBmFontAtlas(f)
    const image = renderAtlas(f, atlas)
    const [a, b] = atlas.placements
    const at = (x: number, y: number) => image.palette[image.pixels[y * image.width + x]]
    expect([at(a.x, a.y), at(a.x + 1, a.y), at(a.x + 2, a.y), at(a.x + 2, a.y + 1)]).toEqual([RED, GLASS, 0, WHITE])
    expect(at(b.x, b.y)).toBe(RED)
    expect(bmFontDescriptorText(f, atlas, 'p.png')).toContain('chnl=15')
  })
})
