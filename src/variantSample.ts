// The glyphs that stand for a font while a variant of it is chosen

import { glyphCodeForChar } from './charsets'
import { type RenderedVariant } from './createVariants'
import { entryRgba, rgbaFromHex } from './fontColor'
import { type Raster, crop, inkBounds } from './glyphRaster'
import { type FontInstance, bytesPerGlyph, glyphCount } from './store'

/** Shown first, before the other shapes of the font. */
const SAMPLE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!?&@#$%'
/** The letters on a recipe's tile. */
const SHORT_SAMPLE = 'Az'
const TEXT = rgbaFromHex('#1e293b')

/** Glyphs with a shape, in the order to preview them: the letters, then the rest. */
export function sampleGlyphs(font: FontInstance): number[] {
  const count = glyphCount(font)
  const size = bytesPerGlyph(font)
  const inked = (g: number) => g >= 0 && g < count && font.fontData.value.subarray(g * size, (g + 1) * size).some(b => b > 0)
  return [...new Set([...glyphsOf(font, SAMPLE), ...Array.from({ length: count }, (_, g) => g)])].filter(inked)
}

const glyphsOf = (font: FontInstance, text: string) =>
  Array.from(text, ch => glyphCodeForChar(ch, font.charset.value) - font.startChar.value)

/** The glyphs of “Az”, or as many others where the font lacks one. */
export function shortSample(font: FontInstance): number[] {
  const inked = sampleGlyphs(font)
  const wanted = glyphsOf(font, SHORT_SAMPLE)
  return wanted.every(g => inked.includes(g)) ? wanted : inked.slice(0, wanted.length)
}

/** What each number in the pixels of a variant looks like, with mono ink in the text color. */
export const inkColors = ({ palette }: RenderedVariant) => palette?.map(entry => entryRgba(entry, TEXT)) ?? [0, TEXT]

/** All glyphs of a variant side by side, without blank space around them. */
export function lineUp({ glyphs, height }: RenderedVariant): Raster | null {
  const width = glyphs.reduce((sum, { w, advance }) => sum + Math.max(w, advance), 0)
  const px = new Uint16Array(width * height)
  let left = 0
  for (const glyph of glyphs) {
    glyph.px.forEach((p, i) => { if (p) px[Math.floor(i / glyph.w) * width + left + i % glyph.w] = p })
    left += glyph.advance
  }
  const line = { px, w: width, h: height }
  const ink = inkBounds(line)
  return ink && crop(line, ink.left, ink.top, ink.right - ink.left + 1, ink.bottom - ink.top + 1)
}
