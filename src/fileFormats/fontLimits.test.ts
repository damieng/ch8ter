// What a font can ask for: wide ranges of codes that real fonts have, and
// sizes that only a damaged file states, which must fail quickly.

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { loadFontFile } from '../fontLoad'
import { saveFontFile, type FontWriteData } from '../fontSave'
import { writeWindowsFnt } from './windowsFntWriter'
import { buildFontFromPage, parseBmFont } from './bmFontParser'
import { parseGdosFont } from './gdosFontParser'
import { allocGlyphs } from './glyphUtils'
import { parsePcf } from './pcfParser'
import { parseSbit } from './sbitParser'
import { parseWindowsFnt } from './windowsFntParser'

function save(ext: string, data: FontWriteData): ArrayBuffer {
  const saved = ext === '.fnt' ? writeWindowsFnt(data)
    : saveFontFile(ext, { ...data, encodings: null, detectedCharset: '', populated: null, spacingMode: 'monospace', useCalcMissing: false })
  const bytes = typeof saved === 'string' ? new TextEncoder().encode(saved) : saved
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

/** A font of 8×8 glyphs with ink in the first and last. */
function font(startChar: number, last: number, overrides: Partial<FontWriteData> = {}): FontWriteData {
  const glyphCount = last - startChar + 1
  const fontData = new Uint8Array(glyphCount * 8)
  fontData[0] = 0x80
  fontData[fontData.length - 1] = 0x01
  return { fontData, glyphWidth: 8, glyphHeight: 8, startChar, glyphCount, baseline: 7, meta: null, glyphMeta: null, fontName: 'Wide', ...overrides }
}

/** Fails instead of hanging. The files here take well under a second. */
function quickly(run: () => unknown, limit = 5000) {
  const start = performance.now()
  try {
    run()
  } catch { /* refusing the file is fine */ }
  expect(performance.now() - start).toBeLessThan(limit)
}

describe('fonts that span more than 65,536 codes', () => {
  // Up to an emoji
  const wide = font(0x41, 0x1F600)

  it.each(['.bdf', '.yaff', '.psf'])('open again from %s', ext => {
    const opened = loadFontFile('wide' + ext, save(ext, wide))
    expect(opened).toMatchObject({ startChar: 0x41, glyphCount: wide.glyphCount })
    expect(opened.fontData[0]).toBe(0x80)
    expect(opened.fontData.at(-1)).toBe(0x01)
  })

  it('open from BMFont', () => {
    const desc = parseBmFont([
      'common lineHeight=8 base=7 scaleW=8 scaleH=8 pages=1', 'page id=0 file="a.png"',
      'char id=65 width=8 height=8 xadvance=8', 'char id=128512 width=8 height=8 xadvance=8',
    ].join('\n'))
    const page = { width: 8, height: 8, data: new Uint8ClampedArray(8 * 8 * 4) }
    page.data[3] = 255
    expect(buildFontFromPage(desc, 0, page).fontData).toHaveLength(wide.fontData.length)
  })

  // The glyph count is a 16-bit number, and glyph 65,535 means none
  it('fill a PCF with up to 65,535 glyphs', () => {
    const full = (last: number) => font(0, last, { fontData: new Uint8Array((last + 1) * 8).fill(0xA5) })
    const opened = loadFontFile('full.pcf', save('.pcf', full(0xFFFE)))
    expect(opened).toMatchObject({ startChar: 0, glyphCount: 0xFFFF })
    expect(opened.fontData.every(b => b === 0xA5)).toBe(true)
    expect(() => save('.pcf', full(0xFFFF))).toThrow('65,535 glyphs')
  })

  it('are refused by PDB, which has codes up to 32,767', () => {
    expect(() => save('.pdb', wide)).toThrow('character codes from 0 to 32767')
    const top = loadFontFile('top.pdb', save('.pdb', font(0x7FF0, 0x7FFF)))
    expect(top.startChar).toBe(0x7FF0)
  })

  it('are refused by PDB when its 16-bit positions run out', () => {
    const glyphMeta = Array.from({ length: 0x2100 }, () => ({ dwidth: [8, 0] as [number, number] }))
    expect(() => save('.pdb', font(0, 0x20FF, { glyphMeta }))).toThrow('65535 pixels')
    expect(() => save('.pdb', font(0, 0xFF, {
      glyphMeta: glyphMeta.slice(0, 256), glyphWidth: 128, glyphHeight: 64, fontData: new Uint8Array(256 * 16 * 64),
    }))).toThrow('128 KB')
  })
})

describe('allocGlyphs', () => {
  it('allows the largest plausible font', () => {
    expect(allocGlyphs('Test', 65536, 64, 64)).toHaveLength(65536 * 512)
  })

  it.each([[2e9, 1, 1, false], [256, 65535, 65535, false], [10, 8, -4, false], [NaN, 8, 8, false], [0x110000, 16, 16, true]])(
    'refuses %i glyphs of %i×%i, color %s', (count, w, h, color) => {
      expect(() => allocGlyphs('Test', count, w, h, color)).toThrow('Test font is too large, or damaged')
    })
})

describe('damaged files', () => {
  it('Windows FNT with an impossible cell', () => {
    const buf = save('.fnt', font(32, 95))
    const view = new DataView(buf)
    view.setUint16(86, 65535, true)
    view.setUint16(88, 65535, true)
    expect(() => parseWindowsFnt(buf)).toThrow('Windows FNT font is too large')
  })

  it('Windows FNT with glyphs wider than its cell', () => {
    const buf = save('.fnt', font(65, 66))
    const view = new DataView(buf)
    view.setUint16(118, 40, true)
    const { fontData } = parseWindowsFnt(buf)
    // The first glyph's extra columns must not land in the second
    expect([...fontData.subarray(8)]).toEqual([0, 0, 0, 0, 0, 0, 0, 1])
  })

  it('Windows FNT that claims many more columns than its glyphs have', () => {
    const buf = save('.fnt', font(0, 255, { glyphHeight: 4000, fontData: new Uint8Array(256 * 4000).fill(0xFF) }))
    const view = new DataView(buf)
    expect(view.getUint16(0, true)).toBe(0x300)
    view.setUint16(99, 65535, true)
    quickly(() => parseWindowsFnt(buf), 3000)
    expect(parseWindowsFnt(buf).fontData.every(b => b === 0xFF)).toBe(true)
  })

  it('GDOS with a grid far larger than its raster', () => {
    // Every other offset is at the right edge, so half of 65,536 characters are 65,535 pixels wide
    const count = 65535, width = 8192
    const buf = new ArrayBuffer(88 + (count + 1) * 2 + width)
    const view = new DataView(buf)
    view.setUint16(38, count - 1)
    view.setUint32(72, 88)
    view.setUint32(76, 88 + (count + 1) * 2)
    view.setUint16(80, width)
    view.setUint16(82, 1)
    for (let i = 1; i <= count; i += 2) view.setUint16(88 + i * 2, 65535)
    expect(() => parseGdosFont(buf)).toThrow('GDOS font is too large')
  })

  /** Position of a PCF table. */
  function pcfTable(view: DataView, type: number) {
    for (let i = 0; i < view.getInt32(4, true); i++) {
      if (view.getInt32(8 + i * 16, true) === type) return view.getInt32(8 + i * 16 + 12, true)
    }
    throw new Error('No such table')
  }

  it('PCF with an impossible line height', () => {
    const buf = save('.pcf', font(32, 126))
    const view = new DataView(buf)
    for (const type of [1 << 1, 1 << 8]) view.setInt32(pcfTable(view, type) + 12, 0x7FFFFFFF)
    expect(() => parsePcf(buf)).toThrow('PCF font is too large')
  })

  it('PCF whose glyphs are all enormous', () => {
    // 65,535 glyphs of 32,767×65,534 in a small cell, all on the same few bytes
    const count = 65535, bitmaps = 40 + 8 + count * 12
    const buf = new ArrayBuffer(bitmaps + 8 + count * 4 + 16 + 64)
    const view = new DataView(buf)
    view.setUint32(0, 0x70636601, true)
    view.setInt32(4, 2, true)
    const entry = [1 << 2, 0, 8 + count * 12, 40, 1 << 3, 8, 8 + count * 4 + 16, bitmaps]
    entry.forEach((n, i) => view.setInt32(8 + i * 4, n, true))
    view.setInt32(44, count, true)
    for (let i = 0; i < count; i++) {
      [0, 32767, 8, 32767, 32767].forEach((n, k) => view.setInt16(48 + i * 12 + k * 2, n, true))
    }
    view.setInt32(bitmaps, 8, true)
    view.setInt32(bitmaps + 4, count, true)
    expect(() => parsePcf(buf)).toThrow('PCF font is too large')
  })

  it('PCF with text outside its string table', () => {
    const buf = save('.pcf', font(65, 66))
    const view = new DataView(buf)
    const names = pcfTable(view, 1 << 7), properties = pcfTable(view, 1)
    view.setInt32(names + 8, -0x7FFFFFFF)
    view.setInt32(names + 12, 0x7FFFFFFF)
    view.setInt32(properties + 8, -0x7FFFFFFF)
    const start = performance.now()
    expect(parsePcf(buf).glyphMeta?.slice(0, 2).map(g => g?.name)).toEqual(['', ''])
    expect(performance.now() - start).toBeLessThan(1000)
  })

  const sbit = (name: string) => {
    const bytes = readFileSync(resolve(__dirname, '../testFixtures/ttf', name))
    return new Uint8Array(bytes).buffer
  }

  /** Position of a TrueType table. */
  function ttfTable(view: DataView, tag: string) {
    for (let i = 0; i < view.getUint16(4); i++) {
      const at = 12 + i * 16
      if ([...tag].every((c, k) => view.getUint8(at + k) === c.charCodeAt(0))) return view.getUint32(at + 8)
    }
    throw new Error('No such table')
  }

  it('TrueType that claims four billion sizes', () => {
    const buf = sbit('ebdt_fmt1.ttf')
    const view = new DataView(buf)
    view.setUint32(ttfTable(view, 'EBLC') + 4, 0xFFFFFFFF)
    quickly(() => parseSbit(buf))
  })

  it('TrueType that repeats one image for many glyphs', () => {
    // Index format 2 with an image size of 0 puts 65,536 glyphs of 255×255 on the same bytes, in many subtables
    const subtables = 2000
    const tables = 12 + 2 * 16, eblc = tables, list = 8 + 48, subtable = list + subtables * 8
    const buf = new ArrayBuffer(eblc + subtable + 20 + 65025)
    const view = new DataView(buf)
    view.setUint32(0, 0x00010000)
    view.setUint16(4, 2)
    for (const [i, [tag, offset]] of ([['EBLC', eblc], ['EBDT', eblc + subtable + 20]] as const).entries()) {
      [...tag].forEach((c, k) => view.setUint8(12 + i * 16 + k, c.charCodeAt(0)))
      view.setUint32(12 + i * 16 + 8, offset)
    }
    view.setUint32(eblc + 4, 1)
    view.setUint32(eblc + 8, list)
    view.setUint32(eblc + 16, subtables)
    view.setUint8(eblc + 8 + 44, 16)
    view.setUint8(eblc + 8 + 45, 16)
    view.setUint8(eblc + 8 + 46, 1)
    for (let i = 0; i < subtables; i++) {
      view.setUint16(eblc + list + i * 8 + 2, 65535)
      view.setUint32(eblc + list + i * 8 + 4, subtables * 8)
    }
    view.setUint16(eblc + subtable, 2)
    view.setUint16(eblc + subtable + 2, 5)
    view.setUint8(eblc + subtable + 12, 255)
    view.setUint8(eblc + subtable + 13, 255)
    expect(() => parseSbit(buf)).toThrow('more bitmaps than fit in the file')
  })
})
