// Font variant generators — create new fonts derived from an existing one.

import { getBit, bpr as calcBpr, glyphByteSize } from './bitUtils'
import { type PixelMap, mapFrom, mapIndices, mapInk, shearMap } from './glyphTransforms'
import { isFixedWidth } from './unicodeRanges'
import { cpToUnicode } from './charsets'
import { type FontColor, matchInk } from './fontColor'
import { starterPalette } from './palette'
import { type FontInstance, openFont, glyphCount, bytesPerGlyph, markDirty } from './store'
import type { OpenFontSpec } from './store'
import type { GlyphMeta } from './fileFormats/bdfParser'

const NOWHERE: [number, number] = [-1, 0]

/** One glyph's ink, reading as blank outside the cell. */
interface Glyph {
  ink: Uint8Array
  isSet: (x: number, y: number) => boolean
  /** First and last inked columns, or null for a blank glyph. */
  bounds: { left: number; right: number } | null
}

function readGlyph(ink: Uint8Array, w: number, h: number): Glyph {
  const stride = calcBpr(w)
  const isSet = (x: number, y: number) => x >= 0 && x < w && y >= 0 && y < h && getBit(ink, y * stride, x)
  let left = w, right = -1
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (isSet(x, y)) {
        left = Math.min(left, x)
        right = Math.max(right, x)
      }
  return { ink, isSet, bounds: right < 0 ? null : { left, right } }
}

/**
 * Open a new font whose glyphs take each pixel from somewhere in the source
 * glyph, so that a pixel brings its color along. `map` gives cells `width` wide.
 */
function openVariant(
  font: FontInstance, suffix: string, width: number, map: (glyph: Glyph, index: number) => PixelMap, spec: OpenFontSpec = {},
) {
  const w = font.glyphWidth.value
  const h = font.glyphHeight.value
  const bpg = bytesPerGlyph(font)
  const count = glyphCount(font)
  const source = font.color.value
  const data = new Uint8Array(count * glyphByteSize(width, h))
  const pixels = new Uint8Array(source ? count * h * width : 0)
  for (let g = 0; g < count; g++) {
    const ink = font.fontData.value.subarray(g * bpg, (g + 1) * bpg)
    const from = map(readGlyph(ink, w, h), g)
    data.set(mapInk(from, ink, w), g * glyphByteSize(width, h))
    if (source) pixels.set(mapIndices(from, source.pixels.subarray(g * w * h, (g + 1) * w * h)), g * h * width)
  }
  openFont(data, font.fileName.value.replace(/(\.\w+)$/, `-${suffix}$1`), font.startChar.value, width, h, {
    charset: font.charset.value,
    color: source && { ...source, pixels },
    // Rows stay where they were, but detection could take an outline or a shadow for the baseline
    baseline: font.baseline.value,
    useCalcMissing: true,
    ...spec,
  })
}

/**
 * Open a copy of a font in other colors, which can also have other ink. It
 * keeps the cell, metrics and glyph slots, and asks before closing unsaved.
 */
export function openRecolored(font: FontInstance, suffix: string, color: FontColor | null, ink = font.fontData.value.slice()): FontInstance {
  const copy = openFont(ink, font.fileName.value.replace(/(\.\w+)?$/, `-${suffix}$1`), font.startChar.value, font.glyphWidth.value, font.glyphHeight.value, {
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
  copy.savedSnapshot.value = new Uint8Array(ink.length)
  copy.savedColor.value = null
  markDirty(copy)
  return copy
}

/** Color variant of a mono font. Its ink stays in the text color until it is painted. */
export function createColorVariant(font: FontInstance) {
  openRecolored(font, 'color', matchInk({ palette: starterPalette(), pixels: new Uint8Array(0) }, font.fontData.value,
    font.glyphWidth.value, font.glyphHeight.value, glyphCount(font)))
}

/** Mono variant of a color font, with ink wherever that has any color. */
export function createMonochromeVariant(font: FontInstance) {
  openRecolored(font, 'mono', null)
}

// Create bold variant — each pixel also fills its right neighbour
export function createBoldVariant(font: FontInstance) {
  const w = font.glyphWidth.value
  const h = font.glyphHeight.value
  openVariant(font, 'bold', w, ({ isSet, bounds }) => {
    // Make room on the right when there is space to spare on the left
    const shift = bounds && bounds.right === w - 1 && bounds.left > 0 ? 1 : 0
    return mapFrom(w, h, w, (x, y) => [isSet(x + shift, y) ? x + shift : x + shift - 1, y])
  })
}

// Outline variant — the blank pixels bordering the original shape, in the color they touch
export function createOutlineVariant(font: FontInstance) {
  const w = font.glyphWidth.value
  const h = font.glyphHeight.value
  openVariant(font, 'outline', w, ({ isSet }) => mapFrom(w, h, w, (x, y) => {
    if (isSet(x, y)) return NOWHERE
    const neighbours: [number, number][] = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]
    return neighbours.find(([nx, ny]) => isSet(nx, ny)) ?? NOWHERE
  }))
}

export function createObliqueVariant(font: FontInstance, angleDegrees: number) {
  const w = font.glyphWidth.value
  const h = font.glyphHeight.value
  openVariant(font, 'oblique', w, ({ ink }) => shearMap(ink, angleDegrees, w, h))
}

// Proportional variant — shift each non-fixed-width glyph left to the pixel edge,
// set advance = tight pixel width + 1px gap. Fixed-width glyphs keep full cell advance.
export function createProportionalVariant(font: FontInstance) {
  const w = font.glyphWidth.value
  const h = font.glyphHeight.value
  const glyphMeta: (GlyphMeta | null)[] = []
  openVariant(font, 'proportional', w, ({ bounds }, g) => {
    // isFixedWidth tests Unicode codepoints; the glyph slot is a byte offset
    // into the font's codepage, so map it through that codepage first
    const unicode = cpToUnicode(font.startChar.value + g, font.charset.value)
    const fixed = isFixedWidth(unicode.codePointAt(0)!)
    const advance = fixed ? w
      : bounds ? bounds.right - bounds.left + 2
      : Math.max(1, Math.round(w / 2)) // Empty glyph (space etc.) — use half cell width
    glyphMeta.push({ dwidth: [advance, 0] })
    const left = fixed || !bounds ? 0 : bounds.left
    return mapFrom(w, h, w, (x, y) => [x + left, y])
  }, { glyphMeta, spacing: 'proportional' })
}

// Monospace variant — places each glyph's pixels into a fixed-width cell using the chosen anchor.
export function createMonospaceVariant(
  font: FontInstance,
  newW: number,
  anchorX: 'left' | 'center' | 'right',
) {
  const w = font.glyphWidth.value
  const h = font.glyphHeight.value
  openVariant(font, 'monospace', newW, ({ bounds }) => {
    const { left, right } = bounds ?? { left: 0, right: 0 }
    const spare = newW - (right - left + 1)
    const dx = anchorX === 'left' ? 0 : anchorX === 'right' ? spare : Math.floor(spare / 2)
    return mapFrom(newW, h, w, (x, y) => [x - dx + left, y])
  })
}
