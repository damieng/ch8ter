// Parse the bitmap fonts of OS/2, which are resources of type 7 in a library
// (.fon or .dll). See docs/formats/OS2-FNT.md.
//
// A font is a chain of blocks that start with an id and a length: signature,
// metrics and definition. The table of characters follows the last one. Pixels
// are stored a byte-column at a time, like those of Windows.

import type { GlyphMeta, FontMeta } from './bdfParser'
import type { WindowsFntParseResult } from './windowsFntParser'
import type { Charset } from '../charsets'
import { bpr, setBit, glyphByteSize } from '../bitUtils'
import { decodeName } from './fontNames'
import { allocGlyphs } from './glyphUtils'

const SIGNATURE = 0xfffffffe

/** Fields that a character's record can have, in this order, after the offset of its pixels. */
const HAS_WIDTH = 0x01
const HAS_A = 0x08
const HAS_B = 0x10
const HAS_C = 0x20
const HAS_OFFSET = 0x80

export function parseOs2Font(data: Uint8Array): WindowsFntParseResult {
  const view = new DataView(data.buffer, data.byteOffset, data.length)
  const metrics = data.length >= 8 && view.getUint32(0, true) === SIGNATURE ? view.getUint32(4, true) : 0
  if (!metrics || metrics + 168 > data.length || view.getUint32(metrics, true) !== 1) {
    throw new Error('Not a valid OS/2 font')
  }
  const metric = (offset: number) => view.getInt16(metrics + offset, true)
  const definition = metrics + view.getUint32(metrics + 4, true)
  if (definition + 28 > data.length || view.getUint32(definition, true) !== 2) {
    throw new Error('Not a valid OS/2 font: no font definition')
  }

  const family = decodeName(data.subarray(metrics + 8, metrics + 40))
  const face = decodeName(data.subarray(metrics + 40, metrics + 72))
  const codepage = view.getUint16(metrics + 74, true)
  const startChar = view.getUint16(metrics + 114, true)
  // The last character counts from the first. One more record follows it, for characters the font lacks.
  const count = view.getUint16(metrics + 116, true) + 1
  const points = metric(122) / 10
  const selection = view.getUint16(metrics + 132, true)
  const bold = (selection & 0x20) !== 0 || metric(106) >= 7

  const fields = view.getUint16(definition + 10, true)
  const recordSize = view.getUint16(definition + 12, true)
  const height = view.getUint16(definition + 16, true)
  const baseline = view.getInt16(definition + 26, true)
  const table = definition + 28
  if (!(fields & HAS_OFFSET) || !(fields & (HAS_WIDTH | HAS_B)) || !height) {
    throw new Error('OS/2 font has no bitmaps')
  }
  const numbers = [HAS_WIDTH, HAS_A, HAS_B, HAS_C].filter(f => fields & f)
  if (recordSize < 4 + numbers.length * 2 || table + count * recordSize > data.length) {
    throw new Error('OS/2 font has a damaged character table')
  }

  const glyphs = Array.from({ length: count }, (_, i) => {
    const record = table + i * recordSize
    const number = (field: number) =>
      fields & field ? view.getInt16(record + 4 + numbers.indexOf(field) * 2, true) : 0
    const ink = Math.max(0, fields & HAS_B ? number(HAS_B) : number(HAS_WIDTH))
    const before = number(HAS_A)
    const advance = Math.max(0, fields & HAS_B ? before + ink + number(HAS_C) : ink)
    // A glyph that starts before its origin has nowhere to go but the edge
    const x = Math.max(0, before)
    return { offset: view.getUint32(record, true), ink, x, advance }
  })

  const width = Math.max(1, ...glyphs.map(g => Math.max(g.x + g.ink, g.advance)))
  const rowBytes = bpr(width)
  const glyphBytes = glyphByteSize(width, height)
  const fontData = allocGlyphs('OS/2', count, width, height)
  const populated = new Set<number>()
  glyphs.forEach(({ offset, ink, x: left }, i) => {
    if (ink > 0 && offset > 0 && offset + bpr(ink) * height > data.length) {
      throw new Error('OS/2 font is damaged or cut short')
    }
    if (startChar + i === 0x20) populated.add(i)
    if (!offset) return
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < ink; x++) {
        if (!(data[offset + (x >> 3) * height + y] & (0x80 >> (x & 7)))) continue
        setBit(fontData, i * glyphBytes + y * rowBytes, left + x)
        populated.add(i)
      }
    }
  })

  const proportional = glyphs.some(g => g.advance !== width)
  const glyphMeta: (GlyphMeta | null)[] = glyphs.map(g => proportional ? { dwidth: [g.advance, 0] } : null)
  const meta: FontMeta = {
    format: 'OS/2',
    fontName: face || family || undefined,
    family: family || face || undefined,
    pointSize: points || undefined,
    xDpi: metric(110) || undefined,
    yDpi: metric(112) || undefined,
    fontAscent: baseline,
    fontDescent: height - baseline,
    weight: bold ? 'Bold' : 'Medium',
    properties: { CODEPAGE: String(codepage) },
  }
  return { fontData, startChar, glyphWidth: width, glyphHeight: height, populated, glyphMeta, baseline, meta }
}

/** Characters keep their place whatever the codepage of the program. */
const SYMBOLS = 65400

const CHARSETS: Record<number, Charset> = {
  437: 'cp437', 850: 'cp850', 852: 'cp852', 860: 'cp860', 863: 'cp863', 865: 'cp865', 866: 'cp866', 1004: 'win1252',
}

/** The charset of an OS/2 codepage. Undefined for symbols and pages Ch8ter lacks. */
export function os2Charset(codepage: number): Charset | undefined {
  return CHARSETS[codepage]
}

/** The codepage to save a font in. One that OS/2 lacks is saved as symbols. */
export function os2Codepage(charset: string | undefined, meta: FontMeta | null): number {
  const known = Object.keys(CHARSETS).find(page => CHARSETS[Number(page)] === charset)
  if (known) return Number(known)
  const original = meta?.format === 'OS/2' ? Number(meta.properties.CODEPAGE) : 0
  // A font that was opened from OS/2 keeps the page it had, unless its charset was changed to another
  if (original && !os2Charset(original)) return original
  return charset ? SYMBOLS : original || 850
}
