// Grayscale fonts give every pixel an amount of ink. In a color font that is the
// text color at different opacities, so the edges blend into any background.

import { type FontColor, TRANSPARENT, entryRgba, inkIndex } from '../fontColor'

/**
 * Color for a font whose pixels are levels from 0 (no ink) to `max` (full ink).
 * Every level follows the text color. Returns undefined when nothing is in between.
 */
export function levelsToColor(levels: Uint8Array, max: number): FontColor | undefined {
  const used = new Set(levels)
  if (![...used].some(level => level > 0 && level < max)) return undefined
  // A short ramp is worth having whole. 255 shades would swamp the palette.
  const ramp = Array.from({ length: max }, (_, i) => i + 1).filter(level => max < 16 || level === max || used.has(level))
  const index = new Uint8Array(max + 1)
  ramp.forEach((level, i) => { index[level] = i + 1 })
  return {
    pixels: levels.map(level => index[level]),
    palette: [TRANSPARENT, ...ramp.map(level => ({ rgba: Math.round(level * 255 / max), text: true }))],
  }
}

export interface InkLevels {
  /** Fewest bits per pixel that hold every opacity exactly. */
  bits: 2 | 4 | 8
  /** The level of a pixel, from 0 to 2^bits - 1. Only for pixels with ink. */
  at: (pixel: number) => number
  /** Opening the file again gives the same colors. Otherwise the ink's own color is lost. */
  exact: boolean
}

/** Read a font's colors as amounts of ink, or null when they aren't shades of a single ink. */
export function inkLevels(color: FontColor | null | undefined): InkLevels | null {
  if (!color) return null
  const { palette, pixels } = color
  // Black stands for the text color, which is what these formats' ink is
  const used = [...new Set(pixels)].filter(index => index > 0).map(index => entryRgba(palette[index] ?? palette[1], 0))
  const opacities = used.map(rgba => rgba & 255)
  if (!opacities.some(a => a > 0 && a < 255)) return null
  const ink = used[0] >>> 8
  if (used.some(rgba => rgba >>> 8 !== ink)) return null
  const bits = opacities.every(a => a % 85 === 0) ? 2 : opacities.every(a => a % 17 === 0) ? 4 : 8
  const step = 255 / (2 ** bits - 1)
  return { bits, exact: ink === 0, at: pixel => Math.round((palette[inkIndex(color, pixel)].rgba & 255) / step) }
}
