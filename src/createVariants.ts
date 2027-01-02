// Font variant generators — create new fonts derived from an existing one.

import { batch } from '@preact/signals'
import { getBit, bpr as calcBpr, glyphByteSize } from './bitUtils'
import { type Raster, FULL, Inks, crop, drawCrisp, drawSmooth, inkBounds, isSoft, marginFor, packInk } from './glyphRaster'
import { isFixedWidth } from './unicodeRanges'
import { cpToUnicode } from './charsets'
import { type FontColor, type PaletteColor, MAX_COLORS, inkIndex, nearestEntry, rgbaFromHex } from './fontColor'
import { type Step, COLOR_WORDS, activeSteps, stepWords, usesColor } from './variantSteps'
import { starterPalette } from './palette'
import { type FontInstance, type OpenFontSpec, openFont, glyphAdvance, glyphCount, glyphSlots, bytesPerGlyph, markDirty } from './store'
import type { GlyphMeta } from './fileFormats/bdfParser'

export type HorizontalAlign = 'left' | 'center' | 'right'

/** What a variant changes. Anything left out stays as it is in the source font. */
export interface VariantOptions {
  /** What to draw, in order. */
  steps?: Step[]
  spacing?: { mode: 'proportional' } | { mode: 'monospace'; width: number; align: HorizontalAlign }
  /** Left out, a mono font only turns color when something needs it to. */
  color?: boolean
  /** How strongly to smooth slopes and strokes with translucent pixels, from 0 to 100. Only a color font has those. */
  antialias?: number
  /** Enlarge the cell rather than cut off ink. The width of a proportional font always fits. */
  expand?: boolean
}

export interface RenderedVariant {
  width: number
  height: number
  baseline: number
  spacing: 'monospace' | 'proportional'
  /** Null for a mono result. */
  palette: PaletteColor[] | null
  /** Pixels hold palette indices, or 1 for the ink of a mono result. */
  glyphs: { px: Uint8Array; w: number; h: number; advance: number }[]
}

const isColor = (font: FontInstance, { color, steps = [], antialias }: VariantOptions) =>
  color ?? (!!font.color.value || !!antialias || usesColor(steps))
const isSmooth = (font: FontInstance, options: VariantOptions) => !!options.antialias && isColor(font, options)

/** Names the changes for the file name. Empty when nothing would change. */
export function variantSuffix(font: FontInstance, options: VariantOptions): string {
  const color = isColor(font, options)
  const steps = options.steps ?? []
  return [
    ...stepWords(steps).filter(word => color || !COLOR_WORDS.includes(word)),
    options.spacing?.mode,
    color !== !!font.color.value && (color ? !usesColor(steps) && 'color' : 'mono'),
    isSmooth(font, options) && 'smooth',
  ].filter(Boolean).join('-')
}

export const variantName = (font: FontInstance, suffix: string) => font.fileName.value.replace(/(\.\w+)?$/, `-${suffix}$1`)

/** The file name of a variant, after `name` or else after its changes. */
export function variantFileName(font: FontInstance, options: VariantOptions, name = ''): string {
  const words = name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')
  return variantName(font, words || variantSuffix(font, options))
}

/** A glyph with palette indices for pixels, or 1 for mono ink. */
function readGlyph(font: FontInstance, g: number): Raster {
  const w = font.glyphWidth.value
  const h = font.glyphHeight.value
  const color = font.color.value
  const start = g * bytesPerGlyph(font)
  const px = new Uint16Array(w * h)
  for (let i = 0; i < px.length; i++) {
    if (getBit(font.fontData.value, start + Math.floor(i / w) * calcBpr(w), i % w)) {
      px[i] = color ? inkIndex(color, g * w * h + i) : 1
    }
  }
  return { px, w, h }
}

/** Opacity steps that 4 bit grayscale formats can hold. */
const SHADES = 15

/** Add lighter shades of the given colors, and find the one for a color and its coverage. */
function shadePalette(palette: PaletteColor[], used: number[]) {
  const shades = Math.min(SHADES, 1 + Math.floor((MAX_COLORS + 1 - palette.length) / Math.max(1, used.length)))
  const all = [...palette]
  const first = new Map<number, number>()
  for (const index of used) {
    const { rgba, text } = palette[index]
    first.set(index, all.length)
    for (let level = 1; level < shades; level++) {
      const shade = ((rgba & 0xffffff00) | Math.round((rgba & 255) * level / shades)) >>> 0
      all.push(text ? { rgba: shade, text } : { rgba: shade })
    }
  }
  function shadeOf(index: number, coverage: number) {
    const level = Math.round(coverage * shades / FULL)
    return level === 0 ? 0 : level === shades ? index : first.get(index)! + level - 1
  }
  return { palette: all, shadeOf }
}

/**
 * Draw every step on the given glyphs, then find their place in the cell.
 * An expanded cell is only as large as these glyphs need.
 */
export function renderVariant(font: FontInstance, options: VariantOptions, glyphs: number[]): RenderedVariant {
  const { spacing: change, expand } = options
  const w = font.glyphWidth.value
  const h = font.glyphHeight.value
  const steps = activeSteps(options.steps ?? [])
  const spacing = change?.mode ?? font.spacing.value
  const staysMono = !change && spacing === 'monospace'
  const strength = isSmooth(font, options) ? options.antialias! : 0
  const margin = marginFor(steps, h)
  if (isSoft(strength)) {
    margin.x++
    margin.y++
  }

  // Mono ink stays in the text color until it is painted
  let palette = isColor(font, options) ? [...font.color.value?.palette ?? starterPalette()] : null
  function find(rgba: number): number {
    if (!palette) return 1
    const entry = { rgba }
    // Nothing to see is no ink
    if (!(entry.rgba & 255)) return 0
    const known = palette.findIndex((c, i) => i > 0 && !c.text && c.rgba === entry.rgba)
    if (known > 0) return known
    return palette.length <= MAX_COLORS ? palette.push(entry) - 1 : nearestEntry(palette, entry)
  }
  /** A color laid over another, which keeps its opacity. The text color can be any, so it counts as black. */
  function over(hex: string, below: number): number {
    if (!palette || !below) return below
    const { rgba, text } = palette[below]
    const top = rgbaFromHex(hex)
    const share = (top & 255) / 255
    if (!share) return below
    const mixed = [24, 16, 8].map(shift => Math.round(((top >>> shift) & 255) * share + (text ? 0 : (rgba >>> shift) & 255) * (1 - share)))
    return find(((mixed[0] << 24) | (mixed[1] << 16) | (mixed[2] << 8) | (rgba & 255)) >>> 0)
  }
  const inks = new Inks(hex => find(rgbaFromHex(hex)), over)
  const baseline = font.baseline.value
  const capHeight = font.capHeight.value
  const capitals: [number, number] = capHeight > 0 ? [baseline - capHeight, baseline] : [0, h]
  const draw = { steps, inks, margin, fit: staysMono, capitals }

  const sources = glyphs.map(g => readGlyph(font, g))
  const canvases = sources.map(source => {
    const letter = { ...source, px: source.px.map(p => p && inks.number('letter', palette ? p : 1)) }
    const canvas: Raster & { coverage?: Uint8Array } = strength ? drawSmooth(letter, draw, strength) : drawCrisp(letter, draw)
    return { ...canvas, px: canvas.px.map(p => inks.get(p).color) }
  })
  if (palette && strength) {
    const partial = new Set<number>()
    for (const { px, coverage } of canvases) px.forEach((p, i) => { if (p && coverage![i] < FULL) partial.add(p) })
    const shades = shadePalette(palette, [...partial].sort((a, b) => a - b))
    palette = shades.palette
    for (const { px, coverage } of canvases) px.forEach((p, i) => { if (p) px[i] = shades.shadeOf(p, coverage![i]) })
  }

  const drawn = canvases.map((canvas, i) => {
    const source = sources[i]
    // isFixedWidth tests Unicode codepoints; the glyph slot is a byte offset
    // into the font's codepage, so map it through that codepage first
    const fixed = isFixedWidth(cpToUnicode(font.startChar.value + glyphs[i], font.charset.value).codePointAt(0)!)
    const ink = inkBounds(canvas)
    return { canvas, ink, inkWidth: ink ? ink.right - ink.left + 1 : 0, before: inkBounds(source), fixed }
  })

  // The part of the canvas to keep, relative to the source cell
  let left = 0, right = w, top = 0, bottom = h
  for (const { ink } of expand ? drawn : []) {
    if (!ink) continue
    top = Math.min(top, ink.top - margin.y)
    bottom = Math.max(bottom, ink.bottom - margin.y + 1)
    if (!staysMono) continue
    left = Math.min(left, ink.left - margin.x)
    right = Math.max(right, ink.right - margin.x + 1)
  }
  if (change?.mode === 'monospace') {
    right = drawn.reduce((widest, { inkWidth }) => Math.max(widest, expand ? inkWidth : 0), change.width)
  }

  /** Where each glyph starts on its canvas, how much of it to keep and how far it advances. */
  const placed = drawn.map(({ ink, inkWidth, before, fixed }, i) => {
    if (staysMono) return { from: margin.x + left, keep: right - left, advance: right - left }
    if (change?.mode === 'monospace') {
      // Box drawing and blocks have to stay where they meet their neighbors
      if (fixed && ink && ink.left >= margin.x && ink.right < margin.x + right) return { from: margin.x, keep: right, advance: right }
      const spare = right - Math.max(1, inkWidth)
      const dx = change.align === 'left' ? 0 : change.align === 'right' ? spare : Math.floor(spare / 2)
      return { from: (ink?.left ?? 0) - dx, keep: right, advance: right }
    }
    const oldAdvance = change ? null : glyphAdvance(font, glyphs[i])
    // A blank glyph (space etc.) becomes half a cell wide
    if (fixed || !before || !ink) {
      return { from: margin.x, keep: w, advance: oldAdvance ?? (fixed ? w : Math.max(1, Math.round(w / 2))) }
    }
    // A new proportional glyph starts at the edge and leaves a 1px gap. One that
    // already was proportional keeps the space it had on either side.
    const lead = change ? 0 : before.left
    const advance = oldAdvance === null ? inkWidth + 1 : oldAdvance + inkWidth - (before.right - before.left + 1)
    return { from: ink.left - lead, keep: lead + inkWidth, advance: Math.max(1, advance) }
  })

  const width = placed.reduce((widest, { keep }) => Math.max(widest, keep), staysMono ? 0 : right)
  const height = bottom - top
  return {
    width, height, spacing, palette,
    // Rows stay where they were, but detection could take an outline or a shadow for the baseline
    baseline: baseline - top,
    glyphs: drawn.map(({ canvas }, i) => {
      const { from, keep, advance } = placed[i]
      const cell = crop(canvas, from, top + margin.y, keep, height)
      const { px } = keep === width ? cell : crop(cell, 0, 0, width, height)
      return { px: Uint8Array.from(px), w: width, h: height, advance }
    }),
  }
}

/** Draw every glyph of a font with the given changes, as what it takes to open the result. */
export function variantData(font: FontInstance, options: VariantOptions): {
  data: Uint8Array; width: number; height: number; spec: OpenFontSpec
} {
  const count = glyphCount(font)
  const slots = glyphSlots(font)
  const { width, height, baseline, spacing, palette, glyphs } = renderVariant(font, options, slots.length ? slots : [0])
  const size = glyphByteSize(width, height)
  const data = new Uint8Array(count * size)
  const pixels = new Uint8Array(palette ? count * width * height : 0)
  const oldMeta = font.glyphMeta.value
  const glyphMeta = new Array<GlyphMeta | null>(count).fill(null)
  slots.forEach((g, i) => {
    const glyph = glyphs[i]
    data.set(packInk(glyph), g * size)
    if (palette) pixels.set(glyph.px, g * width * height)
    // Boxes and scalable widths described the old shapes
    const name = oldMeta?.[g]?.name
    if (spacing === 'monospace' && name === undefined) return
    glyphMeta[g] = { ...(name !== undefined && { name }), ...(spacing === 'proportional' && { dwidth: [glyph.advance, 0] as [number, number] }) }
  })
  return {
    data, width, height,
    spec: {
      charset: font.charset.value,
      encodings: font.encodings.value?.slice(),
      populated: font.populatedGlyphs.value && new Set(font.populatedGlyphs.value),
      color: palette && { ...font.color.value, palette, pixels },
      glyphMeta: glyphMeta.some(Boolean) ? glyphMeta : undefined,
      spacing,
      tracking: options.spacing ? 0 : font.tracking.value,
      baseline,
      useCalcMissing: true,
    },
  }
}

/** Open a new font with all the given changes, named after them or `name`. Null when they change nothing. */
export function createVariant(font: FontInstance, options: VariantOptions, name = ''): FontInstance | null {
  const suffix = variantSuffix(font, options)
  if (!suffix) return null
  const fileName = variantFileName(font, options, name)
  if (suffix === 'mono') return openRecolored(font, fileName, null)
  if (suffix === 'color') return openRecolored(font, fileName, { palette: starterPalette(), pixels: new Uint8Array(0) })
  const { data, width, height, spec } = variantData(font, options)
  return openUnsaved(() => openFont(data, fileName, font.startChar.value, width, height, spec))
}

/** Open a copy and compare it against a blank font, so that closing it asks to save. Autosave sees it as one change. */
function openUnsaved(open: () => FontInstance): FontInstance {
  return batch(() => {
    const copy = open()
    copy.savedSnapshot.value = new Uint8Array(copy.fontData.value.length)
    copy.savedColor.value = null
    markDirty(copy)
    return copy
  })
}

/**
 * Open a copy of a font in other colors, which can also have other ink. It
 * keeps the cell, metrics and glyph slots, and asks before closing unsaved.
 */
export function openRecolored(font: FontInstance, fileName: string, color: FontColor | null, ink = font.fontData.value.slice()): FontInstance {
  return openUnsaved(() => {
    const copy = openFont(ink, fileName, font.startChar.value, font.glyphWidth.value, font.glyphHeight.value, {
      color,
      meta: structuredClone(font.meta.value) ?? undefined,
      encodings: font.encodings.value?.slice(),
      glyphMeta: structuredClone(font.glyphMeta.value) ?? undefined,
      spacing: font.spacing.value,
      tracking: font.tracking.value,
      charset: font.charset.value,
      populated: font.populatedGlyphs.value && new Set(font.populatedGlyphs.value),
      hideEmpty: font.hideEmpty.value,
    })
    // Detection could find others, above all in ink that is only part of each letter
    for (const metric of ['baseline', 'ascender', 'capHeight', 'xHeight', 'numericHeight', 'descender'] as const) {
      copy[metric].value = font[metric].value
    }
    return copy
  })
}
