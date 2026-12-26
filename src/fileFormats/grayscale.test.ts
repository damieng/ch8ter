import { describe, expect, it } from 'vitest'
import { bpr, getBit, setBit } from '../bitUtils'
import type { FontColor } from '../fontColor'
import { type FontConversionData, loadFontFile } from '../fontLoad'
import { keepsColor, saveFontFile } from '../fontSave'
import { inkLevels, levelsToColor } from './inkLevels'

const open = (name: string, text: string) => {
  const bytes = new TextEncoder().encode(text)
  return loadFontFile(name, bytes.buffer as ArrayBuffer)
}

/** Opacity of every pixel of one glyph, by row, with ink checked against color. */
function shades(font: FontConversionData, glyph = 0) {
  const { glyphWidth: w, glyphHeight: h, color, fontData } = font
  return Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => {
    const index = color!.pixels[(glyph * h + y) * w + x]
    expect(getBit(fontData, (glyph * h + y) * bpr(w), x)).toBe(index > 0)
    expect(!!color!.palette[index].text).toBe(index > 0)
    return color!.palette[index].rgba
  }))
}

const bdf = (depth: number | string, width: number, rows: string[], property = '') => ['STARTFONT 2.3', 'FONT -test', `SIZE 2 75 75 ${depth}`,
  `FONTBOUNDINGBOX ${width} ${rows.length} 0 0`, 'STARTPROPERTIES 2', 'FONT_ASCENT 2', property || 'FONT_DESCENT 0', 'ENDPROPERTIES', 'CHARS 1',
  'STARTCHAR A', 'ENCODING 65', `DWIDTH ${width} 0`, `BBX ${width} ${rows.length} 0 0`, 'BITMAP', ...rows, 'ENDCHAR', 'ENDFONT'].join('\n')

/** A font whose pixels cycle through the given palette entries, leaving some blank. */
function font(palette: number[], textColor: number | 'all' | null, w = 5, h = 3): FontConversionData & { color: FontColor } {
  const pixels = Uint8Array.from({ length: w * h * 2 }, (_, i) => i % (palette.length + 1))
  const fontData = new Uint8Array(h * 2 * bpr(w))
  pixels.forEach((index, i) => { if (index) setBit(fontData, Math.floor(i / w) * bpr(w), i % w) })
  return {
    fontData, color: { pixels, palette: [0, ...palette].map((rgba, i) => ({ rgba, text: i > 0 && (textColor === 'all' || i === textColor) })) },
    glyphWidth: w, glyphHeight: h, startChar: 65, glyphCount: 2, baseline: 2, meta: null, encodings: null, glyphMeta: null,
    populated: null, fontName: 'Gray', spacingMode: 'monospace', detectedCharset: 'iso8859_1', useCalcMissing: false,
  }
}

describe('grayscale BDF', () => {
  it('reads 2, 4 and 8 bits per pixel', () => {
    // The example in FontForge's description of the format, widened by one pixel
    expect(shades(open('a.bdf', bdf(2, 5, ['C840'])))).toEqual([[255, 0, 170, 0, 85]])
    expect(shades(open('a.bdf', bdf(4, 3, ['C8F0'])))).toEqual([[204, 136, 255]])
    expect(shades(open('a.bdf', bdf(8, 3, ['C801FF', '000000'])))).toEqual([[200, 1, 255], [0, 0, 0]])
  })

  it('keeps the high byte of deeper pixels and accepts the depth as a property', () => {
    expect(shades(open('a.bdf', bdf(16, 2, ['C8FF01FF'])))).toEqual([[200, 1]])
    expect(shades(open('a.bdf', bdf('', 2, ['C8'], 'BITS_PER_PIXEL 4')))).toEqual([[204, 136]])
  })

  it('opens as a mono font when there are no shades, and ignores an unknown depth', () => {
    const plain = open('a.bdf', bdf(4, 3, ['F0F0']))
    expect(plain.color).toBeUndefined()
    expect([...plain.fontData]).toEqual([0xa0])
    expect([...open('a.bdf', bdf(3, 8, ['C8'])).fontData]).toEqual([0xc8])
  })

  it('places glyphs smaller than the cell', () => {
    const text = bdf(4, 3, ['0000', '0000']).replace('BBX 3 2 0 0', 'BBX 1 1 1 1').replace(/BITMAP\n0000\n0000/, 'BITMAP\n5F')
    // Padding after the last pixel of a row is not part of the glyph
    expect(shades(open('a.bdf', text))).toEqual([[0, 85, 0], [0, 0, 0]])
  })

  it('writes the extended header only for grayscale', () => {
    const text = saveFontFile('bdf', font([0x55, 0xff], 2)) as string
    expect(text).toContain('STARTFONT 2.3\n')
    expect(text).toMatch(/^SIZE 3 75 75 2$/m)
    expect(text).toMatch(/^BITS_PER_PIXEL 2$/m)
    const { color: _, ...mono } = open('gray.bdf', text)
    const plain = saveFontFile('bdf', mono) as string
    expect(plain).toContain('STARTFONT 2.1\n')
    expect(plain).toMatch(/^SIZE 3 75 75$/m)
    expect(plain).not.toContain('BITS_PER_PIXEL')
  })
})

describe('grayscale YAFF', () => {
  const yaff = (levels: number, ...rows: string[]) => [`levels: ${levels}`, 'u+0041:', ...rows.map(row => '    ' + row)].join('\n')

  it('reads 4, 16 and 256 levels', () => {
    expect(shades(open('a.yaff', yaff(4, '.12@')))).toEqual([[0, 85, 170, 255]])
    expect(shades(open('a.yaff', yaff(16, '.1eE@')))).toEqual([[0, 17, 238, 238, 255]])
    expect(shades(open('a.yaff', yaff(256, '..01FE@@', '@@......')))).toEqual([[0, 1, 254, 255], [255, 0, 0, 0]])
  })

  it('does not take the properties of a glyph for pixels', () => {
    const gray = open('a.yaff', yaff(16, '.8', '@.') + '\n\n    right-bearing: 1\n    left-bearing: -1\n')
    expect(shades(gray)).toEqual([[0, 136], [255, 0]])
    const mono = open('a.yaff', yaff(2, '.@', '@.') + '\n\n    right-bearing: 1\n')
    expect([mono.glyphWidth, mono.glyphHeight, mono.color]).toEqual([2, 2, undefined])
  })

  it('refuses a number of levels the format does not have', () => {
    expect(() => open('a.yaff', yaff(8, '.@'))).toThrow('Unsupported number of YAFF levels: 8')
  })

  it('writes the levels', () => {
    expect(saveFontFile('yaff', font([0x55, 0xaa, 0xff], 3, 4, 1))).toContain('levels: 4\n\n0x41:\n    .12@\n')
    expect(saveFontFile('yaff', font([0x44, 0xff], 2, 3, 1))).toContain('levels: 16\n\n0x41:\n    .4@\n')
    expect(saveFontFile('yaff', font([0x01, 0xff], 2, 3, 1))).toContain('levels: 256\n\n0x41:\n    ..01@@\n')
  })
})

describe('shades of ink', () => {
  it.each(['bdf', 'yaff'])('come back exactly from %s at every depth', format => {
    for (const palette of [[0x55, 0xaa, 0xff], [0x11, 0x99, 0xff], [0x01, 0x80, 0xfe, 0xff]]) {
      const before = font(palette, 'all')
      const after = open('a.' + format, saveFontFile(format, before) as string)
      expect(after.fontData).toEqual(before.fontData)
      for (const glyph of [0, 1]) expect(shades(after, glyph)).toEqual(shades(before, glyph))
      expect(keepsColor(format, before.color)).toBe(true)
    }
  })

  it('are only written for a single ink, and only count as kept when it is black', () => {
    const levels = (...args: Parameters<typeof font>) => inkLevels(font(...args).color)
    expect(levels([0xff0000ff, 0x000000ff], null)).toBeNull()
    expect(levels([0xff000080, 0x00ff00ff], null)).toBeNull()
    expect(levels([0xff000080, 0x000000ff], 2)).toBeNull()
    expect(levels([0x808080ff, 0x000000ff], 2)).toBeNull()
    expect(levels([0xffffff80, 0xffffffff], null)).toMatchObject({ bits: 8, exact: false })
    expect(levels([0x00000080, 0x123456ff], 2)).toMatchObject({ bits: 8, exact: true })
    expect(inkLevels(null)).toBeNull()
    const red = font([0xff0000ff, 0x00ff00ff], null)
    const { color: _, ...mono } = red
    for (const format of ['bdf', 'yaff']) {
      expect(saveFontFile(format, red)).toBe(saveFontFile(format, mono))
      expect(keepsColor(format, red.color)).toBe(false)
    }
    expect(keepsColor('ttf', red.color)).toBe(true)
  })

  it('fill the whole palette without overflowing it', () => {
    const color = levelsToColor(Uint8Array.from({ length: 256 }, (_, i) => i), 255)!
    expect(color.palette).toHaveLength(256)
    expect([...color.pixels]).toEqual(Array.from({ length: 256 }, (_, i) => i))
    expect(levelsToColor(Uint8Array.of(0, 7), 255)!.palette.map(c => c.rgba)).toEqual([0, 7, 255])
    expect(levelsToColor(Uint8Array.of(0, 7), 15)!.palette).toHaveLength(16)
  })
})
