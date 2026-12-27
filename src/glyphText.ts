// A glyph as text, for the clipboard. A mono glyph is rows of asterisks and
// spaces. A color glyph gives each color its own character, with asterisks for
// the text color, and lists the colors after a blank line. Translucent shades
// of the text color are marked as such:
//
//    11
//   1**2
//
//   1 #dc2626ff
//   * #1e293bff
//   2 #1e293b80 text
//
// Keeping the colors in the text means they survive a trip through another
// browser tab, and the shape still reads as a shape in a text editor.

import { bpr, setBit, glyphByteSize } from './bitUtils'
import { type PaletteColor, DEFAULT_INK, cssColor, isFullText, nearestEntry } from './fontColor'
import { type FontInstance } from './fontModel'
import { newInkIndex, pixelColor } from './fontOps'

const TEXT_CHAR = '*'
const SYMBOLS = '123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'

/** Letters from Latin-1 onwards take over when the plain symbols run out. */
function symbol(n: number): string {
  return SYMBOLS[n] ?? String.fromCharCode(0xc0 + n - SYMBOLS.length)
}

export function glyphToText(font: FontInstance, glyphIndex: number): string {
  const color = font.color.value
  const keys = new Map<number, string>()
  if (!color) keys.set(DEFAULT_INK, TEXT_CHAR)
  // Only one color can have the asterisk
  const text = color ? color.palette.findIndex(isFullText) : -1
  let used = 0
  const rows: string[] = []
  for (let y = 0; y < font.glyphHeight.value; y++) {
    let row = ''
    for (let x = 0; x < font.glyphWidth.value; x++) {
      const index = pixelColor(font, glyphIndex, x, y)
      if (index && !keys.has(index)) keys.set(index, index === text ? TEXT_CHAR : symbol(used++))
      row += keys.get(index) ?? ' '
    }
    rows.push(row)
  }
  if (color && keys.size) {
    rows.push('', ...Array.from(keys, ([index, key]) => {
      const entry = color.palette[index]
      return `${key} ${cssColor(entry.rgba)}${entry.text && index !== text ? ' text' : ''}`
    }))
  }
  return rows.join('\r\n')
}

/** The palette entry to use for a color copied from a font that may not be this one. */
function matchEntry(palette: PaletteColor[], copied: PaletteColor): number {
  const exact = palette.findIndex((c, i) => i > 0 && !c.text === !copied.text && c.rgba === copied.rgba)
  return exact > 0 ? exact : nearestEntry(palette, copied)
}

/** Read a copied glyph of exactly this font's cell size. Null when the text is anything else. */
export function parseGlyphText(font: FontInstance, text: string) {
  const w = font.glyphWidth.value
  const h = font.glyphHeight.value
  const color = font.color.value
  const lines = text.split(/\r?\n/)
  const rows = lines.slice(0, h)
  if (rows.length !== h || rows.some(r => r.length !== w)) return null

  const entries = new Map<string, number>()
  if (lines.length === h) {
    // No colors were given, so paint the shape in the current one
    entries.set(TEXT_CHAR, newInkIndex(font))
  } else {
    if (lines[h] !== '') return null
    for (const line of lines.slice(h + 1)) {
      const [, key, hex, text] = /^(\S) #([0-9a-f]{8})( text)?$/.exec(line) ?? []
      if (!key) return null
      entries.set(key, color ? matchEntry(color.palette, { rgba: parseInt(hex, 16), text: !!text || key === TEXT_CHAR }) : DEFAULT_INK)
    }
  }

  const ink = new Uint8Array(glyphByteSize(w, h))
  const indices = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (rows[y][x] === ' ') continue
      const index = entries.get(rows[y][x])
      if (!index) return null
      setBit(ink, y * bpr(w), x)
      indices[y * w + x] = index
    }
  }
  return { ink, indices: color && indices }
}
