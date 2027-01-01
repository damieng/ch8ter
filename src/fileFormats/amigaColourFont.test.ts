import { describe, it, expect } from 'vitest'
import { loadFontFile } from '../fontLoad'
import { describeOpenedFile } from '../openFile'
import { saveFontFile } from '../fontSave'
import { openArchive } from '../containers/archive'
import { fileKind } from '../fileTypes'
import { writeAmigaFont, writeAmigaFontIndex } from './amigaFontWriter'
import { parseAmigaFont } from './amigaFontParser'
import { fontToConversionData, createFont } from '../store'
import type { FontColor } from '../fontColor'

const HEIGHT = 2
const MODULO = 2

interface Options {
  name?: string
  colour?: boolean
  /** 0x0RGB values. Without them the font has no colour table. */
  table?: number[]
  flags?: number
  depth?: number
  fg?: number
  range?: [number, number]
  pick?: number
  onOff?: number
}

/** An Amiga font of 'A' and 'B', 8 pixels wide, from one bitmap per plane. */
function amigaFont(planes: number[][], options: Options = {}): ArrayBuffer {
  const { name = '', colour = true, table, flags = 1, depth = planes.length, fg = 0xFF, range = [0, 0xFF], pick = 0xFF, onOff = 0 } = options
  const TF = 58
  const bitmaps = TF + 96
  const loc = bitmaps + planes.length * HEIGHT * MODULO
  const header = loc + 12
  const data = new Uint8Array(Math.ceil((header + 8 + (table?.length ?? 0) * 2) / 4) * 4)
  const view = new DataView(data.buffer)
  view.setUint32(0, 0x70FF4E75)
  view.setUint16(18, 0x0F80)
  data.set(new TextEncoder().encode(name).slice(0, 32), 26)
  view.setUint16(TF + 20, HEIGHT)
  data[TF + 22] = colour ? 0x40 : 0
  view.setUint16(TF + 24, 8)
  view.setUint16(TF + 26, 1)
  data[TF + 32] = 65
  data[TF + 33] = 66
  view.setUint32(TF + 34, bitmaps)
  view.setUint16(TF + 38, MODULO)
  view.setUint32(TF + 40, loc)
  if (colour) {
    view.setUint16(TF + 52, flags)
    data.set([depth, fg, ...range, pick, onOff], TF + 54)
  }
  if (table) {
    view.setUint32(TF + 60, header)
    view.setUint16(header + 2, table.length)
    view.setUint32(header + 4, header + 8)
    table.forEach((rgb, i) => view.setUint16(header + 8 + i * 2, rgb))
  }
  planes.forEach((bytes, i) => {
    view.setUint32(TF + 64 + i * 4, bitmaps + i * HEIGHT * MODULO)
    data.set(bytes, bitmaps + i * HEIGHT * MODULO)
  })
  for (let i = 0; i < 3; i++) {
    view.setUint16(loc + i * 4, i < 2 ? i * 8 : 0)
    view.setUint16(loc + i * 4 + 2, i < 2 ? 8 : 0)
  }

  const words = data.length / 4
  const hunk = [0x3F3, 0, 1, 0, 0, words, 0x3E9, words]
  const file = new DataView(new ArrayBuffer(hunk.length * 4 + data.length + 4))
  hunk.forEach((value, i) => file.setUint32(i * 4, value))
  new Uint8Array(file.buffer).set(data, hunk.length * 4)
  file.setUint32(file.byteLength - 4, 0x3F2)
  return file.buffer
}

describe('Amiga colour fonts', () => {
  // Each plane holds bits of a pixel's colour, so neither has the whole glyph
  const planes = [[0xF0, 0x81, 0x00, 0x00], [0x0F, 0x18, 0xAA, 0x00]]

  it('takes any colour but the background as ink', () => {
    const font = loadFontFile('8', amigaFont(planes))
    expect([...font.fontData]).toEqual([0xFF, 0xAA, 0x99, 0x00])
    expect(font.startChar).toBe(65)
    expect(font.detectedCharset).toBe('amiga')
  })

  it('reads only the first bitmap of a plain font', () => {
    const font = loadFontFile('8', amigaFont(planes, { colour: false }))
    expect([...font.fontData]).toEqual([0xF0, 0x00, 0x81, 0x00])
  })

  it('skips planes that have no bitmap', () => {
    const buf = amigaFont(planes)
    new DataView(buf).setUint32(32 + 58 + 64 + 4, 0) // second plane
    expect([...loadFontFile('8', buf).fontData]).toEqual([0xF0, 0x00, 0x81, 0x00])
  })

  it('rejects a plane that lies outside the file', () => {
    const buf = amigaFont(planes)
    new DataView(buf).setUint32(32 + 58 + 64 + 4, 0xFFFF)
    expect(() => loadFontFile('8', buf)).toThrow('out of bounds')
  })

  it('recognises size and colour count names, including 64 colours', () => {
    for (const name of ['119.16C', '50.4C', '60.64C']) {
      const out = describeOpenedFile(name, amigaFont(planes))
      expect(out.kind, name).toBe('font')
      if (out.kind === 'font') expect(out.descriptor.result.detectedCharset).toBe('amiga')
    }
    // The same extension still means a C64 character set otherwise
    expect(loadFontFile('chars.64c', new ArrayBuffer(2050)).detectedCharset).toBe('c64')
  })

  it('falls back to the file name when the font name is empty or blank', () => {
    expect(loadFontFile('topaz 8', amigaFont(planes)).fontName).toBe('topaz 8')
    expect(loadFontFile('topaz 8', amigaFont(planes, { name: ' '.repeat(32) })).fontName).toBe('topaz 8')
    expect(loadFontFile('60.16C', amigaFont(planes, { name: 'bentblue'.padEnd(32) })).fontName).toBe('bentblue')
  })
})

const textColors = (color?: FontColor) => color?.palette.flatMap((c, i) => c.text ? [i] : [])

describe('Amiga colours', () => {
  const planes = [[0xF0, 0x81, 0x00, 0x00], [0x0F, 0x18, 0xAA, 0x00]]
  const table = [0xAAA, 0x000, 0xF80, 0x12E]
  const colors = (color?: FontColor) => color?.palette.map(c => c.rgba)

  it('numbers each pixel by its planes and takes the table from colour 0', () => {
    const { color } = loadFontFile('8.4C', amigaFont(planes, { table }))
    // 'A' has rows F0/0F from the planes' first bytes, 'B' the second bytes
    expect(Array.from(color!.pixels.subarray(0, 8))).toEqual([1, 1, 1, 1, 2, 2, 2, 2])
    expect(Array.from(color!.pixels.subarray(16, 24))).toEqual([1, 0, 0, 2, 2, 0, 0, 1])
    expect(colors(color)).toEqual([0, 0x000000ff, 0xff8800ff, 0x1122eeff])
    expect(textColors(color)).toEqual([])
  })

  it('leaves plain fonts without colour', () => {
    expect(loadFontFile('8', amigaFont(planes, { colour: false })).color).toBeUndefined()
  })

  it('ties the foreground colour to the text, when the font has one', () => {
    const fg = (options: Options) => textColors(loadFontFile('8', amigaFont(planes, { table, ...options })).color)
    expect(fg({ fg: 2 })).toEqual([2])
    expect(fg({ fg: 0xFF })).toEqual([])
    expect(fg({ fg: 0 })).toEqual([])
    expect(fg({ fg: 3, range: [0, 2] })).toEqual([])
  })

  it('spreads stored planes over the picked bits and fills in the others', () => {
    // Two stored planes hold bits 0 and 2 of a 3-bit colour. Bit 1 is always on.
    const font = loadFontFile('8', amigaFont(planes, { depth: 3, pick: 0b101, onOff: 0b010 }))
    expect(Array.from(font.color!.pixels.subarray(0, 8))).toEqual([3, 3, 3, 3, 6, 6, 6, 6])
    // Pixels in no plane stay background, or the whole cell would be solid
    expect([...font.fontData]).toEqual([0xFF, 0xAA, 0x99, 0x00])
  })

  it('makes shades when the table is missing or short', () => {
    expect(colors(loadFontFile('8', amigaFont(planes)).color)).toEqual([0, 0x555555ff, 0xaaaaaaff, 0xffffffff].slice(0, 3))
    expect(textColors(loadFontFile('8', amigaFont(planes)).color)).toEqual([])
    const smooth = loadFontFile('8', amigaFont(planes, { flags: 4 })).color
    expect(colors(smooth)).toEqual([0, 0x55, 0xaa])
    expect(textColors(smooth)).toEqual([1, 2])
    expect(colors(loadFontFile('8', amigaFont(planes, { flags: 4, fg: 2 })).color)).toEqual([0, 0x55, 0xff])
    expect(colors(loadFontFile('8', amigaFont(planes, { table: [0, 0xF00] })).color)).toEqual([0, 0xff0000ff, 0xaaaaaaff])
  })

  it('ignores a table that points outside the file', () => {
    const buf = amigaFont(planes, { table })
    new DataView(buf).setUint32(32 + 58 + 60, 0xFFFFFF)
    expect(colors(loadFontFile('8', buf).color)).toEqual([0, 0x555555ff, 0xaaaaaaff])
  })
})

/** 'A' and 'B' of 10 by 2 pixels, with as many colors as asked. */
function colorFont(entries: number, textColor: number | null = null) {
  const pixels = Uint8Array.from({ length: 40 }, (_, i) => i % 3 === 0 ? 0 : 1 + i * 7 % (entries - 1))
  const ink = new Uint8Array(8)
  pixels.forEach((p, i) => { if (p) ink[Math.floor(i / 10) * 2 + (i % 10 >> 3)] |= 0x80 >> (i % 10 & 7) })
  const palette = Array.from({ length: entries }, (_, i) => ({ rgba: i ? ((i * 0x11223300) | 255) >>> 0 : 0, text: i === textColor }))
  const font = createFont(ink, 'Out', 65, 10, 2, {
    color: { pixels, palette }, baseline: 1,
    glyphMeta: [{ dwidth: [10, 0] }, { dwidth: [8, 0] }],
  })
  return fontToConversionData(font)
}

const buffer = (bytes: Uint8Array) => bytes.slice().buffer as ArrayBuffer

describe('writing Amiga colour fonts', () => {
  it.each([2, 3, 4, 5, 17, 256])('reads back a palette of %i entries', entries => {
    const font = colorFont(entries, 1)
    const { color, fontData, glyphWidth } = parseAmigaFont(buffer(writeAmigaFont(font)))
    expect(glyphWidth).toBe(10)
    expect(Array.from(fontData)).toEqual(Array.from(font.fontData))
    expect(Array.from(color!.pixels)).toEqual(Array.from(font.color!.pixels))
    expect(textColors(color)).toEqual([1])
    expect(color!.palette.length).toBe(entries)
    // 4 bits per channel
    color!.palette.slice(1).forEach(({ rgba }, i) => {
      for (const shift of [24, 16, 8]) {
        const [was, is] = [font.color!.palette[i + 1].rgba, rgba].map(c => (c >>> shift) & 255)
        expect(Math.abs(was - is)).toBeLessThanOrEqual(8)
      }
      expect(rgba & 255).toBe(255)
    })
  })

  it('marks a font without a text color', () => {
    const file = writeAmigaFont(colorFont(4))
    expect(file[32 + 58 + 55]).toBe(0xFF)
    expect(textColors(parseAmigaFont(buffer(file)).color)).toEqual([])
  })

  it('leaves mono fonts as they were', () => {
    const file = writeAmigaFont({ ...colorFont(4), color: undefined })
    expect(file[32 + 58 + 22]).toBe(0)
    expect(new DataView(file.buffer).getUint32(32 + 58 + 40)).toBe(110) // tf_CharLoc follows the TextFont
    expect(parseAmigaFont(buffer(file)).color).toBeUndefined()
  })

  it('works after the Amiga has moved it to where it loads', () => {
    const font = colorFont(6)
    const file = writeAmigaFont(font)
    const view = new DataView(file.buffer)
    const size = view.getUint32(28) * 4
    const memory = new DataView(file.slice(32, 32 + size).buffer)
    const BASE = 0x40000
    let pos = 32 + size
    expect(view.getUint32(pos)).toBe(0x3EC)
    const count = view.getUint32(pos + 4)
    pos += 12
    for (let i = 0; i < count; i++, pos += 4) {
      const at = view.getUint32(pos)
      memory.setUint32(at, memory.getUint32(at) + BASE)
    }
    expect(view.getUint32(pos)).toBe(0)
    expect(view.getUint32(pos + 4)).toBe(0x3F2)

    // Follow the pointers as diskfont.library does. An unmoved one would be negative.
    const pointer = (at: number) => memory.getUint32(at) - BASE
    const TF = 58
    const depth = memory.getUint8(TF + 54)
    expect(depth).toBe(3)
    const colors = pointer(TF + 60)
    expect(memory.getUint16(colors)).toBe(0)
    expect(memory.getUint16(colors + 2)).toBe(6)
    expect(memory.getUint16(pointer(colors + 4) + 2)).toBe(0x123)
    expect(pointer(TF + 34)).toBe(pointer(TF + 64))
    const modulo = memory.getUint16(TF + 38)
    const seen: number[] = []
    for (let glyph = 0; glyph < 2; glyph++) {
      const loc = pointer(TF + 40) + glyph * 4
      expect(memory.getInt16(pointer(TF + 44) + glyph * 2)).toBe(glyph ? 8 : 10)
      expect(memory.getInt16(pointer(TF + 48) + glyph * 2)).toBe(0)
      for (let y = 0; y < 2; y++) for (let x = 0; x < 10; x++) {
        const bit = memory.getUint16(loc) + x
        let pixel = 0
        if (x < memory.getUint16(loc + 2)) for (let plane = 0; plane < depth; plane++) {
          const byte = memory.getUint8(pointer(TF + 64 + plane * 4) + y * modulo + (bit >> 3))
          pixel |= (byte >> (7 - (bit & 7)) & 1) << plane
        }
        seen.push(pixel)
      }
    }
    expect(seen).toEqual(Array.from(font.color!.pixels))
    expect(depth * modulo * 2 + pointer(TF + 64)).toBeLessThanOrEqual(size)
  })

  it('names the size file by its colors and marks the directory entry', async () => {
    const font = colorFont(6)
    const index = writeAmigaFontIndex(font)
    expect(new TextDecoder().decode(index.subarray(4, 260)).replace(/\0.*$/, '')).toBe('Out/2.8C')
    expect(index[4 + 258]).toBe(0x40)

    const lha = saveFontFile('amiga', font) as Uint8Array
    const archive = await openArchive('LHA', lha)
    const entry = archive.entries.find(e => e.path.endsWith('2.8C'))!
    expect(fileKind(entry.path)).toBe('font')
    const out = describeOpenedFile('2.8C', buffer(await archive.extract(entry)))
    expect(out.kind).toBe('font')
    if (out.kind === 'font') expect(Array.from(out.descriptor.result.color!.pixels)).toEqual(Array.from(font.color!.pixels))
  })

  it('opens every color count by its file name', () => {
    for (const entries of [2, 4, 8, 16, 32, 64, 128, 256]) {
      const out = describeOpenedFile(`2.${entries}C`, buffer(writeAmigaFont(colorFont(entries))))
      expect(out.kind, String(entries)).toBe('font')
    }
  })
})
