// Color outlines: the COLR (version 0), CPAL and SVG tables, and how the pixels
// of a color font are divided into the stacked shapes those tables describe.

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

/**
 * The same layers as SVG drawings, for apps that ignore COLR. Each glyph has a
 * document of its own, uncompressed and limited to paths with plain colors,
 * because apps support less than the specification allows.
 *
 * The specification's way to follow the text color is currentColor, but Firefox
 * draws that black and needs the older context-fill. Apps that don't know
 * context-fill ignore it and inherit currentColor from the group.
 * `contours` gives the outline of each glyph in font coordinates.
 */
export function buildSvg(glyphs: ColorGlyph[], color: FontColor,
  contours: (glyphId: number) => { x: number; y: number }[][]): Uint8Array {
  function path({ glyphId, index }: ColorGlyph['layers'][number]) {
    const { rgba } = color.palette[index]
    const text = index === color.textColor
    const alpha = rgba & 255
    const fill = text ? 'context-fill' : '#' + (rgba >>> 8).toString(16).padStart(6, '0')
    const opacity = text || alpha === 255 ? '' : ` fill-opacity="${+(alpha / 255).toFixed(4)}"`
    // Every edge is horizontal or vertical. SVG measures y downward from the baseline.
    const d = contours(glyphId).map(points => points.map((p, i) => {
      if (!i) return `M${p.x} ${0 - p.y}`
      const dx = p.x - points[i - 1].x
      return dx ? `h${dx}` : `v${points[i - 1].y - p.y}`
    }).join('') + 'z').join('')
    return `<path fill="${fill}"${opacity} d="${d}"/>`
  }
  const encoder = new TextEncoder()
  const documents = glyphs.map(g => {
    const text = g.layers.some(layer => layer.index === color.textColor) ? ' fill="currentColor"' : ''
    return encoder.encode(
      `<svg xmlns="http://www.w3.org/2000/svg"><g id="glyph${g.glyphId}"${text}>${g.layers.map(path).join('')}</g></svg>`)
  })
  const listSize = 2 + glyphs.length * 12
  const header = new BinaryWriter(10 + listSize)
  header.u16(0) // version
  header.u32(10) // document list
  header.u32(0) // reserved
  header.u16(glyphs.length)
  let offset = listSize // counted from the start of the list
  glyphs.forEach((g, i) => {
    header.u16(g.glyphId)
    header.u16(g.glyphId)
    header.u32(offset)
    header.u32(documents[i].length)
    offset += documents[i].length
  })
  const table = new Uint8Array(10 + offset)
  table.set(header.bytes())
  let at = 10 + listSize
  for (const document of documents) {
    table.set(document, at)
    at += document.length
  }
  return table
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
