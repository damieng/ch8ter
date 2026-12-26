import { describe, expect, it } from 'vitest'
import { deflate } from '../deflate'
import { readAseprite } from './aseprite'
import { arrangeColors, extractColors, extractGlyphs } from './pngImport'

const u16 = (...n: number[]) => n.flatMap(v => [v & 255, (v >> 8) & 255])
const u32 = (...n: number[]) => n.flatMap(v => [v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24])
const text = (s: string) => { const b = [...new TextEncoder().encode(s)]; return [...u16(b.length), ...b] }
const chunk = (type: number, data: number[]) => [...u32(data.length + 6), ...u16(type), ...data]
const zlib = async (data: number[]) => [...await deflate(Uint8Array.from(data))]

interface LayerOptions { type?: number; flags?: number; level?: number; blend?: number; opacity?: number; tileset?: number }
const layer = (name: string, { type = 0, flags = 1, level = 0, blend = 0, opacity = 255, tileset = 0 }: LayerOptions = {}) =>
  chunk(0x2004, [...u16(flags, type, level, 0, 0, blend), opacity, 0, 0, 0, ...text(name), ...(type === 2 ? u32(tileset) : [])])
const cel = async (index: number, x: number, y: number, w: number, h: number, pixels: number[], { opacity = 255, z = 0 } = {}) =>
  chunk(0x2005, [...u16(index, x, y), opacity, ...u16(2, z), 0, 0, 0, 0, 0, ...u16(w, h), ...await zlib(pixels)])
const palette = (...colors: [number, string?][]) => chunk(0x2019, [...u32(colors.length, 0, colors.length - 1), ...Array(8).fill(0),
  ...colors.flatMap(([rgba, name]) => [...u16(name ? 1 : 0), rgba >>> 24, (rgba >>> 16) & 255, (rgba >>> 8) & 255, rgba & 255, ...(name ? text(name) : [])])])

interface SpriteOptions { depth?: number; flags?: number; transparent?: number; frames?: number; grid?: number[] }
function sprite(w: number, h: number, chunks: number[][], { depth = 8, flags = 1, transparent = 0, frames = 1, grid = [0, 0, 16, 16] }: SpriteOptions = {}) {
  const body = chunks.flat()
  const header = [...u32(144 + body.length), ...u16(0xa5e0, frames, w, h, depth), ...u32(flags), ...u16(100), ...u32(0, 0),
    transparent, 0, 0, 0, ...u16(0), 1, 1, ...u16(...grid)]
  return Uint8Array.from([...header, ...Array(128 - header.length).fill(0),
    ...u32(16 + body.length), ...u16(0xf1fa, chunks.length, 100, 0), ...u32(chunks.length), ...body])
}

/** Colors as RRGGBBAA, one string per row. */
async function read(bytes: Uint8Array) {
  const sheet = await readAseprite(bytes)
  const at = (i: number) => [...sheet.data.subarray(i * 4, i * 4 + 4)].map(v => v.toString(16).padStart(2, '0')).join('')
  return Array.from({ length: sheet.height }, (_, y) => Array.from({ length: sheet.width }, (_, x) => at(y * sheet.width + x)).join(' '))
}

const RED = 0xff0000ff, GREEN = 0x00ff00ff, BLUE = 0x0000ffff
const none = '00000000', red = 'ff0000ff', green = '00ff00ff', blue = '0000ffff'
const COLORS = palette([0], [RED], [GREEN], [BLUE])

describe('Aseprite sprites', () => {
  it('stacks visible layers of an indexed sprite and clips them to the canvas', async () => {
    expect(await read(sprite(3, 2, [
      COLORS, layer('Bottom'), layer('Hidden', { flags: 0 }), layer('Reference', { flags: 65 }), layer('Top'),
      await cel(0, 0, 0, 3, 2, [1, 1, 1, 1, 0, 1]),
      await cel(1, 0, 0, 1, 1, [2]),
      await cel(2, 0, 0, 1, 1, [2]),
      await cel(3, -1, 1, 3, 2, [3, 0, 3, 3, 3, 3]),
    ]))).toEqual([`${red} ${red} ${red}`, `${red} ${blue} ${red}`])
  })

  it('honors the transparent index, except on the background layer', async () => {
    const pixels = [0, 2]
    expect(await read(sprite(2, 1, [palette([RED], [GREEN], [BLUE]), layer('A'), await cel(0, 0, 0, 2, 1, pixels)], { transparent: 2 })))
      .toEqual([`${red} ${none}`])
    expect(await read(sprite(2, 1, [COLORS, layer('A', { flags: 9 }), await cel(0, 0, 0, 2, 1, pixels)]))).toEqual([`000000ff ${green}`])
  })

  it('reads RGBA and grayscale sprites and mixes opacity as Aseprite does', async () => {
    expect(await read(sprite(3, 1, [
      layer('A'), layer('B', { opacity: 128 }),
      await cel(0, 0, 0, 2, 1, [255, 0, 0, 255, 0, 0, 0, 0]),
      await cel(1, 0, 0, 3, 1, [0, 0, 255, 255, 0, 0, 255, 255, 0, 255, 0, 128], { opacity: 128 }),
    ], { depth: 32 }))).toEqual(['bf0040ff 0000ff40 00ff0020'])
    // Without the header flag a layer's opacity means nothing
    expect(await read(sprite(2, 1, [layer('A', { opacity: 0 }), await cel(0, 0, 0, 2, 1, [128, 255, 64, 100])], { depth: 16, flags: 0 })))
      .toEqual(['808080ff 40404064'])
  })

  it('hides what is in a hidden group and orders layers by z-index', async () => {
    const chunks = async (flags: number, z: number) => [
      COLORS, layer('Group', { type: 1, flags }), layer('Inside', { level: 1 }), layer('Above'),
      await cel(1, 0, 0, 2, 1, [1, 1], { z }), await cel(2, 0, 0, 1, 1, [2]),
    ]
    expect(await read(sprite(2, 1, await chunks(1, 0)))).toEqual([`${green} ${red}`])
    expect(await read(sprite(2, 1, await chunks(0, 0)))).toEqual([`${green} ${none}`])
    expect(await read(sprite(2, 1, await chunks(1, 1)))).toEqual([`${red} ${red}`])
  })

  it('fades a group as a whole when the sprite says groups have opacity', async () => {
    const chunks = [COLORS, layer('Group', { type: 1, opacity: 128 }), layer('A', { level: 1 }), layer('B', { level: 1 }),
      await cel(1, 0, 0, 1, 1, [1]), await cel(2, 0, 0, 1, 1, [2])]
    expect(await read(sprite(1, 1, chunks, { flags: 3 }))).toEqual(['00ff0080'])
    expect(await read(sprite(1, 1, chunks))).toEqual([green])
  })

  it('draws tilemaps, flips and all', async () => {
    const pixels = [0, 0, 0, 0, 1, 2, 3, 0]
    const tileset = async (flags = 6) => chunk(0x2023, [...u32(0, flags, 2), ...u16(2, 2, 1), ...Array(14).fill(0), ...text('T'),
      ...(flags & 1 ? u32(1, 0) : []), ...(flags & 2 ? u32(...[(await zlib(pixels)).length]) : []), ...(flags & 2 ? await zlib(pixels) : [])])
    const X = 0x80000000, Y = 0x40000000, D = 0x20000000
    const map = async (...tiles: number[]) => chunk(0x2005, [...u16(0, 0, 0), 255, ...u16(3, 0), 0, 0, 0, 0, 0,
      ...u16(tiles.length, 1, 32), ...u32(0x1fffffff, X, Y, D), ...Array(10).fill(0), ...await zlib(u32(...tiles))])
    const tiles = layer('Tiles', { type: 2 })
    expect(await read(sprite(10, 2, [COLORS, await tileset(), tiles, await map(1, 0, 1 + X, 1 + Y, 1 + D)]))).toEqual([
      `${red} ${green} ${none} ${none} ${green} ${red} ${blue} ${none} ${red} ${blue}`,
      `${blue} ${none} ${none} ${none} ${none} ${blue} ${red} ${green} ${green} ${none}`,
    ])
    await expect(read(sprite(2, 2, [COLORS, await tileset(1), tiles, await map(1)]))).rejects.toThrow('tiles from another file')
  })

  it('reads the old palette chunks only when there is no new one', async () => {
    const old = chunk(0x0004, [...u16(2), 1, 1, 255, 0, 0, 1, 1, 0, 0, 255])
    const older = chunk(0x0011, [...u16(1), 0, 2, 0, 0, 0, 63, 0, 0])
    const pixels = [layer('A'), await cel(0, 0, 0, 2, 1, [1, 3])]
    expect(await read(sprite(2, 1, [old, ...pixels]))).toEqual([`${red} ${blue}`])
    expect((await read(sprite(2, 1, [older, ...pixels])))[0]).toMatch(/^ff0000ff/)
    expect(await read(sprite(2, 1, [COLORS, old, ...pixels]))).toEqual([`${red} ${blue}`])
    expect(await read(sprite(2, 1, [old, palette([0], [GREEN], [0], [GREEN]), ...pixels]))).toEqual([`${green} ${green}`])
  })

  it('says why it cannot read a file', async () => {
    const good = sprite(2, 1, [COLORS, layer('Shade', { blend: 1 }), await cel(0, 0, 0, 2, 1, [1, 1])])
    await expect(readAseprite(good)).rejects.toThrow('Layer "Shade" uses the Multiply blend mode')
    // A hidden layer's blend mode doesn't matter
    expect(await read(sprite(1, 1, [COLORS, layer('Shade', { blend: 1, flags: 0 }), await cel(0, 0, 0, 1, 1, [1])]))).toEqual([none])
    await expect(readAseprite(Uint8Array.from(Array(200).fill(0)))).rejects.toThrow('Not an Aseprite file')
    for (const cut of [130, 150, good.length - 4]) await expect(readAseprite(good.slice(0, cut))).rejects.toThrow('damaged or incomplete')
    const torn = good.slice()
    torn.fill(255, torn.length - 8)
    await expect(readAseprite(torn)).rejects.toThrow('damaged or incomplete')
  })

  it('mentions a grid only when someone set one that fits', async () => {
    const grid = async (...grid: number[]) => (await readAseprite(sprite(32, 16, [COLORS], { grid }))).grid
    expect(await grid(0, 0, 16, 16)).toBeNull()
    expect(await grid(0, 0, 0, 0)).toBeNull()
    expect(await grid(0, 0, 8, 8)).toEqual({ width: 8, height: 8 })
    expect(await grid(3, 0, 8, 8)).toBeNull()
    expect(await grid(0, 0, 10, 8)).toBeNull()
  })

  it('imports with the palette order and names of the sprite', async () => {
    const sheet = await readAseprite(sprite(4, 2, [
      palette([0], [BLUE, 'Shade'], [GREEN], [RED, 'Ink']), layer('A'),
      await cel(0, 0, 0, 4, 2, [3, 3, 0, 0, 3, 1, 0, 0]),
    ], { frames: 3 }))
    expect(sheet.frames).toBe(3)
    const settings = { scale: 1, glyphWidth: 2, glyphHeight: 2, gapX: 0, gapY: 0, borderX: 0, borderY: 0 }
    const image = sheet as unknown as ImageData
    const colors = arrangeColors(extractColors(image, settings), sheet.palette)
    const { color, fontData } = extractGlyphs(image, settings, undefined, null, colors)
    expect(color!.palette).toEqual([{ rgba: 0 }, { rgba: BLUE, name: 'Shade' }, { rgba: RED, name: 'Ink' }])
    expect([...color!.pixels]).toEqual([2, 2, 2, 1, 0, 0, 0, 0])
    expect([...fontData]).toEqual([0xc0, 0xc0, 0, 0])
  })
})
