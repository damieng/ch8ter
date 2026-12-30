import { describe, it, expect } from 'vitest'
import { isBmFontText, parseBmFont, readBmFont, buildFontFromPage, type PixelSource } from './bmFontParser'
import { packBmFontAtlas, bmFontDescriptorText, renderAtlas } from './bmFontWriter'
import { imageRgba } from '../pngEncode'
import type { FontWriteData } from '../fontSave'

const DESCRIPTOR = `info face="Test" size=8 bold=0 italic=0 charset="" unicode=1 stretchH=100 smooth=0 aa=1 padding=0,0,0,0 spacing=1,1 outline=0
common lineHeight=8 base=7 scaleW=32 scaleH=16 pages=1 packed=0
page id=0 file="test_0.png"
chars count=2
char id=65 x=0 y=0 width=3 height=5 xoffset=1 yoffset=2 xadvance=6 page=0 chnl=15
char id=66 x=16 y=0 width=4 height=6 xoffset=0 yoffset=1 xadvance=7 page=0 chnl=15
`

function makeImage(width: number, height: number, paint: (x: number, y: number) => boolean): PixelSource {
  const data = new Uint8ClampedArray(width * height * 4) // all zero = background
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (paint(x, y)) {
        const o = (y * width + x) * 4
        data[o] = 255; data[o + 1] = 255; data[o + 2] = 255; data[o + 3] = 255
      }
  return { width, height, data }
}

describe('bmFontParser', () => {
  it('sniffs text descriptors, including binary FNT false positives', () => {
    const enc = new TextEncoder()
    expect(isBmFontText(enc.encode('info face="x" size=8\n').buffer as ArrayBuffer)).toBe(true)
    expect(isBmFontText(enc.encode('\uFEFFinfo face="x"\n').buffer as ArrayBuffer)).toBe(true)
    const bin = new Uint8Array([0x00, 0x02, 0, 0, 0, 0, 0, 0])
    expect(isBmFontText(bin.buffer as ArrayBuffer)).toBe(false)
  })

  it('parses info/common/page/char sections', () => {
    const desc = parseBmFont(DESCRIPTOR)
    expect(desc.face).toBe('Test')
    expect(desc.lineHeight).toBe(8)
    expect(desc.base).toBe(7)
    expect(desc.scaleW).toBe(32)
    expect(desc.pages).toEqual([{ id: 0, file: 'test_0.png' }])
    expect(desc.chars.length).toBe(2)
    expect(desc.chars[0]).toEqual({ id: 65, x: 0, y: 0, width: 3, height: 5, xoffset: 1, yoffset: 2, xadvance: 6, page: 0, chnl: 15 })
  })

  it('builds a font from page pixels, honouring offsets and advances', () => {
    const desc = parseBmFont(DESCRIPTOR)
    // 32x16 atlas: glyph A occupies (0..2, 0..4) as a diagonal+block pattern
    const image = makeImage(32, 16, (x, y) => x < 3 && y < 5 && (x === y || x === 2))
    const built = buildFontFromPage(desc, 0, image)

    expect(built.startChar).toBe(65)
    expect(built.glyphWidth).toBe(4)   // max width
    expect(built.glyphHeight).toBe(7)  // max yoffset+height
    expect(built.spacingMode).toBe('proportional')
    expect(built.baseline).toBe(7)     // the bottom edge, since no glyph reaches below it
    expect(built.populated).toEqual(new Set([0, 1]))
    expect(built.glyphMeta[0]).toEqual({ dwidth: [6, 0] })

    // Glyph A pixel source (2,2) is on (x===y diagonal) → cell (3,4)
    const bpr = Math.ceil(built.glyphWidth / 8)
    const on = (x: number, y: number) =>
      (built.fontData[y * bpr + (x >> 3)] & (0x80 >> (x & 7))) !== 0
    expect(on(3, 4)).toBe(true)   // source (2,2)
    expect(on(1, 4)).toBe(false)  // source (0,2): not on the diagonal
    expect(on(2, 2)).toBe(false)  // source (1,0): off
  })

  it('preserves an explicit zero advance and leaves a missing advance unspecified', () => {
    const desc = parseBmFont(DESCRIPTOR.replace('xadvance=6', 'xadvance=0').replace('xadvance=7', ''))
    const built = buildFontFromPage(desc, 0, makeImage(32, 16, (x, y) => x === y))
    expect(built.glyphMeta).toEqual([{ dwidth: [0, 0] }, null])
    expect(built.spacingMode).toBe('proportional')
  })

  it('keeps every glyph inside its own cell whatever its offsets', () => {
    const char = (id: number, width: number, height: number, xoffset: number, yoffset: number) =>
      `char id=${id} x=0 y=0 width=${width} height=${height} xoffset=${xoffset} yoffset=${yoffset} xadvance=8 page=0 chnl=15`
    const desc = parseBmFont([
      'info face="Offsets" size=8',
      'common lineHeight=8 base=6 scaleW=32 scaleH=32 pages=1 packed=0',
      'page id=0 file="p.png"',
      char(65, 8, 2, 1, 0),   // widest glyph, pushed past its own width
      char(66, 2, 2, -3, -1), // overhangs the origin on both sides
      char(67, 1, 8, 0, 0),
    ].join('\n'))
    // Ink covers the glyphs only, so the page's background stays the common colour
    const built = buildFontFromPage(desc, 0, makeImage(32, 32, (x, y) => x < 8 && y < 8))

    expect(built.glyphWidth).toBe(9)
    expect(built.glyphHeight).toBe(8)
    const rows = (glyph: number) => Array.from({ length: 8 }, (_, y) =>
      (built.fontData[(glyph * 8 + y) * 2] << 8) | built.fontData[(glyph * 8 + y) * 2 + 1])
    expect(rows(0)).toEqual([0x7f80, 0x7f80, 0, 0, 0, 0, 0, 0])
    expect(rows(1)).toEqual([0xc000, 0xc000, 0, 0, 0, 0, 0, 0])
    expect(rows(2)).toEqual(Array(8).fill(0x8000))
  })

  it('rejects missing pages and oversized ranges', () => {
    const desc = parseBmFont(DESCRIPTOR)
    expect(() => buildFontFromPage(desc, 3, makeImage(8, 8, () => false))).toThrow('no chars')
  })
})

function makeWriteData(): FontWriteData {
  // Two 8x8 glyphs with distinctive bits and per-glyph advances
  const fontData = new Uint8Array(16)
  fontData[0] = 0x80 // glyph 0: pixel (0,0)
  fontData[8] = 0x41 // glyph 1: pixels (0,0) and (6,0)
  return {
    fontData,
    glyphWidth: 8,
    glyphHeight: 8,
    startChar: 65,
    glyphCount: 2,
    baseline: 7,
    meta: null,
    glyphMeta: [{ dwidth: [6, 0] }, { dwidth: [9, 0] }],
    fontName: 'Out',
  }
}

describe('bmFontWriter', () => {
  it('packs trimmed glyphs and emits a valid descriptor', () => {
    const data = makeWriteData()
    const atlas = packBmFontAtlas(data)
    expect(atlas.placements.length).toBe(2)
    // Glyph 0: single pixel → 1x1 rect at (0,0), yoffset 0
    expect(atlas.placements[0]).toMatchObject({ id: 65, width: 1, height: 1, xoffset: 0, yoffset: 0, xadvance: 6 })
    // Glyph 1: pixels span (1..7,0) → 7x1 rect at x=1, xadvance 9
    expect(atlas.placements[1]).toMatchObject({ id: 66, width: 7, height: 1, xoffset: 1, yoffset: 0, xadvance: 9 })
    // Non-overlapping placements
    expect(atlas.placements[1].x).toBeGreaterThanOrEqual(atlas.placements[0].x + 1)

    const text = bmFontDescriptorText(data, atlas, 'out_0.png')
    expect(text).toContain('info face="Out"')
    expect(text).toContain('page id=0 file="out_0.png"')
    expect(text).toContain('chars count=2')

    // The writer's own descriptor parses back through the reader
    const desc = parseBmFont(text)
    expect(desc.chars.length).toBe(2)
    expect(desc.chars[1].xadvance).toBe(9)
  })

  it('fits a wide, shallow glyph even when the area estimate is too small', () => {
    const data = { ...makeWriteData(), glyphWidth: 32, glyphHeight: 1, glyphCount: 1, fontData: new Uint8Array(4).fill(255) }
    const atlas = packBmFontAtlas(data)
    expect(atlas.scaleW).toBeGreaterThanOrEqual(32)
    expect(renderAtlas(data, atlas).pixels.filter(Boolean)).toHaveLength(32)
    expect(() => packBmFontAtlas(data, 16)).toThrow(/maximum size/)
  })

  it('renders atlas pixels at the placed positions', () => {
    const data = makeWriteData()
    const atlas = packBmFontAtlas(data)
    const rgba = imageRgba(renderAtlas(data, atlas))
    const p0 = atlas.placements[0]
    const o0 = (p0.y * atlas.scaleW + p0.x) * 4
    expect(rgba[o0 + 3]).toBe(255)   // glyph pixel opaque
    const p1 = atlas.placements[1]
    const o1 = (p1.y * atlas.scaleW + p1.x + p1.width - 1) * 4
    expect(rgba[o1 + 3]).toBe(255)   // second glyph's rightmost pixel
    const oBg = (p1.y * atlas.scaleW + p1.x + p1.width + 2) * 4
    expect(rgba[oBg + 3]).toBe(0)    // background transparent
  })
})

describe('the BMFont glyph for missing characters', () => {
  const page = { width: 16, height: 8, data: new Uint8ClampedArray(16 * 8 * 4) }
  page.data[3] = 255

  it('is left out of a text descriptor', () => {
    const desc = parseBmFont([
      'common lineHeight=8 base=7 scaleW=16 scaleH=8 pages=1', 'page id=0 file="a.png"',
      'char id=-1 x=8 y=0 width=8 height=8 xadvance=8', 'char id=65 x=0 y=0 width=8 height=8 xadvance=8',
    ].join('\n'))
    const font = buildFontFromPage(desc, 0, page)
    expect(font.startChar).toBe(65)
    expect(font.fontData).toHaveLength(8)
  })

  it.each([[2, 0xFFFF], [3, 0xFFFFFFFF]])('is left out of a binary descriptor, version %i', (version, id) => {
    const record = (code: number) => {
      const view = new DataView(new ArrayBuffer(version < 3 ? 18 : 20))
      if (version < 3) view.setUint16(0, code, true)
      else view.setUint32(0, code, true)
      return [...new Uint8Array(view.buffer)]
    }
    const chars = [...record(id), ...record(65)]
    const counted = version < 3 ? 4 : 0
    const bytes = Uint8Array.from([0x42, 0x4D, 0x46, version, 3, 6 + counted, 0, 0, 0, ...'a.png\0'.split('').map(c => c.charCodeAt(0)),
      4, chars.length + counted, 0, 0, 0, ...chars])
    expect(readBmFont(bytes.buffer).chars.map(c => c.id)).toEqual([65])
  })
})
