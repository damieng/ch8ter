import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { loadFontFile, type FontConversionData } from '../fontLoad'
import { saveFontFile } from '../fontSave'
import { getBit, setBit } from '../bitUtils'
import { calcBaseline } from '../charMetrics'
import { parseSbit } from './sbitParser'
import { buildOutlines } from './openType'
import { writeAmigaFont } from './amigaFontWriter'

/** 8 by 10 pixels, printable ASCII. Every glyph stands on row 6 and 'g' reaches row 8. */
function sample(baseline = 7): FontConversionData {
  const fontData = new Uint8Array(96 * 10)
  for (let g = 1; g < 96; g++) {
    const bottom = g === 0x67 - 32 ? 8 : 6
    for (let y = 1; y <= bottom; y++) for (let x = 0; x < 5; x++) setBit(fontData, g * 10 + y, x)
  }
  return {
    fontData, glyphWidth: 8, glyphHeight: 10, startChar: 32, glyphCount: 96, baseline,
    meta: null, encodings: null, glyphMeta: null, populated: null, fontName: 'Test',
    spacingMode: 'monospace', detectedCharset: 'iso8859_1', useCalcMissing: false,
  }
}

const encode = (data: string | Uint8Array) => (typeof data === 'string' ? new TextEncoder().encode(data) : data)
// The app and CLI save Amiga fonts in an archive
const save = (key: string, font: FontConversionData) =>
  key === 'amiga' ? writeAmigaFont(font) : encode(saveFontFile(key, font) as string | Uint8Array)
const load = (name: string, bytes: Uint8Array) => loadFontFile(name, bytes.slice().buffer as ArrayBuffer)

describe('baselines', () => {
  // How each format records 7 rows above the baseline
  it.each([
    ['amiga', 'a', (v: DataView) => v.getUint16(116), 6],
    ['fnt', 'a.fnt', (v: DataView) => v.getUint16(40, true), 6],
    ['geos', 'a.cvt', (v: DataView) => v.getUint8(762), 6],
    ['pdb', 'a.pdb', (v: DataView) => v.getInt16(106), 7],
    ['prc', 'a.prc', (v: DataView) => v.getUint16(108, true), 7],
    ['windows', 'a.fnt', (v: DataView) => v.getUint16(74, true), 7],
    ['bdf', 'a.bdf', null, 7],
    ['pcf', 'a.pcf', null, 7],
    ['yaff', 'a.yaff', null, 7],
  ] as const)('%s keeps the baseline under the letters', (key, name, field, stored) => {
    const bytes = save(key, sample())
    if (field) expect(field(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength))).toBe(stored)
    const font = load(name, bytes)
    expect(font.baseline).toBe(7)
    expect(calcBaseline(font.fontData, font.startChar, font.glyphWidth, font.glyphHeight)).toBe(7)
    // A baseline at the bottom edge, for a font with nothing below it
    expect(load(name, save(key, sample(10))).baseline).toBe(10)
  })

  it('reads the Atari ST system fonts, and files that count rows instead', () => {
    const bytes = save('fnt', { ...sample(), ascender: 6, descender: 2 })
    const view = new DataView(bytes.buffer, bytes.byteOffset)
    // Top, ascent, descent and bottom. Top and bottom add up to one less than the height.
    expect([40, 42, 46, 48].map(at => view.getUint16(at, true))).toEqual([6, 5, 2, 3])
    expect(load('a.fnt', bytes)).toMatchObject({ baseline: 7, ascender: 6, descender: 2 })
    view.setUint16(40, 7, true)
    expect(load('a.fnt', bytes).baseline).toBe(7)
  })

  it('stands outlines on the baseline', () => {
    const { glyphs, ascent, descent, scale } = buildOutlines(sample())
    expect([ascent, descent]).toEqual([7 * scale, 3 * scale])
    expect(glyphs.find(g => g.sourceIndex === 0x48 - 32)!.yMin).toBe(0)
    expect(glyphs.find(g => g.sourceIndex === 0x67 - 32)!.yMin).toBe(-2 * scale)
  })

  it('takes the baseline of TrueType bitmaps from their ascent', () => {
    const file = readFileSync(resolve(__dirname, '../testFixtures/ttf/bitmap-opentype.ttf'))
    const strike = parseSbit(file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer).strikes[0]
    expect(strike).toMatchObject({ glyphHeight: 16, baseline: 14, meta: { fontAscent: 14, fontDescent: 2 } })
  })

  const bdf = (box: string, props: string[]) => new TextEncoder().encode([
    'STARTFONT 2.1', 'FONT T', 'SIZE 8 75 75', `FONTBOUNDINGBOX ${box}`,
    `STARTPROPERTIES ${props.length}`, ...props, 'ENDPROPERTIES', 'CHARS 1',
    'STARTCHAR H', 'ENCODING 72', 'SWIDTH 500 0', 'DWIDTH 8 0', 'BBX 1 2 0 0', 'BITMAP', '80', '80', 'ENDCHAR', 'ENDFONT',
  ].join('\n'))

  it.each([
    ['an ascent above its bounding box', '8 10 0 -3', ['FONT_ASCENT 9', 'FONT_DESCENT 3'], 7],
    ['no ascent', '8 10 0 -3', ['FOUNDRY "X"'], 7],
    ['no ascent or descenders', '8 10 0 0', ['FOUNDRY "X"'], 10],
  ])('places the baseline of a BDF with %s', (_, box, props, baseline) => {
    const font = load('a.bdf', bdf(box, props))
    expect(font.baseline).toBe(baseline)
    expect(getBit(font.fontData, baseline - 1, 0)).toBe(true)
    expect(getBit(font.fontData, baseline, 0)).toBeFalsy()
  })

  it('takes the ascent of a BDF whose box has no offset', () => {
    expect(load('a.bdf', bdf('8 10 0 0', ['FONT_ASCENT 8', 'FONT_DESCENT 2'])).baseline).toBe(8)
  })

  it('gives 8 by 8 screen fonts one row below the baseline', () => {
    const font = { ...sample(), fontData: new Uint8Array(96 * 8).fill(1), glyphHeight: 8 }
    for (const [key, name] of [['bbc', 'a.bbc'], ['64c', 'a.64c']])
      expect(load(name, save(key, font)).baseline).toBe(7)
    expect(load('a.fnt', new Uint8Array(1024)).baseline).toBe(7) // Atari 8-bit
  })
})
