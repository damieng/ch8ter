// Parse Amiga bitmap font files (individual size files from font directories).
//
// These files are Amiga Hunk executables containing a DiskFontHeader + TextFont
// structure followed by bitmap data, character location table, and optional
// spacing/kerning tables. All integers are big-endian.
//
// Hunk wrapper:
//   HUNK_HEADER (0x000003F3) + table info + HUNK_DATA + data + optional HUNK_RELOC32 + HUNK_END
//
// DiskFontHeader layout within hunk data:
//   [0..3]:   Return code (70FF 4E75 = moveq #-1,d0; rts)
//   [4..17]:  Node (ln_Succ, ln_Pred, ln_Type, ln_Pri, ln_Name)
//   [18..19]: dfh_FileID (0x0F80)
//   [20..21]: dfh_Revision
//   [22..25]: dfh_Segment (0 on disk)
//   [26..57]: dfh_Name (32 bytes, null-padded)
//   [58..]:   TextFont structure (tf_Message + font fields)
//
// TextFont fields (relative to offset 58):
//   [+0..+19]:  tf_Message (Node + ReplyPort + Length)
//   [+20..+21]: tf_YSize (height)
//   [+22]:      tf_Style
//   [+23]:      tf_Flags
//   [+24..+25]: tf_XSize (nominal width)
//   [+26..+27]: tf_Baseline
//   [+28..+29]: tf_BoldSmear
//   [+30..+31]: tf_Accessors
//   [+32]:      tf_LoChar
//   [+33]:      tf_HiChar
//   [+34..+37]: tf_CharData (offset to bitmap)
//   [+38..+39]: tf_Modulo (bytes per bitmap row)
//   [+40..+43]: tf_CharLoc (offset to location table)
//   [+44..+47]: tf_CharSpace (offset to spacing table, or 0)
//   [+48..+51]: tf_CharKern (offset to kerning table, or 0)
//
// Colour fonts (FSF_COLORFONT in tf_Style) extend this to a ColorTextFont:
//   [+52..+53]: ctf_Flags (1 = colour table, 2 = greyscale, 4 = antialiased)
//   [+54]:      ctf_Depth (number of bitplanes)
//   [+55]:      ctf_FgColor (colour replaced by the text pen, 0xFF for none)
//   [+56]:      ctf_Low (lowest colour used)
//   [+57]:      ctf_High (highest colour used)
//   [+58]:      ctf_PlanePick (which bits of a colour have a plane)
//   [+59]:      ctf_PlaneOnOff (value of the bits that don't)
//   [+60..+63]: ctf_ColorFontColors (offset to the colour table's header)
//   [+64..+95]: ctf_CharData (offsets to 8 bitplanes, each laid out like tf_CharData)
//
// ColorFontColors:
//   [+0..+1]:   cfc_Reserved
//   [+2..+3]:   cfc_Count
//   [+4..+7]:   cfc_ColorTable (offset to cfc_Count 0x0RGB words, from colour 0)

import type { GlyphMeta, FontMeta } from './bdfParser'
import { bpr, getBit, setBit, glyphByteSize } from '../bitUtils'
import { type FontColor, type PaletteColor, TRANSPARENT } from '../fontColor'

export interface AmigaFontParseResult {
  fontData: Uint8Array
  /** Only for a colour font. */
  color?: FontColor
  startChar: number
  glyphWidth: number
  glyphHeight: number
  populated: Set<number>
  glyphMeta: (GlyphMeta | null)[]
  baseline: number
  meta: FontMeta
}

const HUNK_HEADER = 0x000003F3
const FSF_COLORFONT = 0x40
const CT_ANTIALIAS = 4
const MAX_PLANES = 8

function extractHunkData(buf: ArrayBuffer): Uint8Array {
  const view = new DataView(buf)
  const bytes = new Uint8Array(buf)

  if (bytes.length < 32) throw new Error('File too small')
  if (view.getUint32(0, false) !== HUNK_HEADER)
    throw new Error('Not an Amiga hunk file (missing HUNK_HEADER)')

  // Skip resident library names (list of longword-counted strings, terminated by 0)
  let pos = 4
  while (pos + 4 <= bytes.length && view.getUint32(pos, false) !== 0) {
    const nameLen = view.getUint32(pos, false)
    pos += 4 + nameLen * 4
  }
  pos += 4 // skip the 0 terminator

  // Table size, first/last hunk
  pos += 4 // tableSize
  pos += 4 // firstHunk
  const lastHunk = view.getUint32(pos, false); pos += 4

  // Skip hunk size entries
  pos += (lastHunk + 1) * 4

  // Read HUNK_DATA or HUNK_CODE
  const hunkType = view.getUint32(pos, false); pos += 4
  if (hunkType !== 0x000003E9 && hunkType !== 0x000003EA)
    throw new Error(`Expected HUNK_DATA/HUNK_CODE, got 0x${hunkType.toString(16)}`)

  const dataSize = view.getUint32(pos, false); pos += 4
  return bytes.slice(pos, pos + dataSize * 4)
}

interface Planes {
  /** Where each bitmap starts and the bit of a pixel's colour it holds. */
  bitmaps: { offset: number; bit: number }[]
  /** Colour bits that every inked pixel has. */
  always: number
}

/**
 * The bitmaps that make up the glyphs. A plain font has one. In a colour font
 * each plane is one bit of a pixel's colour, and tf_CharData only repeats the
 * first, so on its own it holds an arbitrary part of each glyph.
 */
function readPlanes(view: DataView, tf: number, charData: number, isColor: boolean): Planes {
  const plain = { bitmaps: [{ offset: charData, bit: 1 }], always: 0 }
  if (!isColor) return plain
  const depth = Math.min(view.getUint8(tf + 54), MAX_PLANES)
  const all = (1 << depth) - 1
  // The stored planes fill the picked bits in order. Picking none makes no sense.
  const pick = (view.getUint8(tf + 58) & all) || all
  const bitmaps: Planes['bitmaps'] = []
  let next = tf + 64
  for (let bit = 1; bit <= all; bit <<= 1) {
    if (!(pick & bit)) continue
    const offset = view.getUint32(next, false)
    if (offset) bitmaps.push({ offset, bit })
    next += 4
  }
  return bitmaps.length > 0 ? { bitmaps, always: view.getUint8(tf + 59) & all & ~pick } : plain
}

/** The palette of a colour font whose glyphs use colours up to `highest`. */
function readColors(view: DataView, tf: number, highest: number): PaletteColor[] {
  const colours = 1 << Math.min(view.getUint8(tf + 54), MAX_PLANES)
  const header = view.getUint32(tf + 60, false)
  let table = 0
  let count = 0
  if (header && header + 8 <= view.byteLength) {
    table = view.getUint32(header + 4, false)
    count = Math.max(0, Math.min(view.getUint16(header + 2, false), colours, (view.byteLength - table) >> 1))
  }
  const size = Math.max(2, count, highest + 1)
  const palette: PaletteColor[] = [TRANSPARENT]
  const antialiased = (view.getUint16(tf + 52, false) & 0xF) === CT_ANTIALIAS
  for (let i = 1; i < size; i++) {
    if (i < count) {
      const rgb = view.getUint16(table + i * 2, false)
      const channel = (shift: number) => ((rgb >> shift) & 0xF) * 17
      palette.push({ rgba: (channel(8) * 0x1000000 + (channel(4) << 16 | channel(0) << 8 | 255)) >>> 0 })
    } else {
      // Without a table the shades run evenly from the first colour to the last
      const level = Math.round(i * 255 / Math.max(highest, colours - 1))
      palette.push(antialiased ? { rgba: level, text: true } : { rgba: (level * 0x1010100 + 255) >>> 0 })
    }
  }
  const text = view.getUint8(tf + 55)
  const replaced = text > 0 && text < size && text >= view.getUint8(tf + 56) && text <= view.getUint8(tf + 57)
  // The pen replaces this color outright
  if (replaced) palette[text] = { rgba: (palette[text].rgba | 255) >>> 0, text: true }
  return palette
}

export function parseAmigaFont(buf: ArrayBuffer): AmigaFontParseResult {
  const d = extractHunkData(buf)
  const view = new DataView(d.buffer, d.byteOffset, d.byteLength)

  // Verify dfh_FileID
  const fileId = view.getUint16(18, false)
  if (fileId !== 0x0F80)
    throw new Error(`Not an Amiga font file (dfh_FileID=0x${fileId.toString(16)}, expected 0x0F80)`)

  // Read font name
  const nameBytes = d.slice(26, 58)
  const nameEnd = nameBytes.indexOf(0)
  // Many fonts leave the name empty or pad it with spaces
  const fontName = String.fromCharCode(...nameBytes.slice(0, nameEnd < 0 ? 32 : nameEnd)).trim()

  // TextFont starts at offset 58
  const tf = 58
  const ySize     = view.getUint16(tf + 20, false)
  const style     = d[tf + 22]
  const flags     = d[tf + 23]
  const xSize     = view.getUint16(tf + 24, false)
  // tf_Baseline is the row the letters stand on, counted from 0
  const baseline  = Math.min(view.getUint16(tf + 26, false) + 1, ySize)
  const loChar    = d[tf + 32]
  const hiChar    = d[tf + 33]
  const charDataOff  = view.getUint32(tf + 34, false)
  const modulo       = view.getUint16(tf + 38, false)
  const charLocOff   = view.getUint32(tf + 40, false)
  const charSpaceOff = view.getUint32(tf + 44, false)
  const charKernOff  = view.getUint32(tf + 48, false)

  if (ySize === 0 || ySize > 256)
    throw new Error(`Invalid font height: ${ySize}`)
  if (hiChar < loChar)
    throw new Error('hiChar < loChar')

  const numChars = hiChar - loChar + 1
  const numEntries = numChars + 1 // +1 for replacement glyph

  // Validate offsets
  if (charLocOff + numEntries * 4 > d.length)
    throw new Error('CharLoc table out of bounds')
  const isColor = !!(style & FSF_COLORFONT) && d.length >= tf + 96
  const { bitmaps, always } = readPlanes(view, tf, charDataOff, isColor)
  if (bitmaps.some(({ offset }) => offset + modulo * ySize > d.length))
    throw new Error('CharData bitmap out of bounds')

  // Find max glyph width
  let maxWidth = 0
  for (let i = 0; i < numChars; i++) {
    const bitWidth = view.getUint16(charLocOff + i * 4 + 2, false)
    if (bitWidth > maxWidth) maxWidth = bitWidth
    if (charSpaceOff && charSpaceOff + (i + 1) * 2 <= d.length) {
      const space = view.getInt16(charSpaceOff + i * 2, false)
      if (space > maxWidth) maxWidth = space
    }
  }
  if (maxWidth <= 0) maxWidth = xSize > 0 ? xSize : 8

  // Extract glyphs
  const rowBytes = bpr(maxWidth)
  const bpg = glyphByteSize(maxWidth, ySize)
  const fontData = new Uint8Array(numChars * bpg)
  const pixels = isColor ? new Uint8Array(numChars * ySize * maxWidth) : null
  let highest = 0
  const populated = new Set<number>()
  const glyphMeta: (GlyphMeta | null)[] = new Array(numChars).fill(null)

  const isProportional = !!(flags & 0x20) // FPF_PROPORTIONAL

  for (let i = 0; i < numChars; i++) {
    const locEntry = charLocOff + i * 4
    const bitOffset = view.getUint16(locEntry, false)
    const bitWidth = view.getUint16(locEntry + 2, false)

    if (bitWidth <= 0) continue

    // Read optional spacing and kerning
    let advanceWidth = xSize
    let kern = 0
    if (charSpaceOff && charSpaceOff + (i + 1) * 2 <= d.length) {
      advanceWidth = view.getInt16(charSpaceOff + i * 2, false)
    }
    if (charKernOff && charKernOff + (i + 1) * 2 <= d.length) {
      kern = view.getInt16(charKernOff + i * 2, false)
    }

    let hasPixels = false
    const glyphBase = i * bpg

    for (let row = 0; row < ySize; row++) {
      const srcRow = row * modulo
      const dstRow = glyphBase + row * rowBytes
      for (let px = 0; px < bitWidth; px++) {
        const srcBit = bitOffset + px
        let colour = 0
        for (const { offset, bit } of bitmaps) {
          if (offset + srcRow + (srcBit >> 3) < d.length && getBit(d, offset + srcRow, srcBit)) colour |= bit
        }
        // Any colour but the background (pen 0) counts as ink
        if (colour === 0) continue
        setBit(fontData, dstRow, px)
        hasPixels = true
        if (pixels) {
          colour |= always
          pixels[(i * ySize + row) * maxWidth + px] = colour
          if (colour > highest) highest = colour
        }
      }
    }

    if (hasPixels) populated.add(i)

    glyphMeta[i] = {
      bbx: [bitWidth, ySize, 0, 0],
      dwidth: [isProportional ? (kern + advanceWidth) : advanceWidth, 0],
    }
  }

  return {
    fontData,
    color: pixels ? { pixels, palette: readColors(view, tf, highest) } : undefined,
    startChar: loChar,
    glyphWidth: maxWidth,
    glyphHeight: ySize,
    populated,
    glyphMeta,
    baseline,
    meta: {
      format: 'Amiga NFNT',
      family: fontName || undefined,
      fontAscent: baseline,
      fontDescent: ySize - baseline,
      properties: {
        AMIGA_STYLE: String(style),
        AMIGA_FLAGS: String(flags),
        AMIGA_XSIZE: String(xSize),
        AMIGA_BOLD_SMEAR: String(view.getUint16(tf + 28, false)),
      },
    },
  }
}

/** Check if an ArrayBuffer starts with Amiga HUNK_HEADER magic. */
export function isAmigaHunk(buf: ArrayBuffer): boolean {
  if (buf.byteLength < 32) return false
  const view = new DataView(buf)
  return view.getUint32(0, false) === HUNK_HEADER
}
