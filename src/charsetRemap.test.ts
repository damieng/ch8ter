import { describe, it, expect, beforeEach } from 'vitest'
import {
  createFont, addFont, removeAllFonts, switchCharset, openGlyphEditor, openNewGlyphEditor, getPixel, fontToConversionData,
} from './store'
import { saveFontFile } from './fontSave'
import { parsePsf } from './fileFormats/psfParser'
import { writePsf } from './fileFormats/psfWriter'
import { bmFontDescriptorText, packBmFontAtlas, renderAtlas } from './fileFormats/bmFontWriter'
import { parseBmFont } from './fileFormats/bmFontParser'
import { buildOutlines } from './fileFormats/openType'
import { execTransformGlyph } from './undoHistory'
import { rotateCWBytes } from './glyphTransforms'

describe('Unicode bitmap exports', () => {
  function exported(f: ReturnType<typeof createFont>) {
    const data = fontToConversionData(f)
    const psf = parsePsf(writePsf(data).buffer as ArrayBuffer)
    const atlas = packBmFontAtlas(data)
    const page = renderAtlas(data, atlas)
    const desc = parseBmFont(bmFontDescriptorText(data, atlas, 'font.png'))
    return { psf, page, chars: desc.chars }
  }

  it('maps slots through the codepage and honors explicit Unicode including astral characters', () => {
    const f = createFont(Uint8Array.of(0x80, 0xc0), 'zx', 0x60, 8, 1, {
      charset: 'zx', encodings: [-1, 0x1f600],
      color: { palette: [{ rgba: 0 }, { rgba: 0xff0000ff }, { rgba: 0x00ff00ff }],
        pixels: Uint8Array.of(1, 0, 0, 0, 0, 0, 0, 0, 2, 2, 0, 0, 0, 0, 0, 0) },
    })
    const { psf, page, chars } = exported(f)
    expect([...psf.unicodeMap!]).toEqual([[0xa3, 0], [0x1f600, 1]])
    expect(psf.fontData).toEqual(f.fontData.value)
    expect(chars.map(c => c.id)).toEqual([0xa3, 0x1f600])
    expect([...page.pixels.slice(0, 3)]).toEqual([1, 2, 2])
  })

  it('combines identical aliases and reports conflicting drawings for a single Unicode character', () => {
    const f = createFont(Uint8Array.of(0x80, 0x80), 'aliases', 65, 8, 1, { encodings: [65, 65] })
    const { psf, chars } = exported(f)
    expect(psf.glyphCount).toBe(1)
    expect(chars).toHaveLength(1)
    f.fontData.value[1] = 0x40
    const data = fontToConversionData(f)
    expect(() => writePsf(data)).toThrow('U+0041')
    expect(() => packBmFontAtlas(data)).toThrow('U+0041')
  })

  it('keeps a mapped space and prefers ink when a codepage has two slots for the same character', () => {
    const f = createFont(new Uint8Array(128), 'cpm', 0, 8, 1, { charset: 'cpm' })
    f.fontData.value[0x7f] = 0x80 // the second zero on Amstrad CP/M Plus
    const { psf, page, chars } = exported(f)
    expect(psf.unicodeMap!.has(32)).toBe(true)
    expect(psf.fontData[psf.unicodeMap!.get(48)!]).toBe(0x80)
    const zeros = chars.filter(c => c.id === 48)
    expect(zeros).toHaveLength(1)
    expect(page.pixels[zeros[0].y * page.width + zeros[0].x]).toBe(1)
  })
})

describe('switching a font\'s codepage', () => {
  beforeEach(() => { removeAllFonts() })

  // zx covers 32-127, cp437 covers 0-255, so switching shifts every glyph index
  function zxFont() {
    const f = createFont(new Uint8Array(96 * 8), 'x.bin', 32, 8, 8, { charset: 'zx' })
    // 'A' (0x41) gets a distinctive pattern: top-left pixel plus a pixel on row 3
    f.fontData.value[(0x41 - 32) * 8] = 0x80
    f.fontData.value[(0x41 - 32) * 8 + 3] = 0x40
    addFont(f)
    return f
  }

  it('keeps space and explicitly populated blanks in the outline character map', () => {
    const f = zxFont()
    const codes = () => buildOutlines(fontToConversionData(f)).mapping
    expect(codes().has(32)).toBe(true)
    switchCharset(f, 'iso8859_1')
    expect(codes().has(32)).toBe(true)
    f.populatedGlyphs.value!.add(0xa3 - f.startChar.value)
    switchCharset(f, 'cp437')
    expect(codes().has(32)).toBe(true)
    expect(codes().has(0xa3)).toBe(true)
    expect(codes().has(0x42)).toBe(false)
  })

  it('moves pinned glyph editors with their glyph', () => {
    const f = zxFont()
    f.lastClickedGlyph.value = 0x41 - 32
    openGlyphEditor(f)
    openNewGlyphEditor(f, 0x41 - 32, true) // pin 'A'
    expect(f.pinnedEditors.value[0].glyph).toBe(0x41 - 32)

    switchCharset(f, 'cp437')

    const idx = f.pinnedEditors.value[0].glyph
    expect(f.startChar.value + idx).toBe(0x41)
    expect(getPixel(f, idx, 0, 0)).toBe(true) // still showing the glyph that was 'A'
  })

  it('does not carry a stale rotation buffer onto a different glyph', () => {
    const f = zxFont()
    const a = 0x41 - 32
    execTransformGlyph(f, a, rotateCWBytes, 'Rotate CW') // fills glyphRotationLive[a]
    expect(f.glyphRotationLive.size).toBeGreaterThan(0)

    switchCharset(f, 'cp437')

    // The buffers were keyed by the old indices
    expect(f.glyphRotationLive.size).toBe(0)
  })
})

describe('switching the codepage of a font that lists its characters, as BDF and PCF do', () => {
  beforeEach(() => { removeAllFonts() })

  const glyphs = { A: 0x81, '`': 0x42, '£': 0x24, 'é': 0x18 }

  function latinFont() {
    const data = new Uint8Array(224 * 8)
    for (const [ch, row] of Object.entries(glyphs)) data.fill(row, (ch.charCodeAt(0) - 32) * 8, (ch.charCodeAt(0) - 31) * 8)
    const f = createFont(data, 'latin.bdf', 32, 8, 8, {
      charset: 'iso8859_1', encodings: Array.from({ length: 224 }, (_, i) => 32 + i),
    })
    addFont(f)
    return f
  }

  /** The character an outline export gives the glyph that has this row of pixels. */
  function exportedAs(f: ReturnType<typeof latinFont>, row: number) {
    const data = fontToConversionData(f)
    const { glyphs: outlines, mapping } = buildOutlines(data)
    const found = [...mapping].filter(([, index]) => data.fontData[outlines[index].sourceIndex! * 8] === row)
    return found.map(([code]) => String.fromCodePoint(code)).join()
  }
  const exported = (f: ReturnType<typeof latinFont>) =>
    Object.fromEntries(Object.entries(glyphs).map(([ch, row]) => [ch, exportedAs(f, row)]))
  const own = Object.fromEntries(Object.keys(glyphs).map(ch => [ch, ch]))

  it('keeps each character with its glyph in outline exports', () => {
    const f = latinFont()
    expect(exported(f)).toEqual(own)
    switchCharset(f, 'zx') // £ moves to the slot of `
    expect(exported(f)).toEqual(own)
    switchCharset(f, 'c64')
    expect(exported(f)).toEqual(own)
    switchCharset(f, 'iso8859_1')
    expect(exported(f)).toEqual(own)
  })

  it('keeps each character with its glyph in MSX exports', () => {
    const f = latinFont()
    const before = saveFontFile('msx', fontToConversionData(f))
    switchCharset(f, 'zx')
    expect(saveFontFile('msx', fontToConversionData(f))).toEqual(before)
  })

  it('takes the character of a glyph drawn afterwards from the new codepage', () => {
    const f = latinFont()
    switchCharset(f, 'zx')
    const slot = 0x7F - f.startChar.value // © on the Spectrum
    f.fontData.value.fill(0x3C, slot * 8, slot * 8 + 8)
    expect(exportedAs(f, 0x3C)).toBe('©')
  })
})
