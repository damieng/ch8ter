// Color outlines: the COLR (version 0) and CPAL tables, and how the pixels of a
// color font are divided into the stacked glyphs those tables describe.

import { bpr, getBit, setBit } from '../bitUtils'
import { type FontColor, inkIndex } from '../fontColor'
import { BinaryWriter } from './ttfUtils'

/** COLR's palette index for "whatever color the text is". */
const TEXT_COLOR = 0xffff

export interface ColorLayer {
  /** Palette entry the layer is drawn in. */
  index: number
  /** The layer's pixels, packed like any other glyph. */
  ink: Uint8Array
  /** The layer covers every inked pixel, so the plain glyph can stand in for it. */
  whole: boolean
}

/** Pixels reachable from a pixel of `index` through pixels of the `under` colors. */
function spread(indices: Uint8Array, w: number, h: number, index: number, under: Set<number>) {
  const ink = new Uint8Array(bpr(w) * h)
  const pending: number[] = []
  let size = 0
  function visit(x: number, y: number) {
    if (x < 0 || y < 0 || x >= w || y >= h || !under.has(indices[y * w + x]) || getBit(ink, y * bpr(w), x)) return
    setBit(ink, y * bpr(w), x)
    pending.push(y * w + x)
    size++
  }
  indices.forEach((value, i) => {
    if (value !== index) return
    visit(i % w, Math.floor(i / w))
    while (pending.length) {
      const p = pending.pop()!
      const x = p % w, y = Math.floor(p / w)
      visit(x - 1, y)
      visit(x + 1, y)
      visit(x, y - 1)
      visit(x, y + 1)
    }
  })
  return { ink, size }
}

/**
 * Divide one glyph into layers, bottom first. A glyph that is entirely in the
 * text color, or empty, needs none.
 *
 * Shapes that merely touch show a hairline of background between them at sizes
 * where pixels are smoothed. Each opaque layer therefore continues beneath the
 * later layers it touches. Translucent colors would show what is beneath them,
 * so they are cut out exactly. The text color may be translucent too, which is
 * harmless at the very bottom.
 */
export function colorLayers(font: { fontData: Uint8Array; glyphWidth: number; glyphHeight: number },
  color: FontColor, glyph: number): ColorLayer[] {
  const { fontData, glyphWidth: w, glyphHeight: h } = font
  const stride = bpr(w)
  const indices = Uint8Array.from({ length: w * h }, (_, i) =>
    getBit(fontData, (glyph * h + Math.floor(i / w)) * stride, i % w) ? inkIndex(color, glyph * w * h + i) : 0)
  const total = indices.reduce((n, index) => n + (index ? 1 : 0), 0)
  const text = color.textColor
  const used = [...new Set(indices)].filter(index => index)
    .sort((a, b) => Number(b === text) - Number(a === text) || a - b)
  if (used.every(index => index === text)) return []

  const opaque = used.filter(index => index === text || (color.palette[index].rgba & 255) === 255)
  const translucent = used.filter(index => !opaque.includes(index))
  return [
    ...opaque.map((index, i) => ({ index, under: new Set(opaque.slice(i)) })),
    ...translucent.map(index => ({ index, under: new Set([index]) })),
  ].map(({ index, under }) => {
    const { ink, size } = spread(indices, w, h, index, under)
    return { index, ink, whole: size === total }
  })
}

export interface ColorGlyph {
  glyphId: number
  layers: { glyphId: number; index: number }[]
}

/** `glyphs` must be in glyph order. Layers name entries of the font's own palette. */
export function buildColr(glyphs: ColorGlyph[], color: FontColor): Uint8Array {
  const layers = glyphs.flatMap(g => g.layers)
  if (layers.length > 65535) throw new Error('Too many color layers for outline export')
  const layerStart = 14 + glyphs.length * 6
  const w = new BinaryWriter(layerStart + layers.length * 4)
  w.u16(0) // version
  w.u16(glyphs.length)
  w.u32(14)
  w.u32(layerStart)
  w.u16(layers.length)
  let first = 0
  for (const g of glyphs) {
    w.u16(g.glyphId)
    w.u16(first)
    w.u16(g.layers.length)
    first += g.layers.length
  }
  for (const layer of layers) {
    w.u16(layer.glyphId)
    // CPAL leaves out the transparent entry, so its entries are one lower.
    w.u16(layer.index === color.textColor ? TEXT_COLOR : layer.index - 1)
  }
  return w.bytes()
}

export function buildCpal(color: FontColor): Uint8Array {
  const entries = color.palette.slice(1)
  const w = new BinaryWriter(14 + entries.length * 4)
  w.u16(0) // version
  w.u16(entries.length)
  w.u16(1) // one palette
  w.u16(entries.length)
  w.u32(14)
  w.u16(0) // the palette starts at the first color
  for (const { rgba } of entries) {
    w.u8(rgba >>> 8) // blue, green, red, alpha
    w.u8(rgba >>> 16)
    w.u8(rgba >>> 24)
    w.u8(rgba)
  }
  return w.bytes()
}
