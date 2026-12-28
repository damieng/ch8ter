// Parse FZX proportional font files (ZX Spectrum).
//
// Format:
//   Header (3 bytes): height, tracking, lastchar
//   Char table: (lastchar - 32 + 1) entries of 3 bytes each + final 2-byte offset
//     - offset (2 bytes LE, top 2 bits = kern) RELATIVE TO the offset word's own position
//     - shift_width (1 byte): (shift << 4) | (width - 1)
//   Char definitions: variable-length bitmap rows (1 byte/row for width<=8, 2 for 9-16)

import type { GlyphMeta } from './bdfParser'
import { bpr, getBit, setBit, glyphByteSize } from '../bitUtils'

export interface FzxParseResult {
  fontData: Uint8Array
  startChar: number
  glyphWidth: number
  glyphHeight: number
  populated: Set<number>
  glyphMeta: (GlyphMeta | null)[]
  tracking: number
}

export function parseFzx(buf: ArrayBuffer): FzxParseResult {
  const bytes = new Uint8Array(buf)
  if (bytes.length < 5) throw new Error('File too small to be an FZX font')

  const height = bytes[0]
  const tracking = (bytes[1] << 24) >> 24
  const lastChar = bytes[2]

  if (height === 0) throw new Error('FZX font has zero height')
  if (lastChar < 32) throw new Error('FZX lastChar must be >= 32')

  const numChars = lastChar - 32 + 1
  const tableEnd = 3 + numChars * 3 + 2 // header + entries + final word

  if (bytes.length < tableEnd)
    throw new Error('FZX file truncated in character table')

  // Parse character table — each entry's offset is relative to that entry's position
  const chars: { absDataPos: number; kern: number; shift: number; width: number }[] = []

  for (let i = 0; i < numChars; i++) {
    const entryPos = 3 + i * 3
    const rawOffset = bytes[entryPos] | (bytes[entryPos + 1] << 8)
    const kern = (rawOffset >> 14) & 3
    const offset = rawOffset & 0x3FFF
    const sw = bytes[entryPos + 2]
    const shift = (sw >> 4) & 0x0F
    const width = (sw & 0x0F) + 1

    if (offset === 0) {
      chars.push({ absDataPos: -1, kern, shift, width })
    } else {
      chars.push({ absDataPos: entryPos + offset, kern, shift, width })
    }
  }

  // Final word — offset relative to its own position
  const finalPos = 3 + numChars * 3
  const finalRaw = bytes[finalPos] | (bytes[finalPos + 1] << 8)
  const absEndPos = finalPos + (finalRaw & 0x3FFF)

  // Find max width across all characters for the fixed-width grid
  let maxWidth = 0
  for (const c of chars) {
    const totalWidth = c.kern + c.width
    if (totalWidth > maxWidth) maxWidth = totalWidth
  }
  if (maxWidth === 0) maxWidth = 8

  // Build font data
  const rowBytes = bpr(maxWidth)
  const bpg = glyphByteSize(maxWidth, height)
  const fontData = new Uint8Array(numChars * bpg)
  const populated = new Set<number>()
  const glyphMeta: (GlyphMeta | null)[] = new Array(numChars).fill(null)

  for (let i = 0; i < numChars; i++) {
    const c = chars[i]
    if (c.absDataPos < 0) {
      glyphMeta[i] = { dwidth: [c.kern + c.width + tracking, 0] }
      continue
    }

    // End of this glyph's data = the next glyph that actually has data
    // (an offset-0 blank entry has none, so look past it), or the final word.
    let nextAbsPos = absEndPos
    for (let j = i + 1; j < numChars; j++) {
      if (chars[j].absDataPos >= 0) { nextAbsPos = chars[j].absDataPos; break }
    }
    const dataLen = nextAbsPos - c.absDataPos

    const charBytesPerRow = c.width <= 8 ? 1 : 2
    const numRows = dataLen > 0 ? Math.floor(dataLen / charBytesPerRow) : 0
    if (numRows === 0) {
      // A glyph with no bitmap rows (a space) still has an advance width
      glyphMeta[i] = { dwidth: [c.kern + c.width + tracking, 0] }
      continue
    }

    populated.add(i)
    const glyphOffset = i * bpg

    // Per-glyph metadata with BDF meanings: bbx = [width, height, xoff, yoff], yoff measured
    // up from the bottom of the cell (FZX has no baseline field)
    glyphMeta[i] = {
      bbx: [c.width, numRows, c.kern, height - c.shift - numRows],
      dwidth: [c.kern + c.width + tracking, 0],
    }

    // Copy bitmap rows into the fixed-width grid
    for (let row = 0; row < numRows && (c.shift + row) < height; row++) {
      const srcPos = c.absDataPos + row * charBytesPerRow
      if (srcPos + charBytesPerRow > bytes.length) break

      const y = c.shift + row
      const dstRowStart = glyphOffset + y * rowBytes

      // Read source pixels (MSB = leftmost)
      for (let px = 0; px < c.width; px++) {
        if (getBit(bytes, srcPos, px)) {
          setBit(fontData, dstRowStart, c.kern + px)
        }
      }
    }
  }

  return {
    fontData,
    startChar: 32,
    glyphWidth: maxWidth,
    glyphHeight: height,
    populated,
    glyphMeta,
    tracking,
  }
}
