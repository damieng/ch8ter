import { describe, expect, it } from 'vitest'
import { renderVariant } from './createVariants'
import { setBit } from './bitUtils'
import { createFont } from './store'
import { inkColors, lineUp, sampleGlyphs, shortSample } from './variantSample'

/** A font of 4×4 glyphs that each have ink in the given columns of their second row. */
function fontWith(columns: Record<string, number[]>) {
  const data = new Uint8Array(96 * 4)
  for (const [ch, xs] of Object.entries(columns)) for (const x of xs) setBit(data, (ch.charCodeAt(0) - 32) * 4 + 1, x)
  return createFont(data, 'sample.bin', 32, 4, 4)
}
const chars = (glyphs: number[]) => glyphs.map(g => String.fromCharCode(32 + g)).join('')

describe('the sample of a font', () => {
  it('has the letters first, and only glyphs with a shape', () => {
    expect(chars(sampleGlyphs(fontWith({ '+': [0], z: [0], A: [0], 5: [0] })))).toBe('Az5+')
  })

  it('is short on a tile, with others where the font lacks a letter', () => {
    expect(chars(shortSample(fontWith({ A: [0], B: [0], z: [0] })))).toBe('Az')
    expect(chars(shortSample(fontWith({ A: [0], B: [0], C: [0] })))).toBe('AB')
    expect(shortSample(fontWith({}))).toEqual([])
  })

  it('lines the glyphs up without the space around them', () => {
    const font = fontWith({ A: [1, 2], z: [0, 1] })
    const variant = renderVariant(font, {}, shortSample(font))
    expect(lineUp(variant)).toEqual({ px: Uint16Array.from([1, 1, 0, 1, 1]), w: 5, h: 1 })
    expect(inkColors(variant)).toEqual([0, 0x1e293bff])
    expect(lineUp(renderVariant(font, {}, []))).toBeNull()
  })
})
