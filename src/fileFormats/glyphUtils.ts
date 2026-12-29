import { glyphByteSize } from '../bitUtils'
import type { FontWriteData } from '../fontSave'

/** Enough for 65,536 glyphs of 128×128. No real font comes near it. */
export const MAX_FONT_BYTES = 128 * 1024 * 1024
/** One code for every character in Unicode. */
const MAX_GLYPHS = 0x110000

const tooLarge = (format: string, reason: string) => new Error(`${format} font is too large, or damaged (${reason})`)

/**
 * Blank bitmaps for a font read from a file, which can ask for any size when it
 * is damaged. A color font also takes a byte for each pixel.
 */
export function allocGlyphs(format: string, count: number, width: number, height: number, color = false): Uint8Array {
  const bytes = count * glyphByteSize(width, height)
  // Written so that a size that isn't a number fails too
  if (!(count <= MAX_GLYPHS && bytes >= 0 && bytes <= MAX_FONT_BYTES && (!color || count * width * height <= 2 * MAX_FONT_BYTES))) {
    throw tooLarge(format, `${count} glyphs of ${width}×${height}`)
  }
  return new Uint8Array(bytes)
}

/** Refuse to cut more pixels out of a strip of glyphs than a font can hold, as overlapping ones would. */
export function limitPixels(format: string, pixels: number) {
  if (pixels > MAX_FONT_BYTES) throw tooLarge(format, `${pixels} pixels`)
}

/** Returns true if every byte in the glyph at the given offset is zero. */
export function isGlyphEmpty(data: Uint8Array, offset: number, bytesPerGlyph: number): boolean {
  const end = Math.min(offset + bytesPerGlyph, data.length)
  for (let b = offset; b < end; b++) {
    if (data[b]) return false
  }
  return true
}

/**
 * Refuse a font when a format with fixed character codes can hold none of it,
 * because the file would be blank. Characters outside the range are otherwise left out.
 */
export function requireCharsInRange(font: FontWriteData, first: number, last: number, format: string) {
  const { fontData, glyphWidth, glyphHeight, startChar, glyphCount } = font
  const size = glyphByteSize(glyphWidth, glyphHeight)
  let inRange = false, inkOutside = false
  for (let i = 0; i < glyphCount; i++) {
    const code = startChar + i
    const inside = code >= first && code <= last
    if (!isGlyphEmpty(fontData, i * size, size)) {
      if (inside) return
      inkOutside = true
    }
    inRange ||= inside
  }
  if (!inRange || inkOutside) throw new Error(`No ${format} characters in range ${first}-${last}`)
}

/** The glyphs of codes 0 to 255, each at its own code. Codes the font lacks are blank. */
export function glyphsByCode({ fontData, glyphWidth, glyphHeight, startChar, glyphCount }: FontWriteData): Uint8Array {
  const size = glyphByteSize(glyphWidth, glyphHeight)
  const out = new Uint8Array(256 * size)
  for (let code = Math.max(0, startChar); code < Math.min(256, startChar + glyphCount); code++) {
    const src = (code - startChar) * size
    out.set(fontData.subarray(src, src + size), code * size)
  }
  return out
}
