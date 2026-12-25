// Stack open fonts into one color font. Glyphs are matched by character rather
// than slot number, so fonts with different codepages line up, and placed on a
// shared baseline.

import { bpr, getBit, setBit } from './bitUtils'
import { CHARSETS, buildUnicodeReverse, cpToUnicode } from './charsets'
import type { GlyphMeta } from './fileFormats/bdfParser'
import { type FontColor, type PaletteColor, MAX_COLORS, TRANSPARENT, inkIndex } from './fontColor'
import { type FontInstance, glyphAdvance, glyphCount, markDirty, openFont } from './store'

export interface CombineLayer {
  font: FontInstance
  /** Color for a mono font, 0xRRGGBBAA. A color font keeps its own colors. */
  rgba: number
  /** Draw a mono font in whatever the text color is. */
  followsText: boolean
  dx: number
  dy: number
}

/** Advance widths come from the base font, or make room for the widest layer. */
export type CombineAdvance = 'base' | 'widest'

export interface CombinedFont {
  fontData: Uint8Array
  color: FontColor
  width: number
  height: number
  baseline: number
  startChar: number
  /** Null when every glyph advances by the full cell. */
  glyphMeta: (GlyphMeta | null)[] | null
  /** Inked glyphs whose character the base font's codepage does not have. */
  skipped: number
}

function characterAt(font: FontInstance, index: number): string | null {
  const code = font.startChar.value + index
  if (code < 0 || code > 0x10ffff) return null
  const ch = cpToUnicode(code, font.charset.value)
  return ch === '\uFFFD' ? null : ch
}

function hasInk(font: FontInstance, index: number): boolean {
  const size = font.glyphHeight.value * bpr(font.glyphWidth.value)
  return font.fontData.value.subarray(index * size, (index + 1) * size).some(b => b !== 0)
}

/** Look up a font's glyph for one of the base font's codes, or -1. */
function glyphFinder(font: FontInstance, base: FontInstance): (code: number) => number {
  const count = glyphCount(font)
  const slot = (code: number) => {
    const index = code - font.startChar.value
    return index >= 0 && index < count ? index : -1
  }
  if (font.charset.value === base.charset.value) return slot

  const byCharacter = new Map<string, number>()
  for (let i = 0; i < count; i++) {
    const ch = characterAt(font, i)
    if (ch === null) continue
    const known = byCharacter.get(ch)
    // Codepages can repeat a character: prefer a copy that has been drawn
    if (known === undefined || (!hasInk(font, known) && hasInk(font, i))) byCharacter.set(ch, i)
  }
  return code => {
    const ch = characterAt(base, code - base.startChar.value)
    if (ch === null) return -1
    const same = slot(code)
    return same >= 0 && characterAt(font, same) === ch ? same : byCharacter.get(ch) ?? -1
  }
}

/** The merged palette, and each layer's palette index for a pixel of its font. */
function mergePalettes(layers: CombineLayer[]) {
  const palette: PaletteColor[] = [TRANSPARENT]
  const byColor = new Map<number, number>()
  let textColor: number | null = null

  function add(entry: PaletteColor, followsText: boolean): number {
    const known = followsText ? textColor : byColor.get(entry.rgba)
    if (known != null) return known
    const index = palette.push(entry) - 1
    if (followsText) textColor = index
    else byColor.set(entry.rgba, index)
    return index
  }

  const pickers = layers.map(({ font, rgba, followsText }) => {
    const color = font.color.value
    if (!color) {
      const index = add({ rgba }, followsText)
      return () => index
    }
    const indices = color.palette.map((entry, i) => i === 0 ? 0 : add(entry, i === color.textColor))
    return (pixel: number) => indices[inkIndex(color, pixel)]
  })
  if (palette.length - 1 > MAX_COLORS) throw new Error(`These fonts use more than ${MAX_COLORS} colors between them`)
  return { palette, textColor: textColor as number | null, pickers }
}

/** Combine `layers`, listed from the bottom up, using the base font's codepage and characters. */
export function combineFonts(base: FontInstance, layers: CombineLayer[], advance: CombineAdvance): CombinedFont {
  const { palette, textColor, pickers } = mergePalettes(layers)
  const finders = layers.map(l => glyphFinder(l.font, base))

  // The cell grows from the base font's own cell to hold every layer.
  // Rows are measured from the baseline and columns from the base font's origin.
  let left = 0, right = base.glyphWidth.value
  let top = -base.baseline.value, bottom = top + base.glyphHeight.value
  const placed = layers.map(l => ({ x: l.dx, y: l.dy - l.font.baseline.value }))
  layers.forEach(({ font }, i) => {
    left = Math.min(left, placed[i].x)
    right = Math.max(right, placed[i].x + font.glyphWidth.value)
    top = Math.min(top, placed[i].y)
    bottom = Math.max(bottom, placed[i].y + font.glyphHeight.value)
  })
  const width = right - left
  const height = bottom - top

  // Characters the base font lacks still fit if its codepage has a slot for them
  const baseStart = base.startChar.value
  const baseCount = glyphCount(base)
  const [rangeStart, rangeEnd] = CHARSETS[base.charset.value].range ?? [32, 126]
  const reverse = buildUnicodeReverse(base.charset.value)
  let start = baseStart
  let end = baseStart + baseCount - 1
  let skipped = 0
  for (const font of new Set(layers.map(l => l.font))) {
    if (font === base) continue
    const sameCodes = font.charset.value === base.charset.value
    for (let i = 0; i < glyphCount(font); i++) {
      if (!hasInk(font, i)) continue
      const ch = characterAt(font, i)
      const own = font.startChar.value + i
      const code = sameCodes ? own : ch === null ? undefined : reverse.get(ch) ??
        (own >= baseStart && own < baseStart + baseCount && characterAt(base, own - baseStart) === ch ? own : undefined)
      if (code === undefined) { skipped++; continue }
      if (code >= baseStart && code < baseStart + baseCount) continue
      if (code < rangeStart || code > rangeEnd) { skipped++; continue }
      start = Math.min(start, code)
      end = Math.max(end, code)
    }
  }

  const count = end - start + 1
  const stride = bpr(width)
  const fontData = new Uint8Array(count * height * stride)
  const pixels = new Uint8Array(count * width * height)
  const meta: (GlyphMeta | null)[] = []
  let monospace = true

  for (let slot = 0; slot < count; slot++) {
    const code = start + slot
    let inked = false
    let room = 0
    layers.forEach(({ font, dx }, li) => {
      const glyph = finders[li](code)
      if (glyph < 0) return
      room = Math.max(room, dx - left + glyphAdvance(font, glyph))
      if (!hasInk(font, glyph)) return
      inked = true
      const w = font.glyphWidth.value
      const h = font.glyphHeight.value
      const srcStride = bpr(w)
      const data = font.fontData.value
      const ox = placed[li].x - left
      const oy = placed[li].y - top
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (!getBit(data, (glyph * h + y) * srcStride, x)) continue
          setBit(fontData, (slot * height + oy + y) * stride, ox + x)
          pixels[(slot * height + oy + y) * width + ox + x] = pickers[li]((glyph * h + y) * w + x)
        }
      }
    })

    const baseIndex = code - baseStart
    const inBase = baseIndex >= 0 && baseIndex < baseCount
    const baseMeta = inBase ? base.glyphMeta.value?.[baseIndex] : null
    // A blank slot outside the codepage is not a glyph, and metadata would make it look like one
    if (!inked && !baseMeta && (code < rangeStart || code > rangeEnd)) {
      meta.push(null)
      continue
    }
    const useBase = inBase && (hasInk(base, baseIndex) || baseMeta || !inked)
    const adv = (advance === 'base' && useBase ? glyphAdvance(base, baseIndex) : Math.max(1, room)) || width
    if (adv !== width) monospace = false
    meta.push({ ...(baseMeta?.name ? { name: baseMeta.name } : {}), dwidth: [adv, 0] })
  }

  return {
    fontData, color: { pixels, palette, textColor }, width, height, baseline: -top,
    startChar: start, glyphMeta: monospace ? null : meta, skipped,
  }
}

/** Open the combined fonts as a new font, leaving the originals alone. */
export function createCombinedFont(base: FontInstance, layers: CombineLayer[], advance: CombineAdvance): FontInstance {
  const c = combineFonts(base, layers, advance)
  const name = base.fileName.value.replace(/(\.\w+)?$/, '-combined$1')
  const font = openFont(c.fontData, name, c.startChar, c.width, c.height, {
    color: c.color,
    glyphMeta: c.glyphMeta ?? undefined,
    spacing: c.glyphMeta ? 'proportional' : 'monospace',
    tracking: base.tracking.value,
    charset: base.charset.value,
    baseline: c.baseline,
    // Keep the shared baseline rather than detecting one from the merged shapes
    useCalcMissing: true,
  })
  // No file holds this yet, so ask before closing it
  font.savedSnapshot.value = new Uint8Array(c.fontData.length)
  font.savedColor.value = null
  markDirty(font)
  return font
}
