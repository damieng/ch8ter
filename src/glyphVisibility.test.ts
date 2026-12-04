import { describe, it, expect } from 'vitest'
import { visibleGlyphIndices, type VisibilityInput } from './glyphVisibility'

// 6 one-byte glyphs at codepoints 30..35; glyphs 1 (cp 31) and 3 (cp 33) hold pixels.
function input(over: Partial<VisibilityInput> = {}): VisibilityInput {
  return {
    fontData: new Uint8Array([0, 1, 0, 1, 0, 0]),
    bytesPerGlyph: 1,
    count: 6,
    startChar: 30,
    hideEmpty: false,
    hideOutOfRange: false,
    inCharset: null,
    populated: null,
    glyphMeta: null,
    ...over,
  }
}

describe('visibleGlyphIndices', () => {
  it('shows everything when nothing is hidden', () => {
    expect(visibleGlyphIndices(input())).toEqual([0, 1, 2, 3, 4, 5])
  })

  it('hide empty drops blank glyphs but keeps space', () => {
    // cp 32 is index 2 and blank, so it stays
    expect(visibleGlyphIndices(input({ hideEmpty: true }))).toEqual([1, 2, 3])
  })

  it('drops blank glyphs outside the charset range, keeping those inside', () => {
    const inCharset = (i: number) => i >= 2 // cp 32+
    expect(visibleGlyphIndices(input({ inCharset }))).toEqual([1, 2, 3, 4, 5])
  })

  it('hide out of range drops every glyph outside the range, even ones with pixels', () => {
    const inCharset = (i: number) => i >= 2 && i <= 3
    expect(visibleGlyphIndices(input({ inCharset, hideOutOfRange: true }))).toEqual([2, 3])
  })

  it('hide out of range does nothing without a charset range', () => {
    expect(visibleGlyphIndices(input({ hideOutOfRange: true }))).toEqual([0, 1, 2, 3, 4, 5])
  })

  it('combines with hide empty', () => {
    const inCharset = (i: number) => i >= 2 && i <= 3
    // in range: idx2 (cp 32, blank, space kept) and idx3 (pixels)
    expect(visibleGlyphIndices(input({ inCharset, hideOutOfRange: true, hideEmpty: true }))).toEqual([2, 3])
  })

  it('keeps out-of-range glyphs that have pixels', () => {
    const inCharset = (i: number) => i >= 4
    expect(visibleGlyphIndices(input({ inCharset }))).toEqual([1, 3, 4, 5])
  })

  it('keeps out-of-range blank glyphs that are populated or carry metadata', () => {
    const inCharset = (i: number) => i >= 4
    const populated = new Set([0])
    const glyphMeta = [null, null, { dwidth: [4, 0] } as any, null, null, null]
    expect(visibleGlyphIndices(input({ inCharset, populated, glyphMeta }))).toEqual([0, 1, 2, 3, 4, 5])
  })
})
