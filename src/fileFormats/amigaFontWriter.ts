// Write Amiga bitmap font files (Hunk executable with DiskFontHeader + TextFont).
//
// Output: a single Amiga hunk file for one font size, suitable for placing
// in a font directory (e.g., Anna/10). All integers are big-endian.
//
// Layout within HUNK_DATA:
//   [0..3]:     Return code (70FF 4E75)
//   [4..17]:    Node (ln_Succ, ln_Pred, ln_Type=0x0C, ln_Pri, ln_Name)
//   [18..19]:   dfh_FileID (0x0F80)
//   [20..21]:   dfh_Revision (0)
//   [22..25]:   dfh_Segment (0)
//   [26..57]:   dfh_Name (32 bytes)
//   [58..109]:  TextFont (tf_Message + fields)
//   [110..153]: ColorTextFont fields, for a color font
//   then:       ColorFontColors and color table, for a color font
//   then:       CharLoc, CharSpace, CharKern, CharData (one bitmap per color bit)
//
// Also writes the accompanying `.font` directory file (FontDirHeader +
// TFontContents entries) that makes the font visible to diskfont.library.

import { bpr, getBit, setBit, glyphByteSize } from '../bitUtils'
import type { FontWriteData } from '../fontSave'
import { type FontColor, inkIndex, isFullText } from '../fontColor'

type AmigaFontData = FontWriteData & { color?: FontColor }

const FSF_COLORFONT = 0x40

/** Bitplanes needed for a font's colors. */
function planeCount(color?: FontColor): number {
  return color ? Math.max(1, 32 - Math.clz32(color.palette.length - 1)) : 1
}

/** 0x0RGB, the nearest color with 4 bits per channel. The Amiga has no opacity. */
function amigaColor(rgba: number): number {
  const channel = (shift: number) => Math.round(((rgba >>> shift) & 255) / 17)
  return channel(24) << 8 | channel(16) << 4 | channel(8)
}

export function writeAmigaFont(params: AmigaFontData): Uint8Array {
  const {
    fontData, glyphWidth, glyphHeight, startChar, glyphCount,
    glyphMeta, baseline, fontName, meta, color,
  } = params

  const rowBytes = bpr(glyphWidth)
  const bpg = glyphByteSize(glyphWidth, glyphHeight)
  const loChar = startChar
  const hiChar = startChar + glyphCount - 1
  // tf_LoChar/tf_HiChar are bytes; wrapping them silently would produce a
  // font whose visible range differs from the source.
  if (hiChar > 255) {
    throw new Error(`Amiga fonts support at most 256 glyphs (char range ${loChar}..${hiChar})`)
  }
  const numChars = glyphCount
  const numEntries = numChars + 1 // +1 for replacement glyph

  // Determine per-glyph pixel widths and advance widths
  const bitWidths: number[] = []
  const advanceWidths: number[] = []
  const kerns: number[] = []
  let isProportional = false
  let maxAdvance = 0

  for (let i = 0; i < numChars; i++) {
    const gm = glyphMeta?.[i]
    const advW = gm?.dwidth?.[0] ?? glyphWidth

    // Find rightmost pixel
    let rightmost = 0
    const glyphBase = i * bpg
    for (let y = 0; y < glyphHeight; y++) {
      for (let x = glyphWidth - 1; x >= rightmost; x--) {
        if (getBit(fontData, glyphBase + y * rowBytes, x)) {
          rightmost = x + 1
          break
        }
      }
    }
    const bitW = Math.max(rightmost, 1)
    bitWidths.push(bitW)
    advanceWidths.push(Math.max(advW, 1))
    kerns.push(0)
    if (advW !== advanceWidths[0]) isProportional = true
    if (advW > maxAdvance) maxAdvance = advW
  }

  // Replacement glyph (empty)
  bitWidths.push(glyphWidth)
  advanceWidths.push(glyphWidth)
  kerns.push(0)

  // Build bitmap raster — all glyphs side by side
  // CharLoc uses bit offsets, so we pack tightly
  const bitOffsets: number[] = []
  let totalBits = 0
  for (let i = 0; i < numEntries; i++) {
    bitOffsets.push(totalBits)
    totalBits += bitWidths[i]
  }
  const modulo = Math.ceil(totalBits / 8)
  // Pad modulo to even (word-aligned)
  const paddedModulo = (modulo + 1) & ~1

  // A color font has one bitmap for each bit of a color number
  const depth = planeCount(color)
  const planeSize = paddedModulo * glyphHeight
  const bitmapSize = planeSize * depth
  const bitmap = new Uint8Array(bitmapSize)

  for (let i = 0; i < numChars; i++) {
    const glyphBase = i * bpg
    const bitOff = bitOffsets[i]
    const bitW = bitWidths[i]

    for (let y = 0; y < glyphHeight; y++) {
      const srcRow = glyphBase + y * rowBytes
      const dstRowBase = y * paddedModulo
      for (let px = 0; px < bitW; px++) {
        if (!getBit(fontData, srcRow, px)) continue
        const index = color ? inkIndex(color, (i * glyphHeight + y) * glyphWidth + px) : 1
        for (let plane = 0; plane < depth; plane++) {
          if (index >> plane & 1) setBit(bitmap, plane * planeSize + dstRowBase, bitOff + px)
        }
      }
    }
  }

  // Calculate data layout offsets (within hunk data)
  const colorFontColorsOff = 154 // DiskFontHeader (4+14+4+4+32) + ColorTextFont (96)
  const colorTableOff = colorFontColorsOff + 8
  const headerSize = color
    ? colorTableOff + color.palette.length * 2
    : 110 // DiskFontHeader + TextFont (52)
  const charLocSize = numEntries * 4
  const charSpaceSize = isProportional ? numEntries * 2 : 0
  const charKernSize = isProportional ? numEntries * 2 : 0

  const charLocOff = headerSize
  const charSpaceOff = charLocOff + charLocSize
  const charKernOff = charSpaceOff + charSpaceSize
  const charDataOff = charKernOff + charKernSize

  const totalDataSize = charDataOff + bitmapSize
  // Pad to longword boundary
  const paddedDataSize = (totalDataSize + 3) & ~3

  // Build hunk data
  const hunkData = new Uint8Array(paddedDataSize)
  const hv = new DataView(hunkData.buffer)

  // Return code
  hunkData[0] = 0x70; hunkData[1] = 0xFF; hunkData[2] = 0x4E; hunkData[3] = 0x75

  // Node
  // ln_Succ, ln_Pred = 0
  hunkData[12] = 0x0C // ln_Type = NT_FONT
  // ln_Pri = 0
  hv.setUint32(14, 26, false) // ln_Name -> offset 26 (dfh_Name)

  // DiskFontHeader
  hv.setUint16(18, 0x0F80, false) // dfh_FileID
  // dfh_Revision = 0, dfh_Segment = 0

  // dfh_Name (32 bytes at offset 26)
  const name = fontName || meta?.family || 'Font'
  for (let i = 0; i < Math.min(31, name.length); i++) {
    hunkData[26 + i] = name.charCodeAt(i) & 0xFF
  }

  // TextFont (starts at offset 58)
  const tf = 58
  // tf_Message: Node (14 bytes) + ReplyPort (4) + Length (2) = 20 bytes, all zeros
  hv.setUint16(tf + 20, glyphHeight, false) // tf_YSize
  hunkData[tf + 22] = color ? FSF_COLORFONT : 0 // tf_Style
  hunkData[tf + 23] = (isProportional ? 0x20 : 0x00) | 0x40 | 0x02 // FPF_PROPORTIONAL | FPF_DESIGNED | FPF_DISKFONT
  hv.setUint16(tf + 24, maxAdvance, false) // tf_XSize
  hv.setUint16(tf + 26, Math.max(0, baseline - 1), false) // tf_Baseline (the row the letters stand on)
  hv.setUint16(tf + 28, 1, false) // tf_BoldSmear
  // tf_Accessors = 0
  hunkData[tf + 32] = loChar & 0xFF // tf_LoChar
  hunkData[tf + 33] = hiChar & 0xFF // tf_HiChar
  hv.setUint32(tf + 34, charDataOff, false) // tf_CharData
  hv.setUint16(tf + 38, paddedModulo, false) // tf_Modulo
  hv.setUint32(tf + 40, charLocOff, false) // tf_CharLoc
  hv.setUint32(tf + 44, isProportional ? charSpaceOff : 0, false) // tf_CharSpace
  hv.setUint32(tf + 48, isProportional ? charKernOff : 0, false) // tf_CharKern

  if (color) {
    hv.setUint16(tf + 52, 1, false) // ctf_Flags: CT_COLORFONT
    hunkData[tf + 54] = depth // ctf_Depth
    // ctf_FgColor: the one color that changes with the pen. Without one, -1 becomes 0xFF
    hunkData[tf + 55] = color.palette.findIndex(isFullText)
    hunkData[tf + 56] = 0 // ctf_Low
    hunkData[tf + 57] = (1 << depth) - 1 // ctf_High
    hunkData[tf + 58] = 0xFF // ctf_PlanePick: every bit has a plane
    // ctf_PlaneOnOff = 0
    hv.setUint32(tf + 60, colorFontColorsOff, false) // ctf_ColorFontColors
    for (let plane = 0; plane < depth; plane++) {
      hv.setUint32(tf + 64 + plane * 4, charDataOff + plane * planeSize, false) // ctf_CharData
    }
    hv.setUint16(colorFontColorsOff + 2, color.palette.length, false) // cfc_Count
    hv.setUint32(colorFontColorsOff + 4, colorTableOff, false) // cfc_ColorTable
    color.palette.forEach((c, i) => hv.setUint16(colorTableOff + i * 2, amigaColor(c.rgba), false))
  }

  // CharLoc table: {bitOffset: u16, bitWidth: u16} per entry
  for (let i = 0; i < numEntries; i++) {
    if (bitOffsets[i] > 0xFFFF) {
      throw new Error('Amiga font bitmap data too large (CharLoc bit offsets are 16-bit)')
    }
    hv.setUint16(charLocOff + i * 4, bitOffsets[i], false)
    hv.setUint16(charLocOff + i * 4 + 2, bitWidths[i], false)
  }

  // CharSpace table (proportional only)
  if (isProportional) {
    for (let i = 0; i < numEntries; i++) {
      hv.setInt16(charSpaceOff + i * 2, advanceWidths[i], false)
    }
  }

  // CharKern table (proportional only)
  if (isProportional) {
    for (let i = 0; i < numEntries; i++) {
      hv.setInt16(charKernOff + i * 2, kerns[i], false)
    }
  }

  // Bitmap data
  hunkData.set(bitmap, charDataOff)

  // Build relocation table for pointer fields
  // Offsets within hunk data that need HUNK_RELOC32 fixup:
  const relocOffsets = [
    14,       // ln_Name
    tf + 34,  // tf_CharData
    tf + 40,  // tf_CharLoc
  ]
  if (isProportional) {
    relocOffsets.push(tf + 44) // tf_CharSpace
    relocOffsets.push(tf + 48) // tf_CharKern
  }
  if (color) {
    relocOffsets.push(tf + 60) // ctf_ColorFontColors
    for (let plane = 0; plane < depth; plane++) relocOffsets.push(tf + 64 + plane * 4) // ctf_CharData
    relocOffsets.push(colorFontColorsOff + 4) // cfc_ColorTable
  }

  // Build HUNK_RELOC32 section
  // Format: count:u32, hunkNum:u32, offsets...:u32[], terminated by count=0
  const relocSize = 4 + 4 + relocOffsets.length * 4 + 4 // count + hunkNum + offsets + terminator

  // Assemble the complete file
  // HUNK_HEADER: magic, 0 (no libs), 1 (table size), 0 (first), 0 (last), size
  // HUNK_DATA: size, data
  // HUNK_RELOC32: relocs
  // HUNK_END
  const hunkHeaderSize = 6 * 4 // 6 longwords
  const hunkDataHeader = 2 * 4 // type + size
  const hunkEndSize = 4

  const totalFileSize = hunkHeaderSize + hunkDataHeader + paddedDataSize + 4 + relocSize + hunkEndSize

  const file = new Uint8Array(totalFileSize)
  const fv = new DataView(file.buffer)
  let pos = 0

  // HUNK_HEADER
  fv.setUint32(pos, 0x000003F3, false); pos += 4 // magic
  fv.setUint32(pos, 0, false); pos += 4           // no resident libs
  fv.setUint32(pos, 1, false); pos += 4           // table size
  fv.setUint32(pos, 0, false); pos += 4           // first hunk
  fv.setUint32(pos, 0, false); pos += 4           // last hunk
  fv.setUint32(pos, paddedDataSize / 4, false); pos += 4 // hunk size in longwords

  // HUNK_DATA
  fv.setUint32(pos, 0x000003E9, false); pos += 4 // HUNK_DATA
  fv.setUint32(pos, paddedDataSize / 4, false); pos += 4 // data size in longwords
  file.set(hunkData, pos); pos += paddedDataSize

  // HUNK_RELOC32
  fv.setUint32(pos, 0x000003EC, false); pos += 4 // HUNK_RELOC32
  fv.setUint32(pos, relocOffsets.length, false); pos += 4 // count
  fv.setUint32(pos, 0, false); pos += 4 // hunk number
  for (const off of relocOffsets) {
    fv.setUint32(pos, off, false); pos += 4
  }
  fv.setUint32(pos, 0, false); pos += 4 // terminator

  // HUNK_END
  fv.setUint32(pos, 0x000003F2, false)

  return file
}

// --- .font directory file ---

/** Sanitized base name shared by the .font file and its size-file paths. */
export function amigaFontBaseName(fontName: string): string {
  const cleaned = (fontName || 'font').replace(/[^A-Za-z0-9 _\-]/g, '').trim()
  return cleaned.length > 0 ? cleaned.slice(0, 28) : 'font'
}

/** Files are named by height, with the number of colors added for a color font: "8" or "8.16C". */
function sizeFileName({ glyphHeight, color }: AmigaFontData): string {
  return color ? `${glyphHeight}.${1 << planeCount(color)}C` : String(glyphHeight)
}

/**
 * Write the `.font` directory file (FontContentsHeader + FontContents entry)
 * that references the size-suffixed hunk font. diskfont.library reads this
 * to enumerate the font; see docs/formats/Amiga-font.md. Big-endian:
 *
 *   UWORD fch_FileID     = $0F00
 *   UWORD fch_NumEntries
 *   FontContents[fch_NumEntries] (260 bytes each):
 *     char  fc_FileName[256]   null-terminated, relative to FONTS:
 *     UWORD fc_YSize
 *     UBYTE fc_Style
 *     UBYTE fc_Flags
 */
export function writeAmigaFontIndex(params: AmigaFontData): Uint8Array {
  const { glyphWidth, glyphHeight, startChar, glyphCount, glyphMeta, fontName } = params

  if (glyphCount < 1) throw new Error('Amiga font index requires at least one glyph')
  const hiChar = startChar + glyphCount - 1
  if (startChar < 0 || hiChar > 255) {
    throw new Error(`Amiga font index supports character codes 0..255 (got ${startChar}..${hiChar})`)
  }

  const baseName = amigaFontBaseName(fontName)
  const entryPath = `${baseName}/${sizeFileName(params)}`
  const isProportional = (glyphMeta?.some(g => g?.dwidth?.[0] != null && g.dwidth[0] !== glyphWidth)) ?? false

  const HEADER_SIZE = 4      // UWORD fch_FileID + UWORD fch_NumEntries
  const NAME_SIZE = 256      // fc_FileName (MAXFONTPATH)
  const ENTRY_SIZE = NAME_SIZE + 4
  const out = new Uint8Array(HEADER_SIZE + ENTRY_SIZE)
  const view = new DataView(out.buffer)

  view.setUint16(0, 0x0F00, false)          // fch_FileID (FCH_ID)
  view.setUint16(2, 1, false)               // fch_NumEntries

  const e = HEADER_SIZE
  out.set(new TextEncoder().encode(entryPath.slice(0, NAME_SIZE - 1)), e)  // fc_FileName, null-terminated
  view.setUint16(e + NAME_SIZE, glyphHeight, false)                        // fc_YSize
  out[e + NAME_SIZE + 2] = params.color ? FSF_COLORFONT : 0                // fc_Style
  out[e + NAME_SIZE + 3] = (isProportional ? 0x20 : 0x00) | 0x40 | 0x02    // fc_Flags: PROPORTIONAL?, DESIGNED, DISKFONT

  return out
}

/**
 * Build the full Amiga installation file set for one font size:
 * the `.font` directory entry plus the size-suffixed hunk font.
 * Paths follow the standard FONTS: drawer layout.
 */
export function buildAmigaFontDirectory(data: AmigaFontData): { path: string; data: Uint8Array }[] {
  const baseName = amigaFontBaseName(data.fontName)
  return [
    { path: `Fonts/${baseName}.font`, data: writeAmigaFontIndex(data) },
    { path: `Fonts/${baseName}/${sizeFileName(data)}`, data: writeAmigaFont(data) },
  ]
}
