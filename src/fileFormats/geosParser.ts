// Parse C64 GEOS fonts (.cvt VLIR container files).
//
// A GEOS font file is a VLIR bundle where each record is one point size of
// the font (record number = point size). Each record holds a complete
// bitmap font for characters $20-$7F:
//
//   $00      baseline (the row the letters stand on, counted from 0)
//   $01-$02  row length (bytes per bitmap row)
//   $03      height
//   $04-$05  offset to x-coordinate table (usually $08)
//   $06-$07  offset to bitmap (usually $CA = 8 + 97*2)
//
// The bitmap is `height` rows of `rowLength` bytes with all glyphs
// concatenated horizontally in ASCII order (MSB = leftmost pixel). The
// x-coordinate table holds 97 words: start/end x of each of the 96
// characters plus the final end position; each character's advance is the
// difference of its end and start coordinates.
//
// Mega fonts (geoPublish) split the bitmap across records 48-53 ($20-$2F,
// $30-$3F, ... $70-$7F), each with its own x-coordinate table in which the
// other characters are 1 pixel wide; record 54 holds only the x-coordinate
// table for the whole set.
//
// CVT container layout. Each block is a 256-byte disk sector without its two
// link bytes, so offsets are two less than in descriptions of GEOS sectors:
//   block 0  directory entry (30 bytes, GEOS file type at 22: 8 = font) +
//            "PRG formatted GEOS file V1.0" (or SEQ)
//   block 1  INFO block (record lengths at $5F, font id at $7E, point
//            sizes at $80)
//   block 2  VLIR record index: 127 byte pairs (sector count, position of the
//            last byte in the last sector), $00 $FF = record absent,
//            $00 $00 = end. Positions count the link bytes, so a full sector
//            is 255 and a last sector holds one byte less than its position.
//   block 3+ record data in record order, each record starting on a new block
//
// References: Bits'N'Picas "GEOS Font Format" (R. Bettencourt),
// "CVT (ConVerT containers)" (J. Forster/STA), pagetable.com geoWrite #3.

import { glyphByteSize } from '../bitUtils'

export interface GeosFontSet {
  /** Point size (record number), or 0 for mega fonts. */
  size: number
  baseline: number
  glyphWidth: number
  glyphHeight: number
  fontData: Uint8Array
  populated: Set<number>
  glyphMeta: ({ dwidth: [number, number] } | null)[]
}

export const GEOS_FIRST_CHAR = 0x20
const GEOS_NUM_CHARS = 96
const BLOCK_SIZE = 254
const NUM_RECORDS = BLOCK_SIZE / 2
const GEOS_TYPE = 22
const GEOS_TYPE_FONT = 8

/** Check the CVT signature at offset 30. */
export function isGeosCvt(bytes: Uint8Array): boolean {
  if (bytes.length < 30 + 28) return false
  const sig = String.fromCharCode(...bytes.subarray(30, 30 + 28))
  return /^(PRG|SEQ) (formatted|truncated) GEOS file V1\.0$/.test(sig)
}

/**
 * ch8ter 0.12.0 and earlier wrote records end to end, one byte short in the
 * index and with file type 6. Its INFO block starts with a pointer where a
 * real one has the icon size, which tells those files apart.
 */
function isUnpadded(bytes: Uint8Array): boolean {
  return bytes[GEOS_TYPE] === 6 && bytes[BLOCK_SIZE] === 0x40 && bytes[BLOCK_SIZE + 1] === 0
}

interface RecordEntry {
  offset: number
  length: number
}

/** Split the CVT into VLIR records using the record index block. */
function readRecords(bytes: Uint8Array): Map<number, RecordEntry> {
  const records = new Map<number, RecordEntry>()
  const unpadded = isUnpadded(bytes)
  const indexOff = 2 * BLOCK_SIZE
  let dataOff = 3 * BLOCK_SIZE

  for (let rec = 1; rec < NUM_RECORDS; rec++) {
    const p = indexOff + rec * 2
    if (p + 2 > bytes.length) break
    const count = bytes[p]
    const lastIdx = bytes[p + 1]
    if (count === 0 && lastIdx === 0) break          // end of record chain
    if (count === 0 && lastIdx === 0xFF) continue    // record absent
    const length = (count - 1) * BLOCK_SIZE + (unpadded ? lastIdx : lastIdx - 1)
    if (length <= 0) continue
    if (dataOff + length > bytes.length) {
      // Truncated CVT: take what is there
      records.set(rec, { offset: dataOff, length: bytes.length - dataOff })
      break
    }
    records.set(rec, { offset: dataOff, length })
    dataOff += unpadded ? length : count * BLOCK_SIZE
  }
  return records
}

/**
 * Parse one record into a glyph set.
 * `onlyChars` restricts extraction to a char range (mega font records).
 */
function parseRecord(
  rec: Uint8Array, size: number, onlyChars?: [number, number],
): GeosFontSet | null {
  if (rec.length < 8) return null
  const view = new DataView(rec.buffer, rec.byteOffset, rec.byteLength)
  const rowLength = view.getUint16(1, true)
  const height = rec[3]
  const xTableOff = view.getUint16(4, true)
  const bitmapOff = view.getUint16(6, true)

  if (height < 1 || rowLength < 1) return null
  const baseline = Math.min(rec[0] + 1, height)
  if (xTableOff + GEOS_NUM_CHARS * 2 + 2 > rec.length) return null
  if (bitmapOff >= rec.length) return null

  // X-coordinate table: 97 words (96 chars + final end position)
  const xCoords: number[] = []
  for (let i = 0; i <= GEOS_NUM_CHARS; i++) {
    xCoords.push(view.getUint16(xTableOff + i * 2, true))
  }
  const maxBitmapX = rowLength * 8

  // Character widths from the table; third-party fonts sometimes have an
  // invalid final entry, so clamp to the bitmap bounds.
  const widths: number[] = []
  for (let i = 0; i < GEOS_NUM_CHARS; i++) {
    const start = xCoords[i]
    let end = xCoords[i + 1]
    if (end < start) end = start
    if (end > maxBitmapX) end = maxBitmapX
    if (start >= maxBitmapX) {
      widths.push(0)
    } else {
      widths.push(end - start)
    }
  }
  if (onlyChars) {
    for (let i = 0; i < GEOS_NUM_CHARS; i++) {
      const charCode = GEOS_FIRST_CHAR + i
      if (charCode < onlyChars[0] || charCode > onlyChars[1]) widths[i] = 0
    }
  }

  const cellW = Math.max(1, ...widths)
  const cellH = height
  const outBpr = Math.ceil(cellW / 8)
  const outBpg = glyphByteSize(cellW, cellH)
  const fontData = new Uint8Array(GEOS_NUM_CHARS * outBpg)
  const populated = new Set<number>()
  const glyphMeta: ({ dwidth: [number, number] } | null)[] = new Array(GEOS_NUM_CHARS).fill(null)

  for (let i = 0; i < GEOS_NUM_CHARS; i++) {
    const width = widths[i]
    if (width <= 0) continue

    glyphMeta[i] = { dwidth: [width, 0] }
    populated.add(i)
    for (let y = 0; y < cellH; y++) {
      const srcRow = bitmapOff + y * rowLength
      for (let x = 0; x < width; x++) {
        const gx = xCoords[i] + x
        const b = rec[srcRow + (gx >> 3)]
        if (b & (0x80 >> (gx & 7))) {
          fontData[i * outBpg + y * outBpr + (x >> 3)] |= 0x80 >> (x & 7)
        }
      }
    }
  }

  if (populated.size === 0) return null
  return {
    size,
    baseline,
    glyphWidth: cellW,
    glyphHeight: cellH,
    fontData,
    populated,
    glyphMeta,
  }
}

/** Combine the records of a mega font, each of which holds 16 of the characters. */
function mergeParts(parts: GeosFontSet[]): GeosFontSet {
  // Each part is only as wide as its own widest character
  const glyphWidth = Math.max(...parts.map(p => p.glyphWidth))
  const glyphHeight = Math.max(...parts.map(p => p.glyphHeight))
  const outBpr = Math.ceil(glyphWidth / 8)
  const outBpg = glyphByteSize(glyphWidth, glyphHeight)
  const fontData = new Uint8Array(GEOS_NUM_CHARS * outBpg)
  const populated = new Set<number>()
  const glyphMeta: GeosFontSet['glyphMeta'] = new Array(GEOS_NUM_CHARS).fill(null)
  for (const part of parts) {
    const partBpr = Math.ceil(part.glyphWidth / 8)
    for (const i of part.populated) {
      populated.add(i)
      glyphMeta[i] = part.glyphMeta[i]
      for (let y = 0; y < part.glyphHeight; y++) {
        const src = (i * part.glyphHeight + y) * partBpr
        fontData.set(part.fontData.subarray(src, src + partBpr), i * outBpg + y * outBpr)
      }
    }
  }
  return { size: 0, baseline: parts[0].baseline, glyphWidth, glyphHeight, fontData, populated, glyphMeta }
}

/** Parse a .cvt GEOS font file into one glyph set per point size. */
export function parseGeosCvt(bytes: Uint8Array): GeosFontSet[] {
  if (!isGeosCvt(bytes)) {
    throw new Error('Not a GEOS CVT file (missing "PRG formatted GEOS file V1.0" signature)')
  }
  if (bytes[GEOS_TYPE] !== GEOS_TYPE_FONT && !isUnpadded(bytes)) {
    throw new Error(`This GEOS file is not a font (GEOS file type ${bytes[GEOS_TYPE]})`)
  }

  const records = readRecords(bytes)
  if (records.size === 0) {
    throw new Error('GEOS CVT file contains no records')
  }

  const results: GeosFontSet[] = []

  // Mega font: records 48-53 hold $20-$2F .. $70-$7F, record 54 is a bare
  // x-coordinate table (bitmap offset at or past the end of the record).
  const rec54 = records.get(54)
  const isMega = rec54 != null && records.has(48) &&
    (() => {
      if (rec54.length < 8) return false
      const rec = bytes.subarray(rec54.offset, rec54.offset + rec54.length)
      const bitmapOff = rec[6] | (rec[7] << 8)
      return bitmapOff >= rec54.length
    })()

  if (isMega) {
    const parts: GeosFontSet[] = []
    for (let r = 0; r < 6; r++) {
      const entry = records.get(48 + r)
      if (!entry) continue
      const rec = bytes.subarray(entry.offset, entry.offset + entry.length)
      const part = parseRecord(rec, 0, [GEOS_FIRST_CHAR + r * 16, GEOS_FIRST_CHAR + r * 16 + 15])
      if (part) parts.push(part)
    }
    if (parts.length > 0) results.push(mergeParts(parts))
    return results
  }

  // Standard font: every record is one point size
  const sizes = [...records.keys()].sort((a, b) => a - b)
  for (const size of sizes) {
    const entry = records.get(size)!
    const rec = bytes.subarray(entry.offset, entry.offset + entry.length)
    const set = parseRecord(rec, size)
    if (set) results.push(set)
  }
  return results
}
