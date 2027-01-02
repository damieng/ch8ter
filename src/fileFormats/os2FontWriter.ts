// Write OS/2 font libraries (.fon). See docs/formats/OS2-FNT.md.
//
// Measurements that Ch8ter has no setting for follow the proportions of the
// fonts that come with OS/2.

import type { FontWriteData } from '../fontSave'
import { bpr, getBit, glyphByteSize } from '../bitUtils'
import { buildGlyphLookup, calcAscender, calcXHeight } from '../charMetrics'
import { isCharset } from '../charsets'
import { encodeName } from './fontNames'
import { os2Codepage } from './os2FontParser'
import { FONT, FONT_DIRECTORY, writeNeLibrary } from './os2Library'

const SIGNATURE_SIZE = 20
const METRICS_SIZE = 168
const DEFINITION_SIZE = 28
const PANOSE_SIZE = 12

/** How often each comes up in 1,000 characters of text. OS/2 weighs the average width by these. */
const LETTERS = ' abcdefghijklmnopqrstuvwxyz'
const FREQUENCIES = [166, 64, 14, 27, 35, 100, 20, 14, 42, 63, 3, 6, 35, 20, 56, 56, 17, 4, 49, 56, 71, 31, 10, 18, 3, 18, 2]

interface Glyph {
  ink: number
  advance: number
  pixels: Uint8Array
}

/** Pixels of the leftmost `width` columns, a byte-column at a time. */
function byteColumns({ fontData, glyphWidth, glyphHeight }: FontWriteData, glyph: number, width: number): Uint8Array {
  const row = glyph * glyphByteSize(glyphWidth, glyphHeight)
  const out = new Uint8Array(bpr(width) * glyphHeight)
  for (let y = 0; y < glyphHeight; y++) {
    for (let x = 0; x < Math.min(width, glyphWidth); x++) {
      if (getBit(fontData, row + y * bpr(glyphWidth), x)) out[(x >> 3) * glyphHeight + y] |= 0x80 >> (x & 7)
    }
  }
  return out
}

/** How many columns the glyph needs, which can be more than it advances. */
function inkWidth({ fontData, glyphWidth, glyphHeight }: FontWriteData, glyph: number): number {
  const row = glyph * glyphByteSize(glyphWidth, glyphHeight)
  for (let x = glyphWidth - 1; x >= 0; x--) {
    for (let y = 0; y < glyphHeight; y++) if (getBit(fontData, row + y * bpr(glyphWidth), x)) return x + 1
  }
  return 0
}

export function writeOs2Font(font: FontWriteData): Uint8Array {
  const { fontData, glyphWidth, glyphHeight, startChar, glyphCount, glyphMeta, meta } = font
  if (glyphCount <= 0) throw new Error('OS/2 fonts need at least one glyph')
  if (startChar < 0 || startChar + glyphCount > 0x10000) throw new Error('OS/2 fonts hold character codes from 0 to 65535')
  if (glyphWidth > 0x7fff || glyphHeight > 0x7fff) throw new Error('This font is too large for OS/2')

  const advances = Array.from({ length: glyphCount }, (_, i) =>
    Math.min(0x7fff, Math.max(0, Math.round(glyphMeta?.[i]?.dwidth?.[0] ?? glyphWidth))))
  const fixed = advances.every(a => a === glyphWidth)
  const inks = advances.map((advance, i) => advance < glyphWidth ? inkWidth(font, i) : 0)
  // Only the larger record has room for a glyph that reaches past its own width
  const reaches = inks.some((ink, i) => ink > advances[i])
  const glyphs: Glyph[] = advances.map((advance, i) => {
    const ink = reaches ? Math.max(advance, inks[i]) : advance
    return { ink, advance, pixels: byteColumns(font, i, ink) }
  })
  const lookup = buildGlyphLookup(startChar, glyphCount, isCharset(font.detectedCharset) ? font.detectedCharset : 'cp437')
  const letters = [...LETTERS].map(letter => advances[lookup(letter) ?? -1] as number | undefined)
  const average = Math.round(letters.includes(undefined)
    ? advances.reduce((sum, a) => sum + a, 0) / glyphCount
    : letters.reduce<number>((sum, a, i) => sum + a! * FREQUENCIES[i], 0) / 1000)
  const most = Math.max(...[glyphWidth, ...advances])
  // Stands in for any character the font lacks
  const blank = fixed ? glyphWidth : average
  glyphs.push({ ink: blank, advance: blank, pixels: new Uint8Array(bpr(blank) * glyphHeight) })

  const recordSize = reaches ? 10 : 6
  const definition = SIGNATURE_SIZE + METRICS_SIZE
  const table = definition + DEFINITION_SIZE
  const end = table + glyphs.length * recordSize + glyphs.reduce((sum, g) => sum + g.pixels.length, 0)
  const out = new Uint8Array(end + 8)
  const view = new DataView(out.buffer)
  const block = (at: number, id: number, size: number) => {
    view.setUint32(at, id, true)
    view.setUint32(at + 4, size, true)
  }
  const number = (at: number, value: number) => view.setInt16(at, value, true)

  block(0, 0xfffffffe, SIGNATURE_SIZE)
  out.set(encodeName('OS/2 FONT'), 8)

  // Metrics
  const baseline = Math.max(0, Math.min(glyphHeight, font.baseline))
  const descent = glyphHeight - baseline
  const xDpi = meta?.xDpi || 96
  const yDpi = meta?.yDpi || 96
  const points = meta?.pointSize || Math.round(glyphHeight * 72 / yDpi)
  const em = Math.max(1, Math.min(glyphHeight, Math.round(points * yDpi / 72)))
  const xHeight = calcXHeight(fontData, startChar, glyphWidth, glyphHeight, baseline, lookup)
  const ascender = calcAscender(fontData, startChar, glyphWidth, glyphHeight, baseline, lookup)
  const line = Math.max(1, Math.floor(em / 13))
  const face = font.fontName || meta?.family || 'Font'
  const space = startChar <= 32 && startChar + glyphCount > 32 ? 32 - startChar : 0
  const bold = meta?.weight?.toLowerCase() === 'bold'
  const italic = /^(i|o|italic|oblique)$/i.test(meta?.slant ?? '')
  const m = SIGNATURE_SIZE
  block(m, 1, METRICS_SIZE)
  out.set(encodeName(meta?.family || face).subarray(0, 31), m + 8)
  out.set(encodeName(face).subarray(0, 31), m + 40)
  const numbers: [offset: number, value: number][] = [
    [74, os2Codepage(font.detectedCharset, meta)],
    [76, em],
    [78, xHeight > 0 ? xHeight : Math.round(em * 0.55)],
    [80, baseline], [82, descent],
    [84, ascender > 0 ? ascender : baseline], [86, descent],
    [88, glyphHeight - em], // Internal leading
    [92, average], [94, most],
    [96, Math.round(points * xDpi / 72)],
    [98, glyphHeight],
    [106, bold ? 7 : 5], [108, 5], // Weight and width, where 5 is normal
    [110, xDpi], [112, yDpi],
    [114, startChar], [116, glyphCount - 1], [118, space], [120, space], // The last three count from the first
    [122, points * 10], [124, points * 10], [126, points * 10],
    [128, fixed ? 1 : 0],
    [130, 0x8000], // Any program can use it
    [132, (italic ? 1 : 0) | (bold ? 0x20 : 0)],
    [136, Math.round(em * 0.6)], [138, Math.round(em * 0.75)], [142, Math.round(em * 0.17)], // Subscript
    [144, Math.round(em * 0.6)], [146, Math.round(em * 0.75)], [150, Math.round(em * 0.375)], // Superscript
    [152, line], [154, Math.max(1, Math.round(em / 8))], // Underline
    [156, line], [158, Math.round(em * 0.375)], // Strikeout
  ]
  for (const [offset, value] of numbers) number(m + offset, value)

  // Definition
  block(definition, 2, end - definition)
  number(definition + 8, fixed ? 0x47 : 0x42)
  number(definition + 10, reaches ? 0xb8 : 0x81)
  number(definition + 12, recordSize)
  if (fixed) {
    number(definition + 14, glyphWidth)
    number(definition + 18, glyphWidth)
  }
  number(definition + 16, glyphHeight)
  number(definition + 26, baseline)

  let at = table + glyphs.length * recordSize
  glyphs.forEach(({ ink, advance, pixels }, i) => {
    const record = table + i * recordSize
    view.setUint32(record, at, true)
    if (reaches) {
      number(record + 6, ink)
      number(record + 8, advance - ink)
    } else {
      number(record + 4, ink)
    }
    out.set(pixels, at)
    at += pixels.length
  })
  block(end, 0xffffffff, 8)
  return out
}

export function writeOs2Library(fonts: FontWriteData[], name = fonts[0]?.fontName ?? ''): Uint8Array {
  if (!fonts.length || fonts.length > 4096) throw new Error('An OS/2 library needs 1 to 4096 fonts')
  const resources = fonts.map((font, i) => ({ type: FONT, id: i + 1, data: writeOs2Font(font) }))

  // The directory has the number and metrics of every font
  const entrySize = 2 + METRICS_SIZE + PANOSE_SIZE
  const directory = new Uint8Array(6 + resources.length * entrySize)
  const view = new DataView(directory.buffer)
  view.setUint16(0, 6, true)
  view.setUint16(2, resources.length, true)
  view.setUint16(4, entrySize, true)
  resources.forEach(({ id, data }, i) => {
    view.setUint16(6 + i * entrySize, id, true)
    directory.set(data.subarray(SIGNATURE_SIZE, SIGNATURE_SIZE + METRICS_SIZE), 8 + i * entrySize)
  })
  return writeNeLibrary(name, [{ type: FONT_DIRECTORY, id: 1, data: directory }, ...resources])
}
