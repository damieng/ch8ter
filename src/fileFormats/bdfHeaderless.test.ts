import { describe, it, expect } from 'vitest'
import { parseBdf } from './bdfParser'
import { loadFontFile } from '../fontLoad'

const glyph = (code: number, bbx: string, rows: string[]) =>
  [`STARTCHAR u${code}`, `ENCODING ${code}`, 'DWIDTH 16 0', `BBX ${bbx}`, 'BITMAP', ...rows, 'ENDCHAR']

describe('BDF without a FONTBOUNDINGBOX', () => {
  it('sizes the cell to hold every glyph of a fragment', () => {
    const font = parseBdf([
      ...glyph(53149, '16 3 0 0', ['8001', '4002', 'FFFF']),
      ...glyph(53150, '2 2 -1 -2', ['C0', '80']),
      'ENDFONT',
    ].join('\r\n'))
    expect([font.glyphWidth, font.glyphHeight, font.startChar]).toEqual([17, 5, 53149])
    const row = (g: number, y: number) => [...font.fontData.subarray((g * 5 + y) * 3, (g * 5 + y + 1) * 3)]
    // One column and two rows are kept for the second glyph's negative offsets
    expect(row(0, 0)).toEqual([0x40, 0x00, 0x80])
    expect(row(0, 2)).toEqual([0x7F, 0xFF, 0x80])
    expect(row(0, 3)).toEqual([0, 0, 0])
    expect(row(1, 2)).toEqual([0, 0, 0])
    expect(row(1, 3)).toEqual([0xC0, 0, 0])
    expect(row(1, 4)).toEqual([0x80, 0, 0])
  })

  it('opens a fragment cut from a 16×16 font', () => {
    const rows = Array.from({ length: 16 }, () => 'FF01')
    const buf = new TextEncoder().encode(glyph(53149, '16 16 0 0', rows).join('\n')).buffer as ArrayBuffer
    const font = loadFontFile('CHAR.BDF', buf)
    expect([font.glyphWidth, font.glyphHeight, font.glyphCount]).toEqual([16, 16, 1])
    expect(font.fontData).toEqual(Uint8Array.from({ length: 32 }, (_, i) => (i % 2 ? 0x01 : 0xFF)))
  })

  it('keeps the 8×16 cell when nothing gives a size', () => {
    const font = parseBdf(['STARTCHAR A', 'ENCODING 65', 'BITMAP', 'ENDCHAR', 'ENDFONT'].join('\n'))
    expect([font.glyphWidth, font.glyphHeight]).toEqual([8, 16])
  })

  it('still uses the declared box when there is one', () => {
    const font = parseBdf(['STARTFONT 2.1', 'FONTBOUNDINGBOX 8 8 0 0', ...glyph(65, '2 2 0 0', ['C0', 'C0']), 'ENDFONT'].join('\n'))
    expect([font.glyphWidth, font.glyphHeight]).toEqual([8, 8])
  })
})
