import { describe, it, expect } from 'vitest'
import { parseEncodings } from './pcfParser'

/** A PCF encodings table (little-endian) covering byte2 = min..max with the given glyph indices. */
function encodingsTable(min: number, max: number, indices: number[]): { view: DataView; size: number } {
  const buf = new ArrayBuffer(4 + 10 + indices.length * 2)
  const view = new DataView(buf)
  view.setInt32(0, 0, true)       // format: default (little-endian)
  view.setUint16(4, min, true)    // min_char_or_byte2
  view.setUint16(6, max, true)    // max_char_or_byte2
  view.setUint16(8, 0, true)      // min_byte1
  view.setUint16(10, 0, true)     // max_byte1
  view.setUint16(12, 0, true)     // default_char
  indices.forEach((g, i) => view.setUint16(14 + i * 2, g, true))
  return { view, size: buf.byteLength }
}

describe('parseEncodings', () => {
  it('reads glyph indices as unsigned, so large fonts are not truncated', () => {
    const { view, size } = encodingsTable(0x41, 0x44, [40000, 0xFFFF, 32768, 5])
    const map = parseEncodings(view, { type: 0, format: 0, size, offset: 0 })
    expect(map.get(0x41)).toBe(40000)
    expect(map.get(0x43)).toBe(32768)
    expect(map.get(0x44)).toBe(5)
    expect(map.has(0x42)).toBe(false) // 0xFFFF = no glyph
  })
})

import { parsePcf } from './pcfParser'
import { writePcf } from './pcfWriter'
import { loadFontFile } from '../fontLoad'
import { bpr, getBit } from '../bitUtils'

/** Minimal PCF: compressed metrics + bitmaps (MSBit-first, 1-byte rows), no encodings or accelerators. */
function buildPcf(glyphs: { lb: number; rb: number; cw: number; asc: number; desc: number; rows: number[] }[]): ArrayBuffer {
  const metricsSize = 4 + 2 + glyphs.length * 5
  const bitmapRows = glyphs.map(g => g.rows)
  const offsets: number[] = []
  let dataLen = 0
  for (const rows of bitmapRows) { offsets.push(dataLen); dataLen += rows.length }
  const bitmapsSize = 4 + 4 + glyphs.length * 4 + 16 + dataLen

  const tocSize = 8 + 2 * 16
  const metricsOff = tocSize
  const bitmapsOff = metricsOff + ((metricsSize + 3) & ~3)
  const total = bitmapsOff + bitmapsSize
  const buf = new ArrayBuffer(total)
  const v = new DataView(buf)
  const u8 = new Uint8Array(buf)

  v.setUint32(0, 0x70636601, true)
  v.setInt32(4, 2, true)
  const entry = (i: number, type: number, format: number, size: number, offset: number) => {
    const o = 8 + i * 16
    v.setInt32(o, type, true); v.setInt32(o + 4, format, true); v.setInt32(o + 8, size, true); v.setInt32(o + 12, offset, true)
  }
  entry(0, 1 << 2, 0x100, metricsSize, metricsOff)
  entry(1, 1 << 3, 0x8, bitmapsSize, bitmapsOff)

  v.setInt32(metricsOff, 0x100, true)       // compressed metrics, little-endian
  v.setInt16(metricsOff + 4, glyphs.length, true)
  glyphs.forEach((g, i) => {
    const o = metricsOff + 6 + i * 5
    u8[o] = g.lb + 0x80; u8[o + 1] = g.rb + 0x80; u8[o + 2] = g.cw + 0x80; u8[o + 3] = g.asc + 0x80; u8[o + 4] = g.desc + 0x80
  })

  v.setInt32(bitmapsOff, 0x8, true)         // MSBit-first, 1-byte padding and scan unit
  v.setInt32(bitmapsOff + 4, glyphs.length, true)
  offsets.forEach((off, i) => v.setInt32(bitmapsOff + 8 + i * 4, off, true))
  let d = bitmapsOff + 8 + glyphs.length * 4 + 16
  for (const rows of bitmapRows) for (const r of rows) u8[d++] = r
  return buf
}

describe('parsePcf negative left bearing', () => {
  it('widens the cell and offsets glyphs so no ink is clipped', () => {
    // A hangs 2px left of the origin (4px wide); B is 6px wide starting at the origin
    const r = parsePcf(buildPcf([
      { lb: -2, rb: 2, cw: 3, asc: 1, desc: 0, rows: [0xF0] },
      { lb: 0, rb: 6, cw: 6, asc: 1, desc: 0, rows: [0xFC] },
    ]))
    expect(r.glyphWidth).toBe(8) // 6 (rightmost ink) minus -2 (leftmost)
    const rowBytes = bpr(r.glyphWidth)
    const bit = (g: number, x: number) => getBit(r.fontData, g * r.glyphHeight * rowBytes, x)
    for (let x = 0; x < 4; x++) expect(bit(0, x), `A col ${x}`).toBe(true)
    expect(bit(0, 4)).toBe(false)
    for (let x = 2; x < 8; x++) expect(bit(1, x), `B col ${x}`).toBe(true)
  })
})

describe('writePcf accelerators', () => {
  const PCF_ACCELERATORS = 1 << 1
  const PCF_BDF_ACCELERATORS = 1 << 8

  /** Two 8-pixel cells, "A" and "B", with the given advance widths. */
  function fontWithAdvances(...advances: number[]) {
    const font = loadFontFile('sample.ch8', new Uint8Array(16).fill(0x80).buffer, { startChar: 65 })
    return { ...font, glyphMeta: advances.map(width => ({ dwidth: [width, 0] as [number, number] })) }
  }

  function accelerators(bytes: Uint8Array, type: number) {
    const view = new DataView(bytes.buffer, bytes.byteOffset)
    for (let i = 0; i < view.getInt32(4, true); i++) {
      const entry = 8 + i * 16
      if (view.getInt32(entry, true) !== type) continue
      const at = view.getInt32(entry + 12, true)
      const [noOverlap, constantMetrics, terminalFont, constantWidth, inkInside] = bytes.subarray(at + 4)
      return {
        noOverlap, constantMetrics, terminalFont, constantWidth, inkInside,
        maxOverlap: view.getInt32(at + 20), minWidth: view.getInt16(at + 28), maxWidth: view.getInt16(at + 40),
      }
    }
  }

  it.each([
    ['a character cell font', [8, 8], 'C', '80',
      { noOverlap: 1, constantMetrics: 1, terminalFont: 1, constantWidth: 1, inkInside: 1, maxOverlap: 0, minWidth: 8, maxWidth: 8 }],
    ['one width that is not the cell width', [6, 6], 'M', '60',
      { noOverlap: 0, constantMetrics: 1, terminalFont: 0, constantWidth: 1, inkInside: 0, maxOverlap: 2, minWidth: 6, maxWidth: 6 }],
    ['a proportional font', [2, 9], 'P', '55',
      { noOverlap: 0, constantMetrics: 0, terminalFont: 0, constantWidth: 0, inkInside: 0, maxOverlap: 6, minWidth: 2, maxWidth: 9 }],
  ])('describes %s', (_, advances, spacing, averageWidth, expected) => {
    const bytes = writePcf(fontWithAdvances(...advances))
    expect(accelerators(bytes, PCF_ACCELERATORS)).toEqual(expected)
    expect(accelerators(bytes, PCF_BDF_ACCELERATORS)).toEqual(expected)

    const read = parsePcf(bytes.slice().buffer)
    expect(read.meta.properties).toMatchObject({ SPACING: spacing, AVERAGE_WIDTH: averageWidth })
    expect(read.glyphMeta?.map(g => g?.dwidth?.[0])).toEqual(advances)
  })
})

describe('parsePcf table sizes', () => {
  const PCF_BITMAPS = 1 << 3
  const PCF_BDF_ACCELERATORS = 1 << 8
  const font = loadFontFile('sample.ch8', Uint8Array.from({ length: 96 * 8 }, (_, i) => i * 37).buffer)

  /** A written PCF, and the position of the size field for one of its tables. */
  function pcfWithTable(type: number) {
    const bytes = writePcf(font).slice()
    const view = new DataView(bytes.buffer)
    const count = view.getInt32(4, true)
    for (let i = 0; i < count; i++) {
      const entry = 8 + i * 16
      if (view.getInt32(entry, true) === type) return { bytes, view, size: entry + 8, offset: view.getInt32(entry + 12, true) }
    }
    throw new Error('No such table')
  }

  // bdftopcf writes 72 bytes with ink bounds and 48 without
  it.each([72, 48])('accepts the 100-byte size that bdftopcf gives a %i-byte accelerator table', length => {
    const { bytes, view, size, offset } = pcfWithTable(PCF_BDF_ACCELERATORS)
    expect(bytes.length - offset).toBe(72) // the last table, as in X11's own files
    view.setInt32(size, 100, true)
    expect(parsePcf(bytes.slice(0, offset + length).buffer).fontData).toEqual(parsePcf(writePcf(font).slice().buffer).fontData)
  })

  it('still rejects a file cut off inside the accelerator table', () => {
    const { bytes, view, size, offset } = pcfWithTable(PCF_BDF_ACCELERATORS)
    view.setInt32(size, 100, true)
    expect(() => parsePcf(bytes.slice(0, offset + 47).buffer)).toThrow('PCF table extends past the end of the file')
  })

  it('still rejects any other table that runs past the end of the file', () => {
    const { bytes, view, size, offset } = pcfWithTable(PCF_BITMAPS)
    view.setInt32(size, bytes.length - offset + 1, true)
    expect(() => parsePcf(bytes.buffer)).toThrow('PCF table extends past the end of the file')
  })
})

describe('writePcf strings outside ASCII', () => {
  it.each(['Café', 'Größe Ä', '日本'])('keeps the name %s and every property after it', family => {
    const file = writePcf({
      fontData: new Uint8Array(8).fill(0x18), glyphWidth: 8, glyphHeight: 8, startChar: 65, glyphCount: 1, baseline: 7,
      meta: { family, foundry: 'Fünf', weight: 'Bold', slant: 'I', copyright: '© Me', properties: { NOTE: 'naïve' } },
      glyphMeta: null, fontName: family,
    })
    const { meta } = parsePcf(file.buffer as ArrayBuffer)
    expect(meta).toMatchObject({ family, foundry: 'Fünf', weight: 'Bold', slant: 'I' })
    expect(meta.properties).toMatchObject({ CHARSET_REGISTRY: 'ISO10646', COPYRIGHT: '© Me', NOTE: 'naïve' })
  })
})

describe('parsePcf bitmap layouts', () => {
  // The same 20-pixel row in each byte order, bit order and padding that X11 allows
  const row = [0b10110000, 0b00000111, 0b10010000]
  const reverse = (byte: number) => parseInt(byte.toString(2).padStart(8, '0').split('').reverse().join(''), 2)

  it.each([0, 1, 2].flatMap(pad => [0, 1, 2].filter(unit => unit <= pad).flatMap(unit =>
    [0, 4].flatMap(msbyte => [0, 8].map(msbit => ({ pad, unit, msbyte, msbit }))))))('reads %j', ({ pad, unit, msbyte, msbit }) => {
    const bytes = [...row]
    while (bytes.length % (1 << pad)) bytes.push(0)
    const units = Array.from({ length: bytes.length >> unit }, (_, i) => bytes.slice(i << unit, (i + 1) << unit))
    const stored = units.flatMap(u => msbyte ? u : [...u].reverse()).map(b => msbit ? b : reverse(b))
    const buf = buildPcf([{ lb: 0, rb: 20, cw: 20, asc: 1, desc: 0, rows: stored }])
    // The table's byte order also covers its numbers
    const view = new DataView(buf)
    const at = view.getInt32(8 + 16 + 12, true)
    view.setInt32(at, pad | unit << 4 | msbyte | msbit, true)
    if (msbyte) view.setInt32(at + 4, 1)
    expect([...parsePcf(buf).fontData]).toEqual(row)
  })
})
