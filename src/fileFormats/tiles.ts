// Game Boy and NES tiles: 8×8 pixels in 16 bytes, two bits for each pixel.
// The files are bare tiles, with no colors, sizes or characters.

import { bpr, getBit, setBit } from '../bitUtils'
import type { FontWriteData } from '../fontSave'
import { type FontColor, TRANSPARENT, inkIndex } from '../fontColor'

export type TileLayout = 'gb' | 'nes'

export const TILE_NAMES: Record<TileLayout, string> = { gb: 'Game Boy Tiles', nes: 'NES Tiles' }

const TILE_BYTES = 16
/** The value of plain ink. The Game Boy starts with it black, and 0 white. */
const FULL = 3

/** Where a tile keeps one bit plane of a row: side by side on the Game Boy, 8 bytes apart on the NES. */
function planeByte(layout: TileLayout, row: number, plane: number): number {
  return layout === 'gb' ? row * 2 + plane : row + plane * 8
}

/** How the tiles of a larger glyph follow each other. */
export interface TileGrid {
  wide: number
  high: number
  /** Down each column in turn, rather than along each row. */
  byColumn?: boolean
}

export function glyphTileBytes({ wide, high }: TileGrid): number {
  return wide * high * TILE_BYTES
}

/** Visit every pixel row of every tile, with where it goes in the glyphs. */
function eachTileRow(glyphs: number, { wide, high, byColumn }: TileGrid, visit: (tile: number, row: number, line: number, x: number) => void) {
  for (let tile = 0; tile < glyphs * wide * high; tile++) {
    const glyph = Math.floor(tile / (wide * high))
    const place = tile % (wide * high)
    const column = byColumn ? Math.floor(place / high) : place % wide
    const down = byColumn ? place % high : Math.floor(place / wide)
    for (let row = 0; row < 8; row++) visit(tile, row, (glyph * high + down) * 8 + row, column * 8)
  }
}

export interface TileFont {
  fontData: Uint8Array
  /** Absent when all ink is plain. */
  color?: FontColor
  glyphWidth: number
  glyphHeight: number
  glyphCount: number
}

/**
 * Read as many whole glyphs as the data holds. A console chooses the colors
 * when it draws, so values become the text color at a third, two thirds and full.
 */
export function readTiles(data: Uint8Array, layout: TileLayout, grid: TileGrid = { wide: 1, high: 1 }, invert = false): TileFont {
  const glyphCount = Math.floor(data.length / glyphTileBytes(grid))
  const width = grid.wide * 8
  const height = grid.high * 8
  const fontData = new Uint8Array(glyphCount * height * grid.wide)
  const pixels = new Uint8Array(glyphCount * height * width)
  let shaded = false
  eachTileRow(glyphCount, grid, (tile, row, line, left) => {
    const [low, high] = [0, 1].map(plane => data[tile * TILE_BYTES + planeByte(layout, row, plane)] ^ (invert ? 255 : 0))
    fontData[line * grid.wide + left / 8] = low | high
    shaded ||= low !== high
    for (let x = 0; x < 8; x++) pixels[line * width + left + x] = (low >> (7 - x) & 1) | (high >> (7 - x) & 1) << 1
  })
  const palette = [TRANSPARENT, ...[1, 2, FULL].map(value => ({ rgba: value * 85, text: true }))]
  return { fontData, color: shaded ? { pixels, palette } : undefined, glyphWidth: width, glyphHeight: height, glyphCount }
}

/** The palette entries that a font's pixels use, in order. */
function usedEntries(color: FontColor): number[] {
  const used = new Set(color.pixels)
  used.delete(0)
  return [...used].sort((a, b) => a - b)
}

/** Whether tiles opened again would look the same: they keep a color's number, but not the color. */
export function keepsTileColors(color: FontColor): boolean {
  return usedEntries(color).every(i => i <= FULL && color.palette[i]?.text && (color.palette[i].rgba & 255) === i * 85)
}

/** Write a font of any size as tiles, left to right and then down. Cells are padded to whole tiles. */
export function writeTiles(font: FontWriteData, layout: TileLayout): Uint8Array {
  const { fontData, glyphWidth: w, glyphHeight: h, glyphCount, color } = font
  const used = color ? usedEntries(color) : []
  if (used.length > FULL) {
    throw new Error(`${TILE_NAMES[layout]} hold 3 colors besides the background, and this font uses ${used.length}. Merge some of its colors first.`)
  }
  // Palette numbers are kept where they fit, as the program that uses the tiles relies on them
  const renumber = used.some(i => i > FULL)
  const value = (pixel: number) => {
    if (!color) return FULL
    const index = inkIndex(color, pixel)
    return renumber ? used.indexOf(index) + 1 : index
  }
  const grid = { wide: bpr(w), high: Math.ceil(h / 8) }
  const out = new Uint8Array(glyphCount * glyphTileBytes(grid))
  const stride = bpr(w)
  eachTileRow(glyphCount, grid, (tile, row, line, left) => {
    const glyph = Math.floor(line / (grid.high * 8))
    const y = line % (grid.high * 8)
    if (y >= h) return
    for (let x = 0; x < 8 && left + x < w; x++) {
      const source = glyph * h + y
      if (!getBit(fontData, source * stride, left + x)) continue
      const v = value(source * w + left + x)
      for (const plane of [0, 1]) if (v >> plane & 1) setBit(out, tile * TILE_BYTES + planeByte(layout, row, plane), x)
    }
  })
  return out
}

/** A font too small for every character usually leaves out the control codes. */
export function tileStartChar(glyphs: number): number {
  return glyphs <= 96 ? 32 : 0
}

export interface TileFile {
  layout: TileLayout
  /** Bytes before the first tile. */
  skip: number
  /** Tiles worth opening at first. */
  tiles: number
}

/** Where a NES ROM keeps its tiles. Null for a file without the iNES header. */
function nesTiles(data: Uint8Array): { skip: number; bytes: number } | null {
  if (data.length < 16 || String.fromCharCode(...data.subarray(0, 4)) !== 'NES\x1a') return null
  // NES 2.0 has more bits for the sizes
  const more = (data[7] & 0x0c) === 0x08 ? data[9] : 0
  const skip = 16 + (data[6] & 4 ? 512 : 0) + (data[4] + (more & 15) * 256) * 16384
  const bytes = (data[5] + (more >> 4) * 256) * 8192
  // Without tiles of its own, a game copies them out of its program
  return bytes && skip < data.length ? { skip, bytes: Math.min(bytes, data.length - skip) } : { skip: 16, bytes: data.length - 16 }
}

/** Recognise tiles and the ROMs that hold them, by name and header. */
export function detectTiles(name: string, data: Uint8Array): TileFile | null {
  const extension = name.toLowerCase().match(/\.\w+$/)?.[0]
  if (extension === '.gb' || extension === '.gbc') return { layout: 'gb', skip: 0, tiles: 96 }
  if (extension === '.nes') {
    const rom = nesTiles(data)
    return rom && { layout: 'nes', skip: rom.skip, tiles: Math.min(256, Math.floor(rom.bytes / TILE_BYTES)) }
  }
  // Borland's stroked fonts are also named .chr
  const isBorland = data[0] === 0x50 && data[1] === 0x4b && data[2] === 8 && data[3] === 8
  if (extension !== '.2bpp' && (extension !== '.chr' || isBorland)) return null
  return { layout: extension === '.chr' ? 'nes' : 'gb', skip: 0, tiles: Math.floor(data.length / TILE_BYTES) }
}
