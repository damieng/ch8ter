import { describe, expect, it } from 'vitest'
import { bpr, getBit, setBit } from '../bitUtils'
import type { FontColor } from '../fontColor'
import type { FontConversionData } from '../fontLoad'
import { saveFontFileAsync } from '../fontSave'
import { buildEditableOutlines } from './editableOutlines'
import { colorLayers } from './colorLayers'

const RED = 0xff0000ff, GREEN = 0x00ff00ff, GLASS = 0x0000ff80

/** One glyph per drawing. Digits are palette entries and '.' is empty. */
function font(glyphs: string[][], colors: number[], textColor: number | null = null): FontConversionData & { color: FontColor } {
  const w = glyphs[0][0].length, h = glyphs[0].length, stride = bpr(w)
  const fontData = new Uint8Array(glyphs.length * h * stride)
  const pixels = Uint8Array.from(glyphs.flat().join(''), c => c === '.' ? 0 : Number(c))
  pixels.forEach((index, i) => { if (index) setBit(fontData, Math.floor(i / w) * stride, i % w) })
  return {
    fontData, color: { pixels, palette: [0, ...colors].map(rgba => ({ rgba })), textColor },
    glyphWidth: w, glyphHeight: h, startChar: 65, glyphCount: glyphs.length, baseline: h - 1,
    meta: null, encodings: null, glyphMeta: null, populated: null, fontName: 'Test',
    spacingMode: 'monospace', detectedCharset: 'iso8859_1', useCalcMissing: false,
  }
}

function layers(rows: string[], colors: number[], textColor: number | null = null) {
  const f = font([rows], colors, textColor)
  return colorLayers(f, f.color, 0).map(({ index, ink, whole }) => [index, ...rows.map((row, y) =>
    Array.from(row, (_, x) => getBit(ink, y * bpr(row.length), x) ? '#' : '.').join('')), whole])
}

describe('color layers', () => {
  it('continues each opaque color beneath the later colors it touches', () => {
    expect(layers(['112', '132'], [RED, GREEN, 0xffffffff])).toEqual([
      [1, '###', '###', true], [2, '..#', '.##', false], [3, '...', '.#.', false],
    ])
  })

  it('leaves separate shapes alone, including those that only meet at a corner', () => {
    expect(layers(['1.2', '1.2'], [RED, GREEN])).toEqual([
      [1, '#..', '#..', false], [2, '..#', '..#', false],
    ])
    expect(layers(['1.', '.2'], [RED, GREEN])[0]).toEqual([1, '#.', '..', false])
  })

  it('cuts translucent colors out exactly', () => {
    expect(layers(['131', '222'], [RED, GREEN, GLASS])).toEqual([
      [1, '#.#', '###', false], [2, '...', '###', false], [3, '.#.', '...', false],
    ])
  })

  it('puts the text color at the bottom and needs no layers for text color alone', () => {
    expect(layers(['12'], [RED, GREEN], 2)).toEqual([[2, '##', true], [1, '#.', false]])
    expect(layers(['11'], [RED], 1)).toEqual([])
    expect(layers(['..'], [RED])).toEqual([])
  })
})

function table(bytes: Uint8Array, tag: string): DataView | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let i = 0; i < view.getUint16(4); i++) {
    const at = 12 + i * 16
    if (String.fromCharCode(...bytes.subarray(at, at + 4)) === tag)
      return new DataView(bytes.buffer, bytes.byteOffset + view.getUint32(at + 8), view.getUint32(at + 12))
  }
  return null
}

describe('color outline export', () => {
  const colored = () => font([['11', '12'], ['33', '33'], ['..', '..'], ['13', '13']], [RED, GREEN, 0x112233ff], 3)

  it.each(['ttf', 'cff', 'cff2'])('stacks glyphs in COLR and CPAL for %s', async format => {
    const bytes = await saveFontFileAsync(format, colored()) as Uint8Array
    const cpal = table(bytes, 'CPAL')!
    expect([0, 2, 4, 6].map(at => cpal.getUint16(at))).toEqual([0, 3, 1, 3])
    // Blue, green, red, alpha
    expect([14, 18, 22].map(at => cpal.getUint32(at))).toEqual([0x0000ffff, 0x00ff00ff, 0x332211ff])

    const colr = table(bytes, 'COLR')!
    const words = (at: number, n: number) => Array.from({ length: n }, (_, i) => colr.getUint16(at + i * 2))
    expect(words(0, 2)).toEqual([0, 2])
    expect(colr.getUint16(12)).toBe(4)
    // Glyph 1 (A) and glyph 4 (D). B follows the text color and C is empty.
    expect(words(colr.getUint32(4), 6)).toEqual([1, 0, 2, 4, 2, 2])
    // A's first layer is A itself. 0xFFFF is the text color.
    expect(words(colr.getUint32(8), 8)).toEqual([1, 0, 5, 1, 4, 0xffff, 6, 0])
    expect(table(bytes, 'maxp')!.getUint16(4)).toBe(7)
    const hmtx = table(bytes, 'hmtx')!
    expect(hmtx.getUint16(5 * 4)).toBe(hmtx.getUint16(4))
  })

  it('writes plain fonts for mono, text color alone and variable outlines', async () => {
    const { color: _, ...mono } = colored()
    const text = font([['11', '1.']], [RED], 1)
    for (const [format, data] of [['ttf', mono], ['ttf', text], ['variablettf', colored()], ['variablecff2', colored()]] as const)
      expect(table(await saveFontFileAsync(format, data) as Uint8Array, 'COLR')).toBeNull()
    expect(await saveFontFileAsync('variablettf', colored())).toEqual(await saveFontFileAsync('variablettf', mono))
  })

  it('does not add layer glyphs to editable sources', () => {
    expect(buildEditableOutlines(colored()).glyphs).toHaveLength(5)
  })
})
