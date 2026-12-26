// Split a color font into fonts of one color each, the reverse of Combine Fonts.

import { batch } from '@preact/signals'
import { bpr, setBit } from './bitUtils'
import { type FontColor, TRANSPARENT, cssColor } from './fontColor'
import { type FontInstance, glyphCount, markDirty, openFont } from './store'

export interface UsedColor {
  /** Palette entry in the font. */
  index: number
  /** How many glyphs have ink in this color. */
  glyphs: number
}

/** Palette entries that some glyph uses, in palette order. */
export function usedColors(font: FontInstance): UsedColor[] {
  const color = font.color.value
  if (!color) return []
  const size = font.glyphWidth.value * font.glyphHeight.value
  const glyphs = new Array<number>(color.palette.length).fill(0)
  for (let g = 0; g < glyphCount(font); g++) {
    for (const index of new Set(color.pixels.subarray(g * size, (g + 1) * size))) {
      if (index > 0 && index < glyphs.length) glyphs[index]++
    }
  }
  return glyphs.map((n, index) => ({ index, glyphs: n })).filter(c => c.glyphs > 0)
}

/** Name of a palette entry: its hex color or that it follows the text color, and its opacity unless solid. */
export function colorLabel(color: FontColor, index: number): string {
  const { rgba, text } = color.palette[index]
  const alpha = rgba & 255
  return (text ? 'Text color' : cssColor(rgba).slice(0, 7).toUpperCase()) + (alpha < 255 ? ` at ${Math.round(alpha / 2.55)}%` : '')
}

/**
 * Open a new font for each of the given palette entries, holding only the
 * pixels in that color. They keep the cell, metrics and glyph slots of the
 * original, so stacking them again gives back the same font.
 */
export function splitFont(font: FontInstance, indices: number[]): FontInstance[] {
  const color = font.color.value
  if (!color) return []
  const w = font.glyphWidth.value
  const h = font.glyphHeight.value
  const stride = bpr(w)
  return batch(() => indices.map(index => {
    const ink = new Uint8Array(font.fontData.value.length)
    const pixels = new Uint8Array(color.pixels.length)
    color.pixels.forEach((p, i) => {
      if (p !== index) return
      pixels[i] = 1
      setBit(ink, Math.floor(i / w) * stride, i % w)
    })
    const { rgba, text } = color.palette[index]
    const solid = (rgba & 255) === 255
    const suffix = text ? 'text' + (solid ? '' : cssColor(rgba).slice(7)) : cssColor(rgba).slice(1, solid ? 7 : 9)
    const split = openFont(ink, font.fileName.value.replace(/(\.\w+)?$/, `-${suffix}$1`), font.startChar.value, w, h, {
      color: { pixels, palette: [TRANSPARENT, color.palette[index]] },
      meta: structuredClone(font.meta.value) ?? undefined,
      encodings: font.encodings.value?.slice(),
      glyphMeta: structuredClone(font.glyphMeta.value) ?? undefined,
      spacing: font.spacing.value,
      tracking: font.tracking.value,
      charset: font.charset.value,
      populated: font.populatedGlyphs.value && new Set(font.populatedGlyphs.value),
      hideEmpty: font.hideEmpty.value,
    })
    // One color is only part of each letter, so its shapes say nothing about the metrics
    for (const metric of ['baseline', 'ascender', 'capHeight', 'xHeight', 'numericHeight', 'descender'] as const) {
      split[metric].value = font[metric].value
    }
    // No file holds this yet, so ask before closing it
    split.savedSnapshot.value = new Uint8Array(ink.length)
    split.savedColor.value = null
    markDirty(split)
    return split
  }))
}
