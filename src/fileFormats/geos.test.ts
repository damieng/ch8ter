import { describe, it, expect } from 'vitest'
import { writeGeosCollection, writeGeosCvt } from './geosWriter'
import { describeOpenedFile } from '../openFile'
import { loadFontFile } from '../fontLoad'
import { parseGeosCvt, isGeosCvt } from './geosParser'
import { bpr, getBit } from '../bitUtils'
import type { FontWriteData } from '../fontSave'

function makeFont(): FontWriteData {
  // 4 glyphs, 8x8, codes $20-$23, with distinct advances and patterns
  const glyphCount = 4
  const fontData = new Uint8Array(glyphCount * 8)
  fontData[0] = 0x80                 // ' ': pixel (0,0) only
  fontData[8] = 0xC0                 // '!': pixels (0,0),(1,0)
  fontData[16] = 0xAA                // '"': pixels (0,0),(2,0),(4,0),(6,0)
  fontData[24] = 0xFF                // '#': full row 0
  return {
    fontData,
    glyphWidth: 8,
    glyphHeight: 8,
    startChar: 0x20,
    glyphCount,
    baseline: 7,
    meta: null,
    glyphMeta: [
      { dwidth: [3, 0] },
      { dwidth: [4, 0] },
      { dwidth: [8, 0] },
      { dwidth: [8, 0] },
    ],
    fontName: 'TestFont',
  }
}

describe('writeGeosCvt / parseGeosCvt', () => {
  it('produces a file with the CVT signature', () => {
    const buf = writeGeosCvt(makeFont())
    expect(isGeosCvt(buf)).toBe(true)
    const sig = new TextDecoder().decode(buf.subarray(30, 58))
    expect(sig).toContain('PRG formatted GEOS file V1.0')
  })

  it('round-trips glyphs, advances, baseline and point size', () => {
    const font = makeFont()
    const buf = writeGeosCvt(font)
    const sets = parseGeosCvt(buf)

    expect(sets.length).toBe(1)
    const set = sets[0]
    expect(set.size).toBe(8)                  // point size = height
    expect(set.glyphHeight).toBe(8)
    expect(set.baseline).toBe(7)
    expect(set.populated).toEqual(new Set([0, 1, 2, 3]))
    expect(set.glyphMeta.filter(Boolean).map(m => m!.dwidth[0])).toEqual([3, 4, 8, 8])

    // Pixel-exact round-trip: every set cell pixel matches the source
    const bprSrc = bpr(8)
    const bprDst = bpr(set.glyphWidth)
    for (let g = 0; g < 4; g++) {
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          const src = getBit(font.fontData, g * 8 + y * bprSrc, x)
          const dst = getBit(set.fontData, g * set.glyphHeight * bprDst + y * bprDst, x)
          expect(dst).toBe(src)
        }
      }
    }
  })

  it('leaves out glyphs outside the $20-$7F GEOS range', () => {
    const font = makeFont()
    font.startChar = 0x1E  // codes $1E-$21
    const [set] = parseGeosCvt(writeGeosCvt(font))
    expect([...set.populated].map(i => i + 0x20)).toEqual([0x20, 0x21])
  })

  it('refuses a font with no glyphs in that range, which would be blank', () => {
    const font = makeFont()
    font.startChar = 0x10
    expect(() => writeGeosCvt(font)).toThrow('No GEOS characters in range 32-127')
  })

  it('rejects non-CVT input', () => {
    expect(() => parseGeosCvt(new Uint8Array(1024))).toThrow('Not a GEOS CVT')
  })
})

// The layout below was checked against fonts from real GEOS disks (LABEL-FONT,
// TECH FONT, CS-FONT, MEGA AMERICA and others). It is built here by hand, not
// with the writer, so that a mistake shared by both sides cannot pass.

/** One record: 96 characters of the given widths, every pixel set. */
function solidRecord(height: number, widths: (code: number) => number): Uint8Array {
  const edges = [0]
  for (let code = 0x20; code < 0x80; code++) edges.push(edges[edges.length - 1] + widths(code))
  const rowLength = Math.ceil(edges[96] / 8)
  const record = new Uint8Array(0xCA + height * rowLength).fill(0xFF, 0xCA)
  const view = new DataView(record.buffer)
  record[0] = height - 1
  view.setUint16(1, rowLength, true)
  record[3] = height
  view.setUint16(4, 8, true)
  view.setUint16(6, 0xCA, true)
  edges.forEach((x, i) => view.setUint16(8 + i * 2, x, true))
  return record
}

/** A CVT as GEOS tools write it: every record padded to whole 254-byte blocks except the last. */
function realCvt(records: Record<number, Uint8Array>, { signature = 'PRG formatted GEOS file V1.0', type = 8 } = {}) {
  const head = new Uint8Array(3 * 254)
  head[0] = 0x83
  head[21] = 1
  head[22] = type
  head.set(new TextEncoder().encode(signature), 30)
  head.set([3, 21, 0xBF], 254)
  const numbers = Object.keys(records).map(Number)
  const last = Math.max(...numbers)
  const parts = [head]
  for (let n = 0; n <= last; n++) {
    const data = records[n]
    if (!data) { head[508 + n * 2 + 1] = 0xFF; continue }
    const sectors = Math.ceil(data.length / 254)
    head[508 + n * 2] = sectors
    head[508 + n * 2 + 1] = data.length - (sectors - 1) * 254 + 1
    const padded = new Uint8Array(n === last ? data.length : sectors * 254)
    padded.set(data)
    parts.push(padded)
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let offset = 0
  for (const part of parts) { out.set(part, offset); offset += part.length }
  return out
}

const allSet = (set: { fontData: Uint8Array; glyphWidth: number; glyphHeight: number }, glyph: number, width: number) => {
  const stride = bpr(set.glyphWidth)
  for (let y = 0; y < set.glyphHeight; y++) {
    for (let x = 0; x < set.glyphWidth; x++) {
      expect(getBit(set.fontData, (glyph * set.glyphHeight + y) * stride, x), `glyph ${glyph} at ${x},${y}`).toBe(x < width)
    }
  }
}

describe('real GEOS CVT layout', () => {
  const two = { 10: solidRecord(10, () => 7), 14: solidRecord(14, () => 9) }

  it('reads every point size of a font whose records are padded to whole blocks', () => {
    const sets = parseGeosCvt(realCvt(two))
    expect(sets.map(s => [s.size, s.glyphWidth, s.glyphHeight])).toEqual([[10, 7, 10], [14, 9, 14]])
    for (const set of sets) {
      expect(set.populated.size).toBe(96)
      allSet(set, 0, set.glyphWidth)
      allSet(set, 95, set.glyphWidth) // the last byte of the record
    }
  })

  it('does not read record data as an extra index entry', () => {
    // All 127 entries are in use up to 126, so nothing marks the end of the table
    const cvt = realCvt({ 10: solidRecord(10, () => 7), 126: solidRecord(12, () => 8) })
    expect(parseGeosCvt(cvt).map(s => s.size)).toEqual([10, 126])
  })

  it('accepts SEQ files, and files without an extension', () => {
    const seq = realCvt(two, { signature: 'SEQ formatted GEOS file V1.0' })
    const opened = describeOpenedFile('TECH FONT', toBuffer(seq))
    if (opened.kind !== 'container') throw new Error(JSON.stringify(opened))
    expect(opened.descriptor.fonts.map(f => f.label)).toEqual(['10 pt', '14 pt'])
    expect(loadFontFile('TECH FONT', toBuffer(seq)).glyphHeight).toBe(10)
  })

  it('says so when a GEOS file is not a font', () => {
    expect(() => parseGeosCvt(realCvt(two, { type: 7 }))).toThrow('This GEOS file is not a font (GEOS file type 7)')
  })

  it('joins a mega font from records of different widths', () => {
    // Record 48 + n holds 16 characters; the others are 1 pixel wide in it
    const records: Record<number, Uint8Array> = {}
    for (let n = 0; n < 6; n++) records[48 + n] = solidRecord(48, code => (code - 0x20) >> 4 === n ? 10 + n * 6 : 1)
    records[54] = solidRecord(48, () => 20).slice(0, 0xCA)
    const sets = parseGeosCvt(realCvt(records))
    expect(sets).toHaveLength(1)
    expect(sets[0]).toMatchObject({ size: 0, glyphWidth: 40, glyphHeight: 48 })
    expect(sets[0].populated.size).toBe(96)
    for (let n = 0; n < 6; n++) {
      expect(sets[0].glyphMeta[n * 16]).toEqual({ dwidth: [10 + n * 6, 0] })
      allSet(sets[0], n * 16 + 15, 10 + n * 6)
    }
  })

  it('writes that layout', () => {
    const font = makeFont()
    const tall = { ...font, glyphHeight: 16, fontData: new Uint8Array(4 * 16).fill(0xFF), baseline: 13 }
    tall.glyphMeta = Array.from({ length: 4 }, () => ({ dwidth: [8, 0] }))
    const cvt = writeGeosCollection([{ ...font, pointSize: 8 }, { ...tall, pointSize: 16 }], 'Two Sizes')
    const view = new DataView(cvt.buffer)
    const small = 0xCA + 8 * 3, large = 0xCA + 16 * 4
    expect(cvt[22]).toBe(8)
    expect(view.getUint16(28, true)).toBe(5) // INFO, index and three data sectors
    expect([...cvt.slice(254, 257)]).toEqual([3, 21, 0xBF])
    expect([...cvt.slice(254 + 0x42, 254 + 0x45)]).toEqual([0x83, 8, 1])
    expect([view.getUint16(254 + 0x5F, true), view.getUint16(254 + 0x61, true)]).toEqual([small, large])
    const id = view.getUint16(254 + 0x7E, true)
    expect([view.getUint16(254 + 0x80, true), view.getUint16(254 + 0x82, true)]).toEqual([id * 64 + 8, id * 64 + 16])
    expect([...cvt.slice(508 + 16, 508 + 18)]).toEqual([1, small + 1])
    expect([...cvt.slice(508 + 32, 508 + 34)]).toEqual([2, large - 254 + 1])
    expect(cvt[762 + 254]).toBe(12) // the second record starts on a block boundary
    expect(cvt.length).toBe(762 + 254 + large)
    expect(parseGeosCvt(cvt).map(s => s.size)).toEqual([8, 16])
  })

  it('still reads files saved by ch8ter 0.12.0, which were not padded', () => {
    const padded = realCvt(two, { type: 6 })
    const a = two[10], b = two[14]
    const old = new Uint8Array(762 + a.length + b.length)
    old.set(padded.subarray(0, 762))
    old.set([0x40, 0], 254)
    old[508 + 21]--
    old[508 + 29]--
    old.set(a, 762)
    old.set(b, 762 + a.length)
    const sets = parseGeosCvt(old)
    expect(sets.map(s => s.size)).toEqual([10, 14])
    for (const set of sets) allSet(set, 95, set.glyphWidth)
  })
})

function toBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.slice().buffer as ArrayBuffer
}

describe('a GEOS glyph with ink but no advance', () => {
  it('is refused, as its ink has nowhere to go', () => {
    const font = makeFont()
    font.glyphMeta![1] = { dwidth: [0, 0] }
    expect(() => writeGeosCvt(font)).toThrow('GEOS character 33 has pixels beyond its advance width (0)')
    font.fontData.fill(0, 8, 16)
    expect(() => writeGeosCvt(font)).not.toThrow()
  })
})
