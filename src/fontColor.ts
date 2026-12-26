// Color for bitmap fonts: one palette index per pixel, stored beside the 1-bit
// pixels rather than replacing them.
//
// The 1-bit data decides where there is ink and this only decides what color
// that ink is. Code that knows nothing about color can therefore lose a color,
// but never damage a glyph. Every edit keeps the two in step: a pixel without
// ink has index 0 and a pixel with ink has a valid index above 0.

import { bpr, getBit } from './bitUtils'

export interface PaletteColor {
  /** 0xRRGGBBAA */
  rgba: number
  name?: string
  /** Drawn in the surrounding text color, at the opacity of `rgba`. */
  text?: boolean
}

/** Other colors for the same glyphs, such as a set that suits dark backgrounds. */
export interface PaletteSet {
  /** Numbered like the palette in use. */
  colors: PaletteColor[]
  /** Web pages can ask for a palette meant for a light or dark background. */
  light?: boolean
  dark?: boolean
}

export interface FontColor {
  /** One palette index per pixel, row by row with no padding. */
  pixels: Uint8Array
  /** The palette in use, which everything draws with. Entry 0 is always transparent. */
  palette: PaletteColor[]
  /**
   * Every palette of a font with several, the default first. Read them with
   * paletteSets, because `palette` is more recent than its own copy in here.
   */
  sets?: PaletteSet[]
  /** Which of `sets` is in use. */
  at?: number
}

export const TRANSPARENT: PaletteColor = { rgba: 0 }
/** Indices are bytes and 0 is transparent. */
export const MAX_COLORS = 255
/** With full palettes this many still fit in an OpenType table. */
export const MAX_PALETTES = 256
/** Color of ink that was added without choosing one. */
export const DEFAULT_INK = 1

export function cloneColor(color: FontColor | null): FontColor | null {
  return color && { ...color, pixels: color.pixels.slice() }
}

/** All of the font's palettes, the default first. What follows the text color does so in each. */
export function paletteSets({ palette, sets, at }: FontColor): PaletteSet[] {
  if (!sets) return [{ colors: palette }]
  return sets.map((set, i) => i === at ? { ...set, colors: palette } : {
    ...set,
    colors: palette.map((entry, n) => {
      const color = set.colors[n]
      return !color || entry.text || n === 0 ? entry : color.text ? { rgba: color.rgba } : color
    }),
  })
}

/** The same pixels with these palettes, using number `at`. */
export function withPalettes(pixels: Uint8Array, sets: PaletteSet[], at: number): FontColor {
  return { pixels, palette: sets[at].colors, ...sets.length > 1 ? { sets, at } : {} }
}

/** The font as it looks in palette number `at`. */
export function showPalette(color: FontColor, at: number): FontColor {
  return !color.sets?.[at] || at === color.at ? color : withPalettes(color.pixels, paletteSets(color), at)
}

/** Palette index of an inked pixel, tolerating indices the palette doesn't have. */
export function inkIndex(color: FontColor, pixel: number): number {
  const index = color.pixels[pixel]
  return index > 0 && index < color.palette.length ? index : DEFAULT_INK
}

/** Indices for one glyph whose ink has no color of its own. */
export function defaultIndices(ink: Uint8Array, w: number, h: number, index = DEFAULT_INK): Uint8Array {
  const stride = bpr(w)
  return Uint8Array.from({ length: w * h }, (_, i) =>
    getBit(ink, Math.floor(i / w) * stride, i % w) ? index : 0)
}

/** Indices that agree with the ink, for `count` glyphs of w × h pixels. */
export function matchInk(color: FontColor, ink: Uint8Array, w: number, h: number, count: number): FontColor {
  const pixels = new Uint8Array(count * w * h)
  const stride = bpr(w)
  let i = 0
  for (let row = 0; row < count * h; row++) {
    for (let x = 0; x < w; x++, i++) {
      if (getBit(ink, row * stride, x)) pixels[i] = inkIndex(color, i)
    }
  }
  return { ...color, pixels }
}

/** The color of a palette entry where the text is in the color `text`. */
export function entryRgba(entry: PaletteColor, text: number): number {
  return entry.text ? ((text & 0xffffff00) | (entry.rgba & 255)) >>> 0 : entry.rgba
}

/** The entry is exactly the text color, with no opacity of its own. */
export function isFullText(entry: PaletteColor): boolean {
  return !!entry.text && (entry.rgba & 255) === 255
}

/**
 * The palette entry that looks most like another, leaving out number `except`.
 * One that follows the text color prefers others that do.
 * Weighted RGB distance, as plain RGB treats dark blues and greens as closer than they look.
 */
export function nearestEntry(palette: PaletteColor[], { rgba, text }: PaletteColor, except?: number): number {
  const onlyText = text && palette.some((c, i) => c.text && i !== except)
  const split = (c: number) => [c >>> 24, (c >>> 16) & 255, (c >>> 8) & 255, c & 255]
  const [r, g, b, a] = split(rgba)
  let best = DEFAULT_INK
  let least = Infinity
  for (let i = 1; i < palette.length; i++) {
    if (i === except || (onlyText && !palette[i].text)) continue
    const [r2, g2, b2, a2] = split(entryRgba(palette[i], text ? rgba : palette[i].rgba))
    const red = (r + r2) / 512
    const distance = (2 + red) * (r - r2) ** 2 + 4 * (g - g2) ** 2 + (3 - red) * (b - b2) ** 2 + 3 * (a - a2) ** 2
    if (distance < least) {
      least = distance
      best = i
    }
  }
  return best
}

function samePalette(a: PaletteSet, b: PaletteSet): boolean {
  return !a.light === !b.light && !a.dark === !b.dark && a.colors.length === b.colors.length &&
    a.colors.every((c, i) => c.rgba === b.colors[i].rgba && c.name === b.colors[i].name && !c.text === !b.colors[i].text)
}

/** The same colors on the same pixels, whichever palette is in use. */
export function sameColor(a: FontColor | null, b: FontColor | null): boolean {
  if (a === b) return true
  if (!a || !b) return false
  const sets = paletteSets(b)
  return paletteSets(a).length === sets.length && paletteSets(a).every((set, i) => samePalette(set, sets[i])) &&
    a.pixels.length === b.pixels.length &&
    a.pixels.every((p, i) => p === b.pixels[i])
}

// --- CSS colors ---

export function cssColor(rgba: number): string {
  return '#' + (rgba >>> 0).toString(16).padStart(8, '0')
}

/** Opaque color from a color input's #rrggbb value. */
export function rgbaFromHex(hex: string): number {
  return (parseInt(hex.slice(1), 16) * 256 + 255) >>> 0
}

const styles = new WeakMap<FontColor, (string | null)[]>()

/** CSS color of a palette entry, where `text` is the text color as #rrggbb. */
export function entryStyle(entry: PaletteColor, text: string): string {
  return cssColor(entryRgba(entry, rgbaFromHex(text)))
}

/** CSS color per palette entry. Null means the caller's text color, at the entry's opacity. */
export function paletteStyles(color: FontColor): (string | null)[] {
  let result = styles.get(color)
  if (!result) {
    result = color.palette.map(c => c.text ? null : cssColor(c.rgba))
    styles.set(color, result)
  }
  return result
}

// --- Packing for storage ---

/** Bits needed to store an index into a palette of this many entries. */
export function indexBits(entries: number): 1 | 2 | 4 | 8 {
  return entries <= 2 ? 1 : entries <= 4 ? 2 : entries <= 16 ? 4 : 8
}

export function packIndices(pixels: Uint8Array, bits: number): Uint8Array {
  const perByte = 8 / bits
  const out = new Uint8Array(Math.ceil(pixels.length / perByte))
  for (let i = 0; i < pixels.length; i++) {
    out[Math.floor(i / perByte)] |= pixels[i] << (8 - bits - (i % perByte) * bits)
  }
  return out
}

/** Pixels beyond the end of the packed data come back as 0. */
export function unpackIndices(packed: Uint8Array, bits: number, count: number): Uint8Array {
  const perByte = 8 / bits
  const mask = (1 << bits) - 1
  const out = new Uint8Array(count)
  for (let i = 0; i < count; i++) {
    out[i] = (packed[Math.floor(i / perByte)] >> (8 - bits - (i % perByte) * bits)) & mask
  }
  return out
}
