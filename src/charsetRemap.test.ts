import { describe, it, expect, beforeEach } from 'vitest'
import {
  createFont, addFont, removeAllFonts, switchCharset, openGlyphEditor, openNewGlyphEditor, getPixel, fontToConversionData,
} from './store'
import { saveFontFile } from './fontSave'
import { buildOutlines } from './fileFormats/openType'
import { execTransformGlyph } from './undoHistory'
import { rotateCWBytes } from './glyphTransforms'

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
