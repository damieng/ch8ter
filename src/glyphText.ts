// A glyph as text, for the clipboard. A mono glyph is rows of asterisks and
// spaces. A color glyph gives each color its own character, with asterisks for
// the text color, and lists the colors after a blank line:
//
//    11
//   1**1
//
//   * #1e293bff
//   1 #dc2626ff
//
// Keeping the colors in the text means they survive a trip through another
// browser tab, and the shape still reads as a shape in a text editor.

import { setBit, bpr } from './bitUtils'
import { type FontColor, DEFAULT_INK, cssColor, nearestEntry } from './fontColor'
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
  let used = 0
  const rows: string[] = []
  for (let y = 0; y < font.glyphHeight.value; y++) {
    let row = ''
    for (let x = 0; x < font.glyphWidth.value; x++) {
      const index = pixelColor(font, glyphIndex, x, y)
      if (index && !keys.has(index)) keys.set(index, index === color?.textColor ? TEXT_CHAR : symbol(used++))
      row += keys.get(index) ?? ' '
    }
    rows.push(row)
  }
  if (color && keys.size) {
    rows.push('', ...Array.from(keys, ([index, key]) => `${key} ${cssColor(color.palette[index].rgba)}`))
  }
  return rows.join('\r\n')
}

/** The palette entry to use for a color copied from a font that may not be this one. */
function matchEntry({ palette, textColor }: FontColor, rgba: number, isText: boolean): number {
  if (isText && textColor !== null) return textColor
  const exact = palette.findIndex((c, i) => i > 0 && i !== textColor && c.rgba === rgba)
  return exact > 0 ? exact : nearestEntry(palette, rgba)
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
      const [, key, hex] = /^(\S) #([0-9a-f]{8})$/.exec(line) ?? []
      if (!key) return null
      entries.set(key, color ? matchEntry(color, parseInt(hex, 16), key === TEXT_CHAR) : DEFAULT_INK)
    }
  }

  const ink = new Uint8Array(h * bpr(w))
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
