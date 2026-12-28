// Parse Windows .fnt raster bitmap font files (v1, v2, v3).
//
// All versions store bitmaps byte-column-major: for each glyph, the first `height`
// bytes are the leftmost byte-column, the next `height` bytes are the second, etc.
// For v3, the `dfWidthBytes` header field gives the byte-column count.
// For v1/v2, it's ceil(charWidth/8). This layout only matters for glyphs > 8px wide.
// All multi-byte values are little-endian.
//
// v1 header: 117 bytes, 4-byte char table entries
// v2 header: 118 bytes, 4-byte char table entries (offsets are UInt16)
// v3 header: 148 bytes, 6-byte char table entries (offsets are UInt32)

import type { GlyphMeta, FontMeta } from './bdfParser'
import { bpr, setBit, glyphByteSize } from '../bitUtils'
import type { Charset } from '../charsets'

export interface WindowsFntParseResult {
  fontData: Uint8Array
  startChar: number
  glyphWidth: number
  glyphHeight: number
  populated: Set<number>
  glyphMeta: (GlyphMeta | null)[]
  baseline: number
  meta: FontMeta
}

export function parseWindowsFnt(buffer: ArrayBuffer): WindowsFntParseResult {
  const view = new DataView(buffer)
  const bytes = new Uint8Array(buffer)

  const dfVersion = view.getUint16(0, true)
  if (dfVersion !== 0x0100 && dfVersion !== 0x0200 && dfVersion !== 0x0300) {
    throw new Error('Not a valid Windows FNT file')
  }

  const dfType = view.getUint16(66, true)
  if (dfType & 1) {
    throw new Error('Vector fonts are not supported — only raster bitmap .fnt files can be loaded')
  }

  const dfPixHeight = view.getUint16(88, true)
  const dfPixWidth = view.getUint16(86, true)
  const dfAscent = view.getUint16(74, true)
  const dfFirstChar = bytes[95]
  const dfLastChar = bytes[96]
  const dfWidthBytes = dfVersion === 0x0300 && bytes.length > 100 ? view.getUint16(99, true) : 0


  // Read metadata
  const copyright = readNullTermString(bytes, 6, 60)
  // dfFace lives at offset 105 in every FNT version (after dfDevice at 101)
  const dfFace = view.getUint32(105, true)
  const faceName = dfFace > 0 && dfFace < bytes.length
    ? readNullTermString(bytes, dfFace, bytes.length - dfFace)
    : ''
  const dfPoints = view.getUint16(68, true)
  const dfVertRes = view.getUint16(70, true)
  const dfHorizRes = view.getUint16(72, true)
  const dfWeight = view.getUint16(83, true)
  const dfCharSet = bytes[85]
  const dfPitchAndFamily = bytes[90]

  const meta: FontMeta = {
    format: `Windows FNT v${dfVersion >> 8}`,
    fontName: faceName || undefined,
    family: faceName || undefined,
    copyright: copyright || undefined,
    pointSize: dfPoints || undefined,
    xDpi: dfHorizRes || undefined,
    yDpi: dfVertRes || undefined,
    fontAscent: dfAscent,
    fontDescent: dfPixHeight - dfAscent,
    weight: dfWeight === 700 ? 'Bold' : dfWeight === 400 ? 'Medium' : dfWeight > 0 ? String(dfWeight) : undefined,
    properties: {},
  }

  meta.properties.FNT_VERSION = String(dfVersion >> 8)
  if (faceName) meta.properties.FACE_NAME = faceName
  if (copyright) meta.properties.COPYRIGHT = copyright
  if (dfPoints) meta.properties.POINT_SIZE = String(dfPoints)
  if (dfHorizRes) meta.properties.RESOLUTION_X = String(dfHorizRes)
  if (dfVertRes) meta.properties.RESOLUTION_Y = String(dfVertRes)
  if (dfWeight > 0) meta.properties.WEIGHT = String(dfWeight)
  if (dfCharSet !== undefined) meta.properties.CHARSET = String(dfCharSet)
  if (dfPitchAndFamily) meta.properties.PITCH_AND_FAMILY = String(dfPitchAndFamily)
  meta.properties.FONT_ASCENT = String(dfAscent)
  meta.properties.FONT_DESCENT = String(dfPixHeight - dfAscent)

  // Determine header size and char table entry size
  let headerSize: number
  let charEntrySize: number
  if (dfVersion === 0x0300) {
    headerSize = 148
    charEntrySize = 6 // width: u16, offset: u32
  } else if (dfVersion === 0x0200) {
    headerSize = 118
    charEntrySize = 4 // width: u16, offset: u16
  } else {
    // v1: 117-byte header (no dfReserved byte), same 4-byte entries as v2
    headerSize = 117
    charEntrySize = 4 // width: u16, offset: u16
  }

  if (dfLastChar < dfFirstChar) {
    throw new Error(`Windows FNT: last character (${dfLastChar}) is before the first (${dfFirstChar})`)
  }
  const numChars = dfLastChar - dfFirstChar + 1
  const charTableStart = headerSize

  // Read character table
  const charWidths: number[] = []
  const charOffsets: number[] = []
  for (let i = 0; i < numChars + 1; i++) { // +1 for sentinel
    const off = charTableStart + i * charEntrySize
    if (off + charEntrySize > bytes.length)
      throw new Error(`FNT character table entry ${i} at offset ${off} exceeds file size`)
    const width = view.getUint16(off, true)
    const bitmapOffset = charEntrySize === 6
      ? view.getUint32(off + 2, true)
      : view.getUint16(off + 2, true)
    charWidths.push(width)
    charOffsets.push(bitmapOffset)
  }

  // Determine max width for cell size
  let maxWidth = dfPixWidth || 0
  if (maxWidth === 0) {
    for (let i = 0; i < numChars; i++) {
      if (charWidths[i] > maxWidth) maxWidth = charWidths[i]
    }
  }
  if (maxWidth <= 0) maxWidth = 8

  const cellW = maxWidth
  const cellH = dfPixHeight
  const outBpr = bpr(cellW)
  const outBpg = glyphByteSize(cellW, cellH)

  const fontData = new Uint8Array(numChars * outBpg)
  const glyphMetaArr: (GlyphMeta | null)[] = new Array(numChars).fill(null)
  const populated = new Set<number>()

  for (let i = 0; i < numChars; i++) {
    const w = charWidths[i]
    const bitmapOff = charOffsets[i]

    if (w === 0 && (dfFirstChar + i) !== 0x20) continue

    const gm: GlyphMeta = { dwidth: [w, 0] }
    glyphMetaArr[i] = gm

    if (w === 0) {
      populated.add(i)
      continue
    }

    if (bitmapOff >= bytes.length) continue

    const base = i * outBpg
    let hasPixels = false

    {
      // All versions: byte-column-major — each byte-column is `height` bytes tall
      // For v3, dfWidthBytes gives the byte-column count; for v1/v2, use ceil(w/8)
      const widthBytes = (dfVersion === 0x0300 && dfWidthBytes > 0) ? dfWidthBytes : bpr(w)
      for (let y = 0; y < cellH; y++) {
        for (let k = 0; k < widthBytes; k++) {
          const srcByte = bitmapOff + k * cellH + y
          if (srcByte >= bytes.length) continue
          const b = bytes[srcByte]
          if (b === 0) continue
          for (let bit = 0; bit < 8; bit++) {
            const x = k * 8 + (7 - bit)
            if (x >= w) continue
            if (b & (1 << bit)) {
              hasPixels = true
              setBit(fontData, base + y * outBpr, x)
            }
          }
        }
      }
    }

    if (hasPixels || (dfFirstChar + i) === 0x20) {
      populated.add(i)
    }
  }

  // Detect proportional spacing
  const isProportional = dfPixWidth === 0

  return {
    fontData,
    startChar: dfFirstChar,
    glyphWidth: cellW,
    glyphHeight: cellH,
    populated,
    glyphMeta: isProportional ? glyphMetaArr : glyphMetaArr.map(() => null),
    baseline: dfAscent,
    meta,
  }
}

/** Check if a buffer looks like a Windows FNT file (vs GDOS GEM). */
/** The charset that dfCharSet names; undefined for DEFAULT, SYMBOL and sets ch8ter lacks. */
export function windowsFntCharset(meta: FontMeta | null | undefined): Charset | undefined {
  switch (Number(meta?.properties.CHARSET ?? NaN)) {
    case 0: return 'win1252'
    case 77: return 'macroman'
    case 161: return 'win1253'
    case 162: return 'win1254'
    case 163: return 'win1258'
    case 177: return 'win1255'
    case 178: return 'win1256'
    case 186: return 'win1257'
    case 204: return 'win1251'
    case 238: return 'win1250'
    case 255: return 'cp437'
    default: return undefined
  }
}

export function isWindowsFnt(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 118) return false
  const view = new DataView(buffer)
  const version = view.getUint16(0, true)
  if (version !== 0x0100 && version !== 0x0200 && version !== 0x0300) return false
  const dfSize = view.getUint32(2, true)
  // dfSize should match or be close to the buffer length
  if (dfSize === buffer.byteLength) return true
  // For .fnt extracted from .fon, dfSize might not match the buffer exactly
  // but should be reasonable (not wildly off)
  if (dfSize > 0 && dfSize <= buffer.byteLength && dfSize > 100) return true
  return false
}

function readNullTermString(bytes: Uint8Array, offset: number, maxLen: number): string {
  let end = offset
  const limit = Math.min(offset + maxLen, bytes.length)
  while (end < limit && bytes[end] !== 0) end++
  return new TextDecoder('latin1').decode(bytes.subarray(offset, end))
}
