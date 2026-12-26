// Color outlines: the COLR, CPAL and SVG tables, and how the pixels of a color
// font are divided into the stacked shapes those tables describe.

import { bpr, getBit, setBit } from '../bitUtils'
import { type FontColor, inkIndex, isFullText, paletteSets } from '../fontColor'
import { BinaryWriter } from './ttfUtils'

/** COLR's palette index for "whatever color the text is". */
export const TEXT_COLOR = 0xffff

export interface ColorLayer {
  /** Palette entry the layer is drawn in. */
  index: number
  /** The layer's pixels, packed like any other glyph. */
  ink: Uint8Array
  /** The plain glyph can stand in for the layer, because it has the same pixels. */
  whole: boolean
}

/** Drawn in the text color, but not fully. */
export function isShade(color: FontColor, index: number): boolean {
  return !!color.palette[index].text && !isFullText(color.palette[index])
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
 * harmless at the very bottom and beneath anything but itself.
 */
export function colorLayers(font: { fontData: Uint8Array; glyphWidth: number; glyphHeight: number },
  color: FontColor, glyph: number): ColorLayer[] {
  const { fontData, glyphWidth: w, glyphHeight: h } = font
  const stride = bpr(w)
  const indices = Uint8Array.from({ length: w * h }, (_, i) =>
    getBit(fontData, (glyph * h + Math.floor(i / w)) * stride, i % w) ? inkIndex(color, glyph * w * h + i) : 0)
  const total = indices.reduce((n, index) => n + (index ? 1 : 0), 0)
  const isText = (index: number) => isFullText(color.palette[index])
  const used = [...new Set(indices)].filter(index => index)
    .sort((a, b) => Number(isText(b)) - Number(isText(a)) || a - b)
  if (used.every(isText)) return []

  // The same shapes serve every palette
  const opaque = used.filter(index => paletteSets(color).every(set => (set.colors[index].rgba & 255) === 255))
  const translucent = used.filter(index => !opaque.includes(index))
  return [
    ...opaque.map((index, i) => ({ index, under: new Set(opaque.slice(i).filter(other => other === index || !isText(other))) })),
    ...translucent.map(index => ({ index, under: new Set([index]) })),
  ].map(({ index, under }) => {
    const { ink, size } = spread(indices, w, h, index, under)
    // Firefox draws a version 1 glyph that contains itself in the wrong color
    return { index, ink, whole: size === total && !isShade(color, index) }
  })
}

export interface ColorGlyph {
  glyphId: number
  layers: { glyphId: number; index: number }[]
}

/**
 * `glyphs` must be in glyph order. Layers name entries of the font's own palette.
 *
 * Version 0 of the table can't make the text color translucent. Glyphs that need
 * it are described again in version 1's form, and apps that only know version 0
 * draw those shades in their own color.
 */
export function buildColr(glyphs: ColorGlyph[], color: FontColor): Uint8Array {
  const shaded = glyphs.filter(g => g.layers.some(layer => isShade(color, layer.index)))
  const layers = glyphs.flatMap(g => g.layers)
  if (layers.length > 65535) throw new Error('Too many color layers for outline export')
  const headerSize = shaded.length ? 34 : 14
  const layerStart = headerSize + glyphs.length * 6
  const paintStart = layerStart + layers.length * 4
  const paints = shaded.length ? buildPaints(shaded, color) : null
  const w = new BinaryWriter(paintStart + (paints ? paints.bytes.length : 0))
  w.u16(paints ? 1 : 0) // version
  w.u16(glyphs.length)
  w.u32(headerSize)
  w.u32(layerStart)
  w.u16(layers.length)
  if (paints) {
    w.u32(paintStart) // base glyph list
    w.u32(paintStart + paints.layerList)
    w.u32(0) // no clip boxes
    w.u32(0) // no variations
    w.u32(0)
  }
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
    w.u16(isFullText(color.palette[layer.index]) ? TEXT_COLOR : layer.index - 1)
  }
  if (paints) for (const byte of paints.bytes) w.u8(byte)
  return w.bytes()
}

/** COLR version 1's base glyph list, followed at `layerList` by the layers those glyphs stack. */
function buildPaints(glyphs: ColorGlyph[], color: FontColor): { bytes: Uint8Array; layerList: number } {
  const layers = glyphs.flatMap(g => g.layers)
  const colors = [...new Set(layers.map(layer => layer.index))]
  const glyphPaints = 4 + glyphs.length * 6
  const layerList = glyphPaints + glyphs.length * 6
  const layerPaints = 4 + layers.length * 4 // counted from the layer list
  const fills = layerPaints + layers.length * 6
  const w = new BinaryWriter(layerList + fills + colors.length * 5)

  w.u32(glyphs.length)
  glyphs.forEach((g, i) => {
    w.u16(g.glyphId)
    w.u32(glyphPaints + i * 6)
  })
  let first = 0
  for (const g of glyphs) {
    w.u8(1) // PaintColrLayers
    w.u8(g.layers.length)
    w.u32(first)
    first += g.layers.length
  }

  w.u32(layers.length)
  layers.forEach((_, i) => w.u32(layerPaints + i * 6))
  layers.forEach((layer, i) => {
    const fill = fills + colors.indexOf(layer.index) * 5 - (layerPaints + i * 6)
    w.u8(10) // PaintGlyph
    w.u8(fill >>> 16)
    w.u16(fill & 0xffff)
    w.u16(layer.glyphId)
  })
  for (const index of colors) {
    const { rgba, text } = color.palette[index]
    w.u8(2) // PaintSolid
    w.u16(text ? TEXT_COLOR : index - 1)
    // As a fraction of 2^14. CPAL already holds the opacity of other colors.
    w.u16(text ? Math.round((rgba & 255) * 0x4000 / 255) : 0x4000)
  }
  return { bytes: w.bytes(), layerList }
}

/**
 * The same layers as SVG drawings, for apps that ignore COLR. Each glyph has a
 * document of its own, uncompressed and limited to paths with plain colors,
 * because apps support less than the specification allows.
 *
 * The specification's way to follow the text color is currentColor, but Firefox
 * draws that black and needs the older context-fill. Apps that don't know
 * context-fill ignore it and inherit currentColor from the group. Firefox also
 * ignores fill-opacity on context-fill, but not opacity.
 * `contours` gives the outline of each glyph in font coordinates.
 */
export function buildSvg(glyphs: ColorGlyph[], color: FontColor,
  contours: (glyphId: number) => { x: number; y: number }[][]): Uint8Array {
  function path({ glyphId, index }: ColorGlyph['layers'][number]) {
    const { rgba, text } = color.palette[index]
    const alpha = rgba & 255
    const fill = text ? 'context-fill' : '#' + (rgba >>> 8).toString(16).padStart(6, '0')
    const opacity = alpha === 255 ? '' : ` ${text ? 'opacity' : 'fill-opacity'}="${+(alpha / 255).toFixed(4)}"`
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
    const text = g.layers.some(layer => color.palette[layer.index].text) ? ' fill="currentColor"' : ''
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

/** The palettes, with the default first. Only version 1 can say which background they suit. */
export function buildCpal(color: FontColor): Uint8Array {
  const sets = paletteSets(color)
  const typed = sets.some(set => set.light || set.dark)
  const entries = color.palette.length - 1
  const header = 12 + sets.length * 2 + (typed ? 12 : 0)
  const colorStart = header + (typed ? sets.length * 4 : 0)
  const w = new BinaryWriter(colorStart + sets.length * entries * 4)
  w.u16(typed ? 1 : 0) // version
  w.u16(entries)
  w.u16(sets.length)
  w.u16(sets.length * entries)
  w.u32(colorStart)
  sets.forEach((_, i) => w.u16(i * entries)) // first color of each palette
  if (typed) {
    w.u32(header) // palette types
    w.u32(0) // no palette names
    w.u32(0) // no color names
    for (const { light, dark } of sets) w.u32((light ? 1 : 0) | (dark ? 2 : 0))
  }
  for (const { rgba } of sets.flatMap(set => set.colors.slice(1))) {
    w.u8(rgba >>> 8) // blue, green, red, alpha
    w.u8(rgba >>> 16)
    w.u8(rgba >>> 24)
    w.u8(rgba)
  }
  return w.bytes()
}
