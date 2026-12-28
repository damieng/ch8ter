// Write C64 GEOS font files (.cvt VLIR container).
//
// Each point size has its own VLIR record, numbered by point size.
// The record layout matches the format documented in Bits'N'Picas'
// "GEOS Font Format": an 8-byte header, a 97-word x-coordinate table
// ($20-$7F plus final end), and a bitmap with all glyphs concatenated
// horizontally, MSB = leftmost pixel.
//
// CVT container layout (254-byte blocks, each a disk sector without its link
// bytes): signature block with directory entry, INFO block, VLIR record index,
// then the record data with every record starting on a new block. geosParser.ts
// lists the offsets.

import type { FontWriteData } from '../fontSave'
import { getBit, bpr, glyphByteSize } from '../bitUtils'
import { requireCharsInRange } from './glyphUtils'

const BLOCK_SIZE = 254
const FIRST_CHAR = 0x20
const NUM_CHARS = 96
const FONT_ID = 1023 // unassigned
const USR_FILE = 0x83
const GEOS_TYPE_FONT = 8
const STRUCTURE_VLIR = 1

function petasciiName(name: string): Uint8Array {
  const out = new Uint8Array(16).fill(0xA0)
  const cleaned = (name || 'FONT').toUpperCase().replace(/[^A-Z0-9 \-]/g, '').slice(0, 16)
  for (let i = 0; i < cleaned.length; i++) out[i] = cleaned.charCodeAt(i)
  return out
}

export function writeGeosCvt(data: FontWriteData): Uint8Array {
  return writeGeosCollection([{ ...data, pointSize: Math.max(1, Math.min(47, data.glyphHeight)) }], data.fontName)
}

function writeRecord(data: FontWriteData) {
  const { fontData, glyphWidth, glyphHeight, startChar, glyphCount, glyphMeta, baseline } = data

  if (glyphCount < 1) throw new Error('GEOS export requires at least one glyph')
  if (glyphHeight < 1 || glyphHeight > 255) throw new Error('GEOS height must be 1..255')
  if (baseline < 0 || baseline > glyphHeight) throw new Error('GEOS baseline must be inside the cell')
  requireCharsInRange(data, FIRST_CHAR, FIRST_CHAR + NUM_CHARS - 1, 'GEOS')

  // Per-character advances; only chars $20-$7F can be stored
  const widths: number[] = []
  let totalX = 0
  for (let i = 0; i < NUM_CHARS; i++) {
    const charCode = FIRST_CHAR + i
    const idx = charCode - startChar
    let width = 0
    if (idx >= 0 && idx < glyphCount) {
      const adv = glyphMeta?.[idx]?.dwidth?.[0]
      width = adv == null ? glyphWidth : Math.round(adv)
      if (width < 0) width = 0
      if (width > 255) width = 255
    }
    widths.push(width)
    totalX += width
  }
  const rowLength = Math.max(1, Math.ceil(totalX / 8))
  if (rowLength > 0xFFFF) throw new Error('GEOS bitmap row length exceeds 64K')

  // Assemble the record: header + x-coordinate table + bitmap
  const xTableOff = 8
  const bitmapOff = xTableOff + (NUM_CHARS + 1) * 2 // $CA
  const recordLen = bitmapOff + glyphHeight * rowLength
  if (recordLen > 0xFFFF) throw new Error('GEOS record exceeds 64K')

  const record = new Uint8Array(recordLen)
  const view = new DataView(record.buffer)
  record[0] = Math.max(0, baseline - 1)                 // the row the letters stand on
  view.setUint16(1, rowLength, true)
  record[3] = glyphHeight
  view.setUint16(4, xTableOff, true)
  view.setUint16(6, bitmapOff, true)

  let x = 0
  for (let i = 0; i < NUM_CHARS; i++) {
    view.setUint16(xTableOff + i * 2, x, true)
    const idx = FIRST_CHAR + i - startChar
    const copyW = Math.min(widths[i], glyphWidth)
    if (idx >= 0 && idx < glyphCount && copyW > 0) {
      for (let y = 0; y < glyphHeight; y++) {
        for (let px = 0; px < copyW; px++) {
          if (getBit(fontData, idx * glyphByteSize(glyphWidth, glyphHeight) + y * bpr(glyphWidth), px)) {
            const gx = x + px
            record[bitmapOff + y * rowLength + (gx >> 3)] |= 0x80 >> (gx & 7)
          }
        }
        // GEOS stores exactly `advance` columns per character; ink beyond
        // the advance cannot be represented, so refuse rather than lose it
        for (let px = copyW; px < glyphWidth; px++) {
          if (getBit(fontData, idx * glyphByteSize(glyphWidth, glyphHeight) + y * bpr(glyphWidth), px)) {
            throw new Error(`GEOS character ${FIRST_CHAR + i} has pixels beyond its advance width (${widths[i]})`)
          }
        }
      }
    }
    x += widths[i]
  }
  view.setUint16(xTableOff + NUM_CHARS * 2, x, true) // final end position

  return record
}

export function writeGeosCollection(fonts: (FontWriteData & { pointSize: number })[], fontName: string) {
  if (!fonts.length || fonts.length > 15) throw new Error('GEOS supports up to 15 point sizes')
  const records = [...fonts].sort((a, b) => a.pointSize - b.pointSize)
    .map(font => ({ size: font.pointSize, bytes: writeRecord(font) }))
  const blockCounts = records.map(r => Math.ceil(r.bytes.length / BLOCK_SIZE))
  // --- CVT container ---
  const sigBlock = new Uint8Array(BLOCK_SIZE)
  const sigView = new DataView(sigBlock.buffer)
  const name = petasciiName(fontName)
  sigBlock[0] = USR_FILE
  sigBlock.set(name, 3)                    // filename (16 bytes, $A0 padded)
  sigBlock[21] = STRUCTURE_VLIR
  sigBlock[22] = GEOS_TYPE_FONT
  sigBlock.set([88, 1, 1, 0, 0], 23)       // year, month, day, hour, minute
  sigView.setUint16(28, blockCounts.reduce((a, b) => a + b, 2), true) // sectors on disk
  sigBlock.set(new TextEncoder().encode('PRG formatted GEOS file V1.0\u0000'), 30)

  const infoBlock = new Uint8Array(BLOCK_SIZE)
  const infoView = new DataView(infoBlock.buffer)
  infoBlock.set([3, 21, 0xBF], 0)          // icon: 3 bytes by 21 rows, uncompressed
  for (let y = 0; y < 21; y++) {           // a plain box
    infoBlock.set(y === 0 || y === 20 ? [0xFF, 0xFF, 0xFF] : [0x80, 0, 1], 3 + y * 3)
  }
  infoBlock.set([USR_FILE, GEOS_TYPE_FONT, STRUCTURE_VLIR], 0x42)
  infoView.setUint16(0x47, 0xFFFF, true)   // end address: none
  infoBlock.set(new TextEncoder().encode('ch8ter      V1.0'), 0x4B) // class
  infoView.setUint16(0x7E, FONT_ID, true)
  const indexBlock = new Uint8Array(BLOCK_SIZE)
  // Every record starts on a new block; the last one need not fill its own
  const out = new Uint8Array(3 * BLOCK_SIZE
    + blockCounts.slice(0, -1).reduce((n, count) => n + count * BLOCK_SIZE, 0)
    + records[records.length - 1].bytes.length)
  let offset = 3 * BLOCK_SIZE
  let next = 1
  for (const [i, { size, bytes }] of records.entries()) {
    if (size < next || size > 47) throw new Error('GEOS needs distinct point sizes from 1 to 47')
    while (next < size) indexBlock[2 * next++ + 1] = 0xff
    next = size + 1
    const count = blockCounts[i]
    if (count > 255) throw new Error('GEOS record exceeds 255 blocks')
    infoView.setUint16(0x5F + 2 * i, bytes.length, true)
    infoView.setUint16(0x80 + 2 * i, FONT_ID * 64 + size, true)
    indexBlock[size * 2] = count
    // Position of the last byte in a sector that starts with two link bytes
    indexBlock[size * 2 + 1] = bytes.length - (count - 1) * BLOCK_SIZE + 1
    out.set(bytes, offset)
    offset += count * BLOCK_SIZE
  }
  out.set(sigBlock, 0)
  out.set(infoBlock, BLOCK_SIZE)
  out.set(indexBlock, 2 * BLOCK_SIZE)
  return out
}
