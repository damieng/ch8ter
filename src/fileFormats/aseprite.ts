// Aseprite sprites (.ase, .aseprite), read as a picture of their first frame.
// https://github.com/aseprite/aseprite/blob/main/docs/ase-file-specs.md

import type { PaletteColor } from '../fontColor'
import { inflate } from '../deflate'

export interface AsepriteSheet {
  width: number
  height: number
  /** RGBA, not premultiplied. */
  data: Uint8ClampedArray<ArrayBuffer>
  /** In the sprite's order, including entries that are not used. */
  palette: PaletteColor[]
  frames: number
  /** The sprite's grid, unless it is the one every new sprite gets. */
  grid: { width: number; height: number } | null
}

/** Pixels in the sprite's own color mode. */
interface Picture { width: number; height: number; pixels: Uint8Array }

interface Cel {
  x: number
  y: number
  opacity: number
  zIndex: number
  image?: Picture
  tiles?: { width: number; height: number; ids: DataView; idMask: number; flipX: number; flipY: number; swap: number }
}

interface Layer {
  name: string
  visible: boolean
  background: boolean
  reference: boolean
  group: boolean
  level: number
  blend: number
  opacity: number
  tileset: number
  order: number
  children: Layer[]
  cel?: Cel
}

interface Tileset { count: number; width: number; height: number; zeroIsEmpty: boolean; pixels: Uint8Array | null }

const BLEND_MODES = ['Normal', 'Multiply', 'Screen', 'Overlay', 'Darken', 'Lighten', 'Color Dodge', 'Color Burn',
  'Hard Light', 'Soft Light', 'Difference', 'Exclusion', 'Hue', 'Saturation', 'Color', 'Luminosity', 'Addition',
  'Subtract', 'Divide']
const MAX_PIXELS = 1 << 26
const NO_TILE = 0xffffffff

export function isAseprite(bytes: Uint8Array): boolean {
  return bytes.length >= 128 && bytes[4] === 0xe0 && bytes[5] === 0xa5
}

/** a × b / 255, rounded as Aseprite does. */
function scale(a: number, b: number) {
  const t = a * b + 128
  return ((t >> 8) + t) >> 8
}

/** Draw one pixel over another with Aseprite's rounding, so colors come out as they do there. */
function drawOver(out: Uint8ClampedArray, at: number, r: number, g: number, b: number, alpha: number, opacity: number) {
  const below = out[at + 3]
  if (alpha === 0) return
  const a = scale(alpha, opacity)
  if (below === 0) {
    out[at] = r
    out[at + 1] = g
    out[at + 2] = b
    out[at + 3] = a
    return
  }
  const total = a + below - scale(below, a)
  out[at] += Math.trunc((r - out[at]) * a / total)
  out[at + 1] += Math.trunc((g - out[at + 1]) * a / total)
  out[at + 2] += Math.trunc((b - out[at + 2]) * a / total)
  out[at + 3] = total
}

export async function readAseprite(bytes: Uint8Array): Promise<AsepriteSheet> {
  if (!isAseprite(bytes)) throw new Error('Not an Aseprite file')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let at = 0
  const u8 = () => view.getUint8(at++)
  const u16 = () => { at += 2; return view.getUint16(at - 2, true) }
  const s16 = () => { at += 2; return view.getInt16(at - 2, true) }
  const u32 = () => { at += 4; return view.getUint32(at - 4, true) }
  const text = () => {
    const length = u16()
    if (at + length > bytes.length) throw new RangeError()
    at += length
    return new TextDecoder().decode(bytes.subarray(at - length, at))
  }

  at = 6
  const frames = u16(), width = u16(), height = u16(), depth = u16(), flags = u32()
  if (![8, 16, 32].includes(depth)) throw new Error(`Unsupported Aseprite color depth: ${depth}`)
  if (!width || !height || width * height > MAX_PIXELS) throw new Error(`Unsupported Aseprite sprite size: ${width}×${height}`)
  const pixelBytes = depth / 8
  const transparent = view.getUint8(28)
  const compositeGroups = !!(flags & 2)

  async function unpack(from: number, to: number, size: number): Promise<Uint8Array> {
    if (size > MAX_PIXELS * 4) throw new Error('Aseprite image is too large')
    const pixels = await inflate(bytes.slice(from, to))
    if (pixels.length < size) throw new Error('Aseprite image data is incomplete')
    return pixels
  }

  const layers: Layer[] = []
  const tilesets = new Map<number, Tileset>()
  let palette: PaletteColor[] = []
  let newPalette = false

  function readOldPalette(max: number) {
    let index = 0
    for (let packets = u16(); packets > 0; packets--) {
      index += u8()
      for (let count = u8() || 256; count > 0; count--, index++) {
        const [r, g, b] = [u8(), u8(), u8()].map(v => Math.round(v * 255 / max))
        palette[index] = { rgba: ((r << 24) | (g << 16) | (b << 8) | 255) >>> 0 }
      }
    }
  }

  function readPalette() {
    const size = u32(), first = u32(), last = u32()
    at += 8
    if (!newPalette) palette = []
    newPalette = true
    for (let i = first; i <= last && i < size; i++) {
      const named = u16() & 1
      const rgba = view.getUint32(at)
      at += 4
      const name = named ? text() : ''
      palette[i] = name ? { rgba, name } : { rgba }
    }
  }

  function readLayer() {
    const bits = u16(), type = u16(), level = u16()
    at += 4
    const blend = u16(), opacity = u8()
    at += 3
    const name = text(), group = type === 1
    // Old files leave these fields unset, and they only sometimes count for groups
    layers.push({
      name, group, level, order: 0, children: [],
      visible: !!(bits & 1), background: !!(bits & 8), reference: !!(bits & 64),
      blend: group && !compositeGroups ? 0 : blend,
      opacity: group ? compositeGroups ? opacity : 255 : flags & 1 ? opacity : 255,
      tileset: type === 2 ? u32() : -1,
    })
  }

  async function readCel(end: number) {
    const layer = layers[u16()]
    const cel: Cel = { x: s16(), y: s16(), opacity: u8(), zIndex: 0 }
    const type = u16()
    cel.zIndex = s16()
    at += 5
    if (type === 0 || type === 2) {
      const w = u16(), h = u16(), size = w * h * pixelBytes
      if (type === 0 && at + size > end) throw new RangeError()
      cel.image = { width: w, height: h, pixels: type === 0 ? bytes.subarray(at, at + size) : await unpack(at, end, size) }
    } else if (type === 3) {
      const w = u16(), h = u16(), bits = u16()
      if (bits !== 32) throw new Error(`Unsupported Aseprite tilemap: ${bits} bits per tile`)
      const idMask = u32(), flipX = u32(), flipY = u32(), swap = u32()
      const tiles = await unpack(at + 10, end, w * h * 4)
      cel.tiles = { width: w, height: h, ids: new DataView(tiles.buffer, tiles.byteOffset), idMask, flipX, flipY, swap }
    }
    if (layer) layer.cel = cel
  }

  async function readTileset(end: number) {
    const id = u32(), bits = u32(), count = u32(), w = u16(), h = u16()
    at += 16
    text()
    if (bits & 1) at += 8
    if (bits & 2) at += 4
    tilesets.set(id, {
      count, width: w, height: h, zeroIsEmpty: !!(bits & 4),
      pixels: bits & 2 ? await unpack(at, end, w * h * count * pixelBytes) : null,
    })
  }

  try {
    // Layers, tilesets and the palette all come with the first frame
    at = 128 + 6
    const oldCount = u16()
    at += 4
    let chunks = u32() || oldCount
    for (let start = 128 + 16; chunks > 0; chunks--) {
      at = start
      const end = start + u32()
      const type = u16()
      if (end < start + 6 || end > bytes.length) throw new RangeError()
      if (type === 0x0004 && !newPalette) readOldPalette(255)
      else if (type === 0x0011 && !newPalette) readOldPalette(63)
      else if (type === 0x2019) readPalette()
      else if (type === 0x2004) readLayer()
      else if (type === 0x2005) await readCel(end)
      else if (type === 0x2023) await readTileset(end)
      start = end
    }
  } catch (e) {
    // A damaged zlib stream fails with a TypeError and reading past the end with a RangeError
    if (e instanceof RangeError || e instanceof TypeError) throw new Error('Aseprite file is damaged or incomplete')
    throw e
  }
  palette = Array.from(palette, entry => entry ?? { rgba: 0xff })

  const top: Layer[] = []
  const parents: Layer[] = []
  layers.forEach((layer, i) => {
    const siblings = parents[layer.level - 1]?.children ?? top
    // Groups drawn on their own number their layers separately
    layer.order = compositeGroups ? siblings.length : i
    siblings.push(layer)
    parents.length = layer.level
    if (layer.group) parents[layer.level] = layer
  })

  function draw(out: Uint8ClampedArray, layer: Layer, picture: Picture, x0: number, y0: number, opacity: number,
    source = (x: number, y: number) => y * picture.width + x, w = picture.width, h = picture.height) {
    const { pixels } = picture
    for (let y = Math.max(0, -y0); y < h && y0 + y < height; y++) {
      for (let x = Math.max(0, -x0); x < w && x0 + x < width; x++) {
        const from = source(x, y)
        if (from < 0) continue
        const p = from * pixelBytes
        const to = ((y0 + y) * width + x0 + x) * 4
        if (depth === 32) drawOver(out, to, pixels[p], pixels[p + 1], pixels[p + 2], pixels[p + 3], opacity)
        else if (depth === 16) drawOver(out, to, pixels[p], pixels[p], pixels[p], pixels[p + 1], opacity)
        else if (layer.background || pixels[p] !== transparent) {
          const rgba = palette[pixels[p]]?.rgba ?? 0xff
          drawOver(out, to, rgba >>> 24, (rgba >>> 16) & 255, (rgba >>> 8) & 255, layer.background ? 255 : rgba & 255, opacity)
        }
      }
    }
  }

  function drawTiles(out: Uint8ClampedArray, layer: Layer, cel: Cel, map: NonNullable<Cel['tiles']>, opacity: number) {
    const set = tilesets.get(layer.tileset)
    if (!set?.pixels) throw new Error(`Layer "${layer.name}" uses tiles from another file. Flatten it in Aseprite first.`)
    const { width: w, height: h } = set
    const picture = { width: w, height: h * set.count, pixels: set.pixels }
    for (let i = 0; i < map.width * map.height; i++) {
      const value = map.ids.getUint32(i * 4, true)
      const tile = (value & map.idMask) >>> 0
      if (value === NO_TILE || tile >= set.count || (set.zeroIsEmpty && tile === 0)) continue
      draw(out, layer, picture, cel.x + (i % map.width) * w, cel.y + Math.floor(i / map.width) * h, opacity, (x, y) => {
        let sx = value & map.flipX ? w - 1 - x : x
        let sy = value & map.flipY ? h - 1 - y : y
        if (value & map.swap) [sx, sy] = [sy, sx]
        return sx < w && sy < h ? (tile * h + sy) * w + sx : -1
      }, w, h)
    }
  }

  function render(list: Layer[]): Uint8ClampedArray<ArrayBuffer> {
    const out = new Uint8ClampedArray(width * height * 4)
    // Hidden groups hide what is in them. Other groups are transparent to the
    // order of layers unless the sprite asks for them to be drawn on their own.
    const visible = (layer: Layer): Layer[] => !layer.visible || layer.reference ? []
      : layer.group && !compositeGroups ? layer.children.flatMap(visible) : [layer]
    const z = (layer: Layer) => layer.cel?.zIndex ?? 0
    const items = list.flatMap(visible)
      .sort((a, b) => a.order + z(a) - b.order - z(b) || z(a) - z(b))
    for (const layer of items) {
      const { cel } = layer
      if (!layer.group && !cel) continue
      if (layer.blend) {
        throw new Error(`Layer "${layer.name}" uses the ${BLEND_MODES[layer.blend] ?? 'unknown'} blend mode. ` +
          'Set it to Normal, or flatten the sprite in Aseprite first.')
      }
      if (layer.group) {
        const data = render(layer.children)
        for (let i = 0; i < data.length; i += 4) drawOver(out, i, data[i], data[i + 1], data[i + 2], data[i + 3], layer.opacity)
      } else if (cel?.image) {
        draw(out, layer, cel.image, cel.x, cel.y, scale(cel.opacity, layer.opacity))
      } else if (cel?.tiles) {
        drawTiles(out, layer, cel, cel.tiles, scale(cel.opacity, layer.opacity))
      }
    }
    return out
  }

  const [gridX, gridY] = [view.getInt16(36, true), view.getInt16(38, true)]
  const grid = { width: view.getUint16(40, true), height: view.getUint16(42, true) }
  // Only a grid that someone chose and that fits the picture says anything about the glyphs
  const chosen = grid.width > 0 && grid.height > 0 && !(grid.width === 16 && grid.height === 16) &&
    gridX % grid.width === 0 && gridY % grid.height === 0 && width % grid.width === 0 && height % grid.height === 0
  return { width, height, data: render(top), palette, frames, grid: chosen ? grid : null }
}
