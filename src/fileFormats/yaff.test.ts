import { describe, it, expect } from 'vitest'
import { parseYaff } from './yaffParser'
import { bpr, getBit } from '../bitUtils'
import { loadFontFile } from '../fontLoad'
import { saveFontFile } from '../fontSave'

function px(r: ReturnType<typeof parseYaff>, cp: number, x: number, y: number): boolean {
  const rowBytes = bpr(r.glyphWidth)
  return getBit(r.fontData, (cp - r.startChar) * r.glyphHeight * rowBytes + y * rowBytes, x)
}

describe('parseYaff stacked labels', () => {
  it('gives every label stacked over one bitmap that bitmap', () => {
    const r = parseYaff([
      'name: Stacked',
      '',
      '0x41:',
      'u+0042:',
      'named_glyph:',
      '    @.',
      '    .@',
      '',
      '0x43:',
      '    ..',
      '    @@',
    ].join('\n'))
    // 0x41 and 0x42 share the bitmap even though only the last label touched the rows
    expect(px(r, 0x41, 0, 0)).toBe(true)
    expect(px(r, 0x42, 0, 0)).toBe(true)
    expect(px(r, 0x42, 1, 1)).toBe(true)
    expect(px(r, 0x43, 0, 1)).toBe(true)
    expect(r.populated.has(0x41 - r.startChar)).toBe(true)
    expect(r.populated.has(0x42 - r.startChar)).toBe(true)
  })
})

describe('parseYaff cell size', () => {
  it('sizes the cell to the widest glyph, not the first one', () => {
    const r = parseYaff([
      '0x20:',
      '    ...',
      '    ...',
      '0x41:',
      '    @@@@@',
      '    @...@',
    ].join('\n'))
    expect(r.glyphWidth).toBe(5)
    expect(px(r, 0x41, 4, 0)).toBe(true) // the right-hand column is not clipped
    expect(px(r, 0x41, 4, 1)).toBe(true)
  })

  it('honours a declared cell-size larger than any glyph', () => {
    const r = parseYaff(['cell-size: 8x4', '0x41:', '    @@', '    @.'].join('\n'))
    expect(r.glyphWidth).toBe(8)
    expect(r.glyphHeight).toBe(4)
  })
})

/** A glyph's rows as text, and its advance width. */
function drawn(r: ReturnType<typeof parseYaff>, char: string) {
  const code = char.codePointAt(0)!
  const rows = Array.from({ length: r.glyphHeight }, (_, y) =>
    Array.from({ length: r.glyphWidth }, (_, x) => px(r, code, x, y) ? '@' : '.').join(''))
  return { rows, advance: r.glyphMeta?.[code - r.startChar]?.dwidth?.[0] ?? r.glyphWidth }
}

describe('parseYaff metrics', () => {
  it('places glyphs of different heights on the baseline', () => {
    const r = parseYaff([
      'spacing: proportional', '',
      'u+0041:', '    @@@', '    @.@', '    @@@', '',
      'u+0067:', '    @@', '    @@', '    @.', '', '    shift-up: -1', '    right-bearing: 1', '',
      'u+002e:', '    @', '',
    ].join('\n'))
    expect([r.glyphWidth, r.glyphHeight, r.baseline]).toEqual([3, 4, 3])
    expect(drawn(r, 'A')).toEqual({ rows: ['@@@', '@.@', '@@@', '...'], advance: 3 })
    expect(drawn(r, 'g')).toEqual({ rows: ['...', '@@.', '@@.', '@..'], advance: 3 })
    expect(drawn(r, '.')).toEqual({ rows: ['...', '...', '@..', '...'], advance: 1 })
  })

  it('adds the bearings of the font to those of the glyph', () => {
    const r = parseYaff([
      'left-bearing: 1', 'right-bearing: 1', 'shift-up: -1', '',
      'u+0041:', '    @@', '    @@', '    left-bearing: -2', '    shift-up: 2', '',
      'u+0042:', '    @', '',
    ].join('\n'))
    // A starts a pixel left of the origin, so everything moves right by one
    expect(r.baseline).toBe(3)
    expect(drawn(r, 'A')).toEqual({ rows: ['@@.', '@@.', '...', '...'], advance: 2 })
    expect(drawn(r, 'B')).toEqual({ rows: ['...', '...', '...', '..@'], advance: 3 })
  })

  it('reads the names used before YAFF 1.0', () => {
    const r = parseYaff(['offset: 1 -1', 'tracking: 2', '0x41:', '    @', '    @'].join('\n'))
    expect(r.baseline).toBe(1)
    expect(drawn(r, 'A')).toEqual({ rows: ['.@', '.@'], advance: 4 })
  })

  it('reads a glyph without pixels', () => {
    const r = parseYaff(['u+0020:', '    -', '    right-bearing: 4', 'u+0041:', '    @@'].join('\n'))
    expect(drawn(r, ' ')).toEqual({ rows: ['..'], advance: 4 })
  })

  it('leaves a character-cell font without a baseline as it was', () => {
    const r = parseYaff(['0x41:', '    @@', '    @.', '0x42:', '    .@', '    @@'].join('\n'))
    expect(r.glyphMeta).toBeNull()
    expect('baseline' in r).toBe(false)
  })

  it('refuses a cell of absurd size', () => {
    expect(() => parseYaff(['u+0041:', '    @', '    shift-up: 1000000000'].join('\n'))).toThrow('YAFF font is too large')
  })
})

describe('parseYaff labels', () => {
  it('reads quoted characters, decimal and octal codepoints', () => {
    const r = parseYaff(["'A':", '    @', '', "':':", '    @', '', '66:', '    @', '', '0o103:', '    @', '', "'ab':", '    @', '', '"D":', '    @'].join('\n'))
    expect([...r.populated].map(i => String.fromCharCode(i + r.startChar)).sort().join('')).toBe(':ABC')
  })

  it('prefers a Unicode label to the codepage position of another glyph', () => {
    const r = parseYaff(['u+0041:', '0x01:', '    @.', '', '0x41:', 'u+0042:', '    .@'].join('\n'))
    expect(drawn(r, 'A').rows).toEqual(['@.'])
    expect(drawn(r, 'B').rows).toEqual(['.@'])
  })
})

describe('writeYaff metrics', () => {
  const source = (advances: number[], baseline: number, startChar = 0x41) => ({
    fontData: Uint8Array.from(advances.flatMap((_, i) => [0xE0, 0x80 >> i, 0xE0, 0])),
    glyphWidth: 5, glyphHeight: 4, startChar, glyphCount: advances.length, baseline,
    meta: null, encodings: null, populated: null, fontName: 'T', spacingMode: 'proportional' as const,
    glyphMeta: advances.map(n => ({ dwidth: [n, 0] as [number, number] })),
    detectedCharset: 'iso8859_1', useCalcMissing: false,
  })
  const reopen = (font: ReturnType<typeof source>) => {
    const text = saveFontFile('yaff', font) as string
    return { text, back: loadFontFile('a.yaff', new TextEncoder().encode(text).buffer as ArrayBuffer) }
  }

  it.each([[[4, 2, 6], 3], [[4, 4, 4], 1], [[5, 5, 5], 4]])('keeps advances %j and a baseline of %i', (advances, baseline) => {
    const font = source(advances, baseline)
    const { back } = reopen(font)
    expect(back.fontData).toEqual(font.fontData)
    expect([back.glyphWidth, back.glyphHeight, back.baseline]).toEqual([5, 4, baseline])
    expect(advances.map((_, i) => back.glyphMeta?.[i]?.dwidth?.[0] ?? 5)).toEqual(advances)
    expect(back.spacingMode).toBe(advances.every(n => n === 5) ? 'monospace' : 'proportional')
  })

  it('states a bearing that every glyph shares once', () => {
    const { text } = reopen(source([4, 4, 4], 3))
    expect(text.match(/right-bearing/g)).toHaveLength(1)
    expect(text).toContain('spacing: monospace\nshift-up: -1\nright-bearing: -1\n')
  })

  it('labels characters above one byte as Unicode', () => {
    const { text, back } = reopen(source([4, 5], 3, 0x410))
    expect(text).toContain('\nu+0410:\n')
    expect(back.startChar).toBe(0x410)
  })
})
