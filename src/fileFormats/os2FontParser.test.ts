// The libraries here are built byte by byte. The reader was also checked on
// fonts that came with OS/2 Warp 4, which can't be kept in the repository.

import { describe, it, expect } from 'vitest'
import { describeOpenedFile } from '../openFile'
import { parseFon } from './fonParser'

interface Glyph { columns: number[][]; numbers: number[] }

/** An OS/2 font. `numbers` are the fields of each character's record after the offset. */
function font({ glyphs, fields, width, height, first = 65, codepage = 850 }: {
  glyphs: Glyph[]; fields: number; width: number; height: number; first?: number; codepage?: number
}): Uint8Array {
  const recordSize = 4 + glyphs[0].numbers.length * 2
  const table = 20 + 168 + 28
  // One more record follows the last character
  let at = table + (glyphs.length + 1) * recordSize
  const size = at + glyphs.reduce((sum, g) => sum + g.columns.length * height, 0)
  const d = new Uint8Array(size)
  const v = new DataView(d.buffer)
  const text = (offset: number, s: string) => d.set(new TextEncoder().encode(s), offset)
  v.setUint32(0, 0xfffffffe, true)
  v.setUint32(4, 20, true)
  text(8, 'OS/2 FONT')
  v.setUint32(20, 1, true)
  v.setUint32(24, 168, true)
  text(28, 'Test Family')
  text(60, 'Test Face')
  v.setUint16(20 + 74, codepage, true)
  v.setUint16(20 + 106, 5, true)
  v.setUint16(20 + 110, 96, true)
  v.setUint16(20 + 112, 72, true)
  v.setUint16(20 + 114, first, true)
  v.setUint16(20 + 116, glyphs.length - 1, true)
  v.setUint16(20 + 122, 120, true)
  const def = 188
  v.setUint32(def, 2, true)
  v.setUint32(def + 4, size - def, true)
  v.setUint16(def + 8, 0x47, true)
  v.setUint16(def + 10, fields, true)
  v.setUint16(def + 12, recordSize, true)
  v.setUint16(def + 14, width, true)
  v.setUint16(def + 16, height, true)
  v.setUint16(def + 26, height - 1, true)
  glyphs.forEach((g, i) => {
    const record = table + i * recordSize
    v.setUint32(record, at, true)
    g.numbers.forEach((n, j) => v.setInt16(record + 4 + j * 2, n, true))
    for (const column of g.columns) {
      d.set(column, at)
      at += height
    }
  })
  return d
}

/** An OS/2 library whose segments are all resources. */
function library(resources: { type: number; id: number; data: Uint8Array }[]): ArrayBuffer {
  const ne = 0x40
  const segments = ne + 0x40
  const names = segments + resources.length * 8
  const align = (n: number) => Math.ceil(n / 16) * 16
  let at = align(names + resources.length * 4)
  const d = new Uint8Array(at + resources.reduce((sum, r) => sum + align(r.data.length), 0))
  const v = new DataView(d.buffer)
  d.set([0x4d, 0x5a])
  v.setUint32(0x3c, ne, true)
  d.set([0x4e, 0x45], ne)
  v.setUint16(ne + 0x1c, resources.length, true)
  v.setUint16(ne + 0x22, segments - ne, true)
  v.setUint16(ne + 0x24, names - ne, true)
  v.setUint16(ne + 0x32, 4, true)
  v.setUint16(ne + 0x34, resources.length, true)
  d[ne + 0x36] = 1
  resources.forEach((r, i) => {
    v.setUint16(segments + i * 8, at / 16, true)
    v.setUint16(segments + i * 8 + 2, r.data.length & 0xffff, true)
    v.setUint16(names + i * 4, r.type, true)
    v.setUint16(names + i * 4 + 2, r.id, true)
    d.set(r.data, at)
    at += align(r.data.length)
  })
  return d.buffer
}

/** A 32-bit library with one font, which starts 20 bytes into two pages of 256. */
function library32(data: Uint8Array, kind = 1): ArrayBuffer {
  const lx = 0x40
  const object = new Uint8Array(512)
  object.set(data, 20)
  // The first page as one piece, and the second as its bytes and then zeros
  const used = data.length + 20 - 256
  const pages = [[1, 0, 0, 1, ...object.subarray(0, 256)], [1, 0, used, 0, ...object.subarray(256, 256 + used), 256 - used, 0, 1, 0, 0]]
  const d = new Uint8Array(0x200 + pages[0].length + pages[1].length)
  const v = new DataView(d.buffer)
  const set = (at: number, value: number) => v.setUint32(lx + at, value, true)
  d.set([0x4d, 0x5a])
  v.setUint32(0x3c, lx, true)
  d.set([0x4c, 0x58], lx)
  set(0x14, 2) // Pages
  set(0x28, 256)
  set(0x40, 0xb0) // Objects
  set(0x44, 1)
  set(0x48, 0xd0) // Page map
  set(0x50, 0xe8) // Resources
  set(0x54, 1)
  set(0x80, 0x200)
  set(0xb0 + 12, 1)
  set(0xb0 + 16, 2)
  let at = 0
  pages.forEach((page, i) => {
    set(0xd0 + i * 8, at)
    v.setUint16(lx + 0xd4 + i * 8, page.length, true)
    v.setUint16(lx + 0xd6 + i * 8, kind, true)
    d.set(page, 0x200 + at)
    at += page.length
  })
  v.setUint16(lx + 0xe8, 7, true)
  v.setUint16(lx + 0xea, 9, true)
  set(0xec, data.length)
  v.setUint16(lx + 0xf0, 1, true)
  v.setUint32(lx + 0xf2, 20, true)
  return d.buffer
}

const fixed = font({
  fields: 0x81, width: 10, height: 2,
  glyphs: [
    { columns: [[0x80, 0x01], [0x40, 0x80]], numbers: [10] },
    { columns: [[0xff, 0x00], [0xc0, 0x00]], numbers: [10] },
  ],
})

describe('OS/2 fonts', () => {
  it('reads byte-columns, metrics and names', () => {
    const { system, fonts } = parseFon(library([{ type: 7, id: 3, data: fixed }]))
    expect(system).toBe('os2')
    expect(fonts).toHaveLength(1)
    const { resourceId, fnt } = fonts[0]
    expect(resourceId).toBe(3)
    expect(fnt).toMatchObject({ startChar: 65, glyphWidth: 10, glyphHeight: 2, baseline: 1, glyphMeta: [null, null] })
    expect(Array.from(fnt.fontData)).toEqual([0x80, 0x40, 0x01, 0x80, 0xff, 0xc0, 0x00, 0x00])
    expect(fnt.meta).toMatchObject({ family: 'Test Family', fontName: 'Test Face', pointSize: 12, xDpi: 96, yDpi: 72, weight: 'Medium' })
  })

  it('puts the space before a glyph inside its cell, and keeps its advance', () => {
    const data = font({
      fields: 0xb8, width: 0, height: 1,
      glyphs: [
        { columns: [[0xe0]], numbers: [1, 3, 2] },
        { columns: [[0xc0]], numbers: [-1, 2, 1] },
      ],
    })
    const { fnt } = parseFon(library([{ type: 7, id: 1, data }])).fonts[0]
    expect(fnt.glyphWidth).toBe(6)
    expect(Array.from(fnt.fontData)).toEqual([0x70, 0xc0])
    expect(fnt.glyphMeta.map(g => g?.dwidth?.[0])).toEqual([6, 2])
  })

  it('leaves other resources out, and joins a font that fills more than one segment', () => {
    const big = font({
      fields: 0x81, width: 8, height: 400,
      glyphs: Array.from({ length: 200 }, (_, i) => ({ columns: [new Array(400).fill(i)], numbers: [8] })),
    })
    expect(big.length).toBeGreaterThan(0x10000)
    const { fonts } = parseFon(library([
      { type: 6, id: 1, data: new Uint8Array(40) },
      { type: 7, id: 1, data: big.subarray(0, 0x10000) },
      { type: 7, id: 1, data: big.subarray(0x10000) },
      { type: 7, id: 2, data: fixed },
    ]))
    expect(fonts.map(f => f.resourceId)).toEqual([1, 2])
    expect(fonts[0].fnt.fontData.at(-1)).toBe(199)
  })

  it('opens as a container in the codepage of the font', () => {
    const open = (codepage: number) => {
      const data = font({ fields: 0x81, width: 8, height: 1, codepage, glyphs: [{ columns: [[1]], numbers: [8] }] })
      const out = describeOpenedFile('test.fon', library([{ type: 7, id: 1, data }]))
      if (out.kind !== 'container') throw new Error(out.kind)
      return out.descriptor
    }
    expect(open(850)).toMatchObject({ format: 'OS/2 FON', fonts: [{ codepage: 850, charsetKey: 'cp850' }] })
    expect(open(65400).fonts[0].charsetKey).toBeUndefined()
  })

  it('rejects a font that is cut short', () => {
    for (const length of [4, 100, 190, 220, fixed.length - 1]) {
      expect(() => parseFon(library([{ type: 7, id: 1, data: fixed.subarray(0, length) }])), String(length)).toThrow(/OS\/2 font/)
    }
  })

  it('reads 32-bit libraries, with repeats taken out of their pages', () => {
    const { fonts } = parseFon(library32(fixed))
    expect(fonts).toHaveLength(1)
    expect(fonts[0].resourceId).toBe(9)
    expect(fonts[0].fnt).toEqual(parseFon(library([{ type: 7, id: 9, data: fixed }])).fonts[0].fnt)
    expect(() => parseFon(library32(fixed, 5))).toThrow(/EXEPACK:2/)
    expect(() => parseFon(library32(fixed).slice(0, 0x200))).toThrow(/damaged/)
  })
})
