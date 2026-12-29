// Parse PCF (Portable Compiled Format) font files used by X11.

import type { FontMeta, GlyphMeta } from './bdfParser'
import { addRow, bpr, glyphByteSize } from '../bitUtils'
import { allocGlyphs } from './glyphUtils'

export interface PcfParseResult {
  glyphWidth: number
  glyphHeight: number
  startChar: number
  fontData: Uint8Array
  meta: FontMeta
  encodings: number[]
  glyphMeta: (GlyphMeta | null)[]
  baseline: number
}

const PCF_MAGIC = 0x70636601 // "\1fcp"

// Table types
const PCF_PROPERTIES = 1 << 0
const PCF_ACCELERATORS = 1 << 1
const PCF_METRICS = 1 << 2
const PCF_BITMAPS = 1 << 3
const PCF_BDF_ENCODINGS = 1 << 5
const PCF_SWIDTHS = 1 << 6
const PCF_GLYPH_NAMES = 1 << 7
const PCF_BDF_ACCELERATORS = 1 << 8

// Bytes of an accelerator table up to the end of maxbounds, all that is read here
const ACCELERATORS_SIZE = 48

// Format bits
const PCF_BYTE_ORDER = 1 << 2  // 0=LSByte first, 1=MSByte first
const PCF_BIT_ORDER = 1 << 3   // 0=LSBit first, 1=MSBit first

interface TocEntry {
  type: number
  format: number
  size: number
  offset: number
}

function getInt16(view: DataView, offset: number, bigEndian: boolean): number {
  return view.getInt16(offset, !bigEndian)
}

function getInt32(view: DataView, offset: number, bigEndian: boolean): number {
  return view.getInt32(offset, !bigEndian)
}

// Reverse bits in a byte (for LSBit-first to MSBit-first conversion)
const REVERSE = new Uint8Array(256)
for (let i = 0; i < 256; i++) {
  REVERSE[i] = ((i * 0x0802 & 0x22110) | (i * 0x8020 & 0x88440)) * 0x10101 >>> 16 & 0xFF
}

function align(n: number, a: number): number { return (n + a - 1) & ~(a - 1) }

/** Glyph names and properties take far less than this in a real font. */
const MAX_TEXT_BYTES = 16 * 1024 * 1024

export function parsePcf(buffer: ArrayBuffer): PcfParseResult {
  const view = new DataView(buffer)
  const bytes = new Uint8Array(buffer)

  // The magic is the first four bytes; without them this is not a PCF file
  // (and reading them would throw a RangeError on a short buffer)
  if (bytes.length < 8) {
    throw new Error('Not a valid PCF file')
  }
  if (view.getUint32(0, true) !== PCF_MAGIC) {
    throw new Error('Not a valid PCF file')
  }

  const tableCount = view.getInt32(4, true)
  const toc = new Map<number, TocEntry>()
  for (let i = 0; i < tableCount; i++) {
    const off = 8 + i * 16
    // A truncated table of contents must stop the walk, not crash it
    if (off + 16 > bytes.length) break
    const entry: TocEntry = {
      type: view.getInt32(off, true),
      format: view.getInt32(off + 4, true),
      size: view.getInt32(off + 8, true),
      offset: view.getInt32(off + 12, true),
    }
    toc.set(entry.type, entry)
  }

  // Required tables
  const metricsEntry = toc.get(PCF_METRICS)
  const bitmapsEntry = toc.get(PCF_BITMAPS)
  if (!metricsEntry || !bitmapsEntry) {
    throw new Error('PCF file missing required METRICS or BITMAPS table')
  }

  // Every table offset and size comes from the file, so a truncated or corrupt
  // file can point outside it. Validate up front rather than letting the table
  // parsers trip over an out-of-range DataView read.
  // bdftopcf records every accelerator table as 100 bytes but writes 48 or 72.
  // It is usually the last table, so its stated end lies past the end of a
  // perfectly good file: check only the part that is read.
  for (const entry of toc.values()) {
    const accelerators = entry.type === PCF_ACCELERATORS || entry.type === PCF_BDF_ACCELERATORS
    const needed = accelerators ? ACCELERATORS_SIZE : entry.size
    if (entry.offset < 0 || entry.size < 0 ||
        entry.offset + needed > bytes.length) {
      throw new Error('PCF table extends past the end of the file')
    }
  }

  // Parse metrics
  const metrics = parseMetrics(view, metricsEntry)

  // Determine cell dimensions from metrics
  let maxW = 0
  let maxAscent = 0, maxDescent = 0
  for (const m of metrics) {
    const w = m.rightBearing - m.leftBearing
    if (w > maxW) maxW = w
    if (m.ascent > maxAscent) maxAscent = m.ascent
    if (m.descent > maxDescent) maxDescent = m.descent
  }
  if (maxW <= 0) maxW = 8

  // Try to get better metrics from accelerators
  const accelEntry = toc.get(PCF_BDF_ACCELERATORS) || toc.get(PCF_ACCELERATORS)
  let fontAscent = maxAscent
  let fontDescent = maxDescent
  let minLeftBearing = 0
  if (accelEntry) {
    const accel = parseAccelerators(view, accelEntry)
    fontAscent = accel.fontAscent
    fontDescent = accel.fontDescent
    if (accel.maxOverallWidth > maxW) maxW = accel.maxOverallWidth
    minLeftBearing = accel.minLeftBearing
  }
  // Glyphs are placed at (leftBearing - minLeftBearing). A negative bearing that the
  // accelerators don't cover (or no accelerators at all) must still fit, and the cell
  // must reach the rightmost ink measured from that origin.
  let maxRight = 0
  for (const m of metrics) {
    if (m.leftBearing < minLeftBearing) minLeftBearing = m.leftBearing
    if (m.rightBearing > maxRight) maxRight = m.rightBearing
  }
  const cellW = Math.max(maxW, maxRight - minLeftBearing)
  const cellH = fontAscent + fontDescent

  // Parse encodings
  const encodingsEntry = toc.get(PCF_BDF_ENCODINGS)
  let encodingMap: Map<number, number> | null = null
  if (encodingsEntry) {
    encodingMap = parseEncodings(view, encodingsEntry)
  }

  // Parse properties for metadata
  const meta: FontMeta = { properties: {} }
  const propsEntry = toc.get(PCF_PROPERTIES)
  if (propsEntry) {
    const props = parseProperties(view, bytes, propsEntry)
    meta.properties = props
    if (props.FAMILY_NAME) meta.family = props.FAMILY_NAME
    if (props.WEIGHT_NAME) meta.weight = props.WEIGHT_NAME
    if (props.SLANT) meta.slant = props.SLANT
    if (props.COPYRIGHT) meta.copyright = props.COPYRIGHT
    if (props.FOUNDRY) meta.foundry = props.FOUNDRY
    if (props.FONT) meta.fontName = props.FONT
    if (props.FONT_ASCENT) meta.fontAscent = parseInt(props.FONT_ASCENT)
    if (props.FONT_DESCENT) meta.fontDescent = parseInt(props.FONT_DESCENT)
    if (props.POINT_SIZE) meta.pointSize = parseInt(props.POINT_SIZE) / 10
    if (props.RESOLUTION_X) meta.xDpi = parseInt(props.RESOLUTION_X)
    if (props.RESOLUTION_Y) meta.yDpi = parseInt(props.RESOLUTION_Y)
  }
  meta.format = 'PCF'

  // Parse swidths
  let swidths: number[] | null = null
  const swidthsEntry = toc.get(PCF_SWIDTHS)
  if (swidthsEntry) {
    swidths = parseSwidths(view, swidthsEntry)
  }

  // Parse glyph names
  let glyphNames: string[] | null = null
  const namesEntry = toc.get(PCF_GLYPH_NAMES)
  if (namesEntry) {
    glyphNames = parseGlyphNames(view, bytes, namesEntry)
  }

  const bitmaps = parseBitmaps(view, bytes, bitmapsEntry)

  // Build output: map glyphs into a contiguous array
  const outBpr = bpr(cellW)
  const outBpg = glyphByteSize(cellW, cellH)

  // Determine encoding range
  let minEnc = 0x7FFFFFFF, maxEnc = -1
  if (encodingMap && encodingMap.size > 0) {
    for (const cp of encodingMap.keys()) {
      if (cp >= 0 && cp < minEnc) minEnc = cp
      if (cp > maxEnc) maxEnc = cp
    }
  } else {
    minEnc = 0
    maxEnc = metrics.length - 1
  }

  if (maxEnc < 0) throw new Error('No glyphs found in PCF file')

  const totalGlyphs = maxEnc - minEnc + 1
  const fontData = allocGlyphs('PCF', totalGlyphs, cellW, cellH)
  const encodings = new Array<number>(totalGlyphs)
  const glyphMetaArr: (GlyphMeta | null)[] = new Array(totalGlyphs).fill(null)

  for (let e = 0; e < totalGlyphs; e++) encodings[e] = minEnc + e

  // Codes can share a glyph, which only needs to be drawn once
  const drawnAt = new Map<number, number>()

  // Place each glyph's bitmap into the output cell
  function placeGlyph(glyphIdx: number, outputIdx: number) {
    const m = metrics[glyphIdx]
    if (glyphIdx >= bitmaps.count) return

    const gm: GlyphMeta = {
      dwidth: [m.characterWidth, 0],
    }
    if (swidths && glyphIdx < swidths.length) {
      gm.swidth = [swidths[glyphIdx], 0]
    }
    if (glyphNames && glyphIdx < glyphNames.length) {
      gm.name = glyphNames[glyphIdx]
    }

    const glyphW = m.rightBearing - m.leftBearing
    const glyphH = m.ascent + m.descent
    if (glyphW <= 0 || glyphH <= 0) {
      glyphMetaArr[outputIdx] = gm
      return
    }

    // Position within cell
    const px = m.leftBearing - minLeftBearing
    const py = fontAscent - m.ascent

    const base = outputIdx * outBpg
    const drawn = drawnAt.get(glyphIdx)
    if (drawn !== undefined) fontData.copyWithin(base, drawn, drawn + outBpg)
    else {
      // The cell is as wide as the widest glyph, but a glyph can be taller than the font says
      for (let y = Math.max(0, -py); y < Math.min(glyphH, cellH - py); y++) {
        addRow(fontData, base + (py + y) * outBpr, px, bitmaps.row(glyphIdx, glyphW, y), 0, glyphW)
      }
      drawnAt.set(glyphIdx, base)
    }

    gm.bbx = [glyphW, glyphH, m.leftBearing, -m.descent]
    glyphMetaArr[outputIdx] = gm
  }

  if (encodingMap && encodingMap.size > 0) {
    for (const [cp, glyphIdx] of encodingMap) {
      if (cp < minEnc || cp > maxEnc) continue
      if (glyphIdx < 0 || glyphIdx >= metrics.length) continue
      placeGlyph(glyphIdx, cp - minEnc)
    }
  } else {
    for (let i = 0; i < metrics.length; i++) {
      placeGlyph(i, i)
    }
  }

  return {
    glyphWidth: cellW,
    glyphHeight: cellH,
    startChar: minEnc,
    fontData,
    meta,
    encodings,
    glyphMeta: glyphMetaArr,
    baseline: fontAscent,
  }
}

interface GlyphMetrics {
  leftBearing: number
  rightBearing: number
  characterWidth: number
  ascent: number
  descent: number
}

function parseMetrics(view: DataView, entry: TocEntry): GlyphMetrics[] {
  let pos = entry.offset
  const format = view.getInt32(pos, true)
  pos += 4
  const be = !!(format & PCF_BYTE_ORDER)
  const compressed = !!(format & 0x100)

  const metrics: GlyphMetrics[] = []

  if (compressed) {
    // Unsigned, as FreeType reads it
    const count = view.getUint16(pos, !be)
    pos += 2
    for (let i = 0; i < count; i++) {
      metrics.push({
        leftBearing: view.getUint8(pos) - 0x80,
        rightBearing: view.getUint8(pos + 1) - 0x80,
        characterWidth: view.getUint8(pos + 2) - 0x80,
        ascent: view.getUint8(pos + 3) - 0x80,
        descent: view.getUint8(pos + 4) - 0x80,
      })
      pos += 5
    }
  } else {
    const count = getInt32(view, pos, be)
    pos += 4
    for (let i = 0; i < count; i++) {
      metrics.push({
        leftBearing: getInt16(view, pos, be),
        rightBearing: getInt16(view, pos + 2, be),
        characterWidth: getInt16(view, pos + 4, be),
        ascent: getInt16(view, pos + 6, be),
        descent: getInt16(view, pos + 8, be),
      })
      pos += 12 // 5 int16 + 2 bytes attributes
    }
  }

  return metrics
}

interface AccelData {
  fontAscent: number
  fontDescent: number
  maxOverallWidth: number
  minLeftBearing: number
}

function parseAccelerators(view: DataView, entry: TocEntry): AccelData {
  let pos = entry.offset
  const format = view.getInt32(pos, true)
  pos += 4
  const be = !!(format & PCF_BYTE_ORDER)

  // Skip: noOverlap(1), constantMetrics(1), terminalFont(1), constantWidth(1),
  //        inkInside(1), inkMetrics(1), drawDirection(1), padding(1)
  pos += 8
  const fontAscent = getInt32(view, pos, be)
  const fontDescent = getInt32(view, pos + 4, be)
  // skip maxOverlap (4 bytes)
  pos += 12

  // minbounds (uncompressed metrics: 6 int16 = 12 bytes)
  const minLeftBearing = getInt16(view, pos, be)
  pos += 12

  // maxbounds
  pos += 4 // skip leftBearing, rightBearing
  const maxOverallWidth = getInt16(view, pos, be)

  return { fontAscent, fontDescent, maxOverallWidth, minLeftBearing }
}

export function parseEncodings(view: DataView, entry: TocEntry): Map<number, number> {
  let pos = entry.offset
  const format = view.getInt32(pos, true)
  pos += 4
  const be = !!(format & PCF_BYTE_ORDER)

  const minCharOrByte2 = view.getUint16(pos, !be)
  const maxCharOrByte2 = view.getUint16(pos + 2, !be)
  const minByte1 = view.getUint16(pos + 4, !be)
  const maxByte1 = view.getUint16(pos + 6, !be)
  pos += 10 // skip defaultChar too

  const map = new Map<number, number>()
  for (let byte1 = minByte1; byte1 <= maxByte1; byte1++) {
    for (let byte2 = minCharOrByte2; byte2 <= maxCharOrByte2; byte2++) {
      // Glyph indices are unsigned 16-bit; 0xFFFF means "no glyph". (Reading them as signed
      // turned every index from 32768 up into a negative number and dropped it.)
      const glyphIdx = view.getUint16(pos, !be)
      pos += 2
      if (glyphIdx !== 0xFFFF) {
        const encoding = byte1 > 0 ? (byte1 << 8) | byte2 : byte2
        map.set(encoding, glyphIdx)
      }
    }
  }

  return map
}

/** Reads the text at an offset, up to its NUL. Many offsets in a damaged file can point at the same long text. */
function stringReader(data: Uint8Array): (offset: number) => string {
  const decoder = new TextDecoder()
  let total = 0
  return offset => {
    if (offset < 0 || offset >= data.length) return ''
    const nul = data.indexOf(0, offset)
    const text = data.subarray(offset, nul < 0 ? data.length : nul)
    total += text.length
    if (total > MAX_TEXT_BYTES) throw new Error('PCF font has too much text, or is damaged')
    return decoder.decode(text)
  }
}

function parseProperties(view: DataView, bytes: Uint8Array, entry: TocEntry): Record<string, string> {
  let pos = entry.offset
  const format = view.getInt32(pos, true)
  pos += 4
  const be = !!(format & PCF_BYTE_ORDER)

  const nprops = getInt32(view, pos, be)
  pos += 4

  const propEntries: { nameOffset: number; isString: number; value: number }[] = []
  for (let i = 0; i < nprops; i++) {
    propEntries.push({
      nameOffset: getInt32(view, pos, be),
      isString: view.getUint8(pos + 4),
      value: getInt32(view, pos + 5, be),
    })
    pos += 9
  }

  // Pad to 4-byte boundary
  pos = (pos + 3) & ~3

  const stringSize = getInt32(view, pos, be)
  pos += 4
  const readString = stringReader(bytes.subarray(pos, pos + stringSize))

  const props: Record<string, string> = {}
  for (const pe of propEntries) {
    const name = readString(pe.nameOffset)
    if (pe.isString) {
      props[name] = readString(pe.value)
    } else {
      props[name] = String(pe.value)
    }
  }

  return props
}

function parseSwidths(view: DataView, entry: TocEntry): number[] {
  let pos = entry.offset
  const format = view.getInt32(pos, true)
  pos += 4
  const be = !!(format & PCF_BYTE_ORDER)

  const count = getInt32(view, pos, be)
  pos += 4

  const swidths: number[] = []
  for (let i = 0; i < count; i++) {
    swidths.push(getInt32(view, pos, be))
    pos += 4
  }
  return swidths
}

function parseGlyphNames(view: DataView, bytes: Uint8Array, entry: TocEntry): string[] {
  let pos = entry.offset
  const format = view.getInt32(pos, true)
  pos += 4
  const be = !!(format & PCF_BYTE_ORDER)

  const count = getInt32(view, pos, be)
  pos += 4

  const offsets: number[] = []
  for (let i = 0; i < count; i++) {
    offsets.push(getInt32(view, pos, be))
    pos += 4
  }

  const stringSize = getInt32(view, pos, be)
  pos += 4
  return offsets.map(stringReader(bytes.subarray(pos, pos + stringSize)))
}

/** Find the bitmaps. `row` reads one row of a glyph as MSBit-first bytes, blank past the end of the file. */
function parseBitmaps(view: DataView, bytes: Uint8Array, entry: TocEntry) {
  let pos = entry.offset
  const format = view.getInt32(pos, true)
  pos += 4
  const be = !!(format & PCF_BYTE_ORDER)
  const msbBitOrder = !!(format & PCF_BIT_ORDER)
  const glyphPad = 1 << (format & 3)           // bits 0-1: 1, 2, or 4 bytes
  const scanUnit = 1 << ((format >> 4) & 3)   // bits 4-5: 1, 2, or 4 bytes

  const count = getInt32(view, pos, be)
  pos += 4

  const offsets: number[] = []
  for (let i = 0; i < count; i++) {
    offsets.push(getInt32(view, pos, be))
    pos += 4
  }

  // Skip 4 bitmap sizes
  pos += 16

  const bitmapStart = pos
  // MSByte = natural left-to-right order, LSByte = reversed within scan units
  const swap = be ? 0 : scanUnit - 1

  function row(glyph: number, width: number, y: number): Uint8Array {
    const out = new Uint8Array(bpr(width))
    const start = bitmapStart + offsets[glyph] + y * align(out.length, glyphPad)
    for (let b = 0; b < out.length; b++) {
      const byte = bytes[start + (b ^ swap)]
      out[b] = msbBitOrder ? byte : REVERSE[byte]
    }
    return out
  }

  return { count, row }
}
