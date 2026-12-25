// Parse DOS .COM font loaders that install an 8x16 font through the VGA BIOS
// text-mode font override table: clySmic VGAFONT 4.04 and VFONT 4.36, and
// Milan Shah's COURDOS (Courier Font 1.1).
//
// The program is read, never run. It holds a 16-byte override table with a zero
// font pointer, and start-up code that stores the font's address in that pointer.
// Layout: docs/formats/DOS-VFONT-COM.md
//
// Following that store gives the font offset without any scanning for glyphs.
// VFONT also copies one of several other fonts over the default when a switch is
// given; those copies are found the same way.

export interface VfontComParseResult {
  fontData: Uint8Array
  startChar: number
  glyphWidth: number
  glyphHeight: number
  /** Name stored beside the font ("modern-s"), when the program has one. */
  fontName?: string
}

const HEIGHT = 16
const FONT_SIZE = 256 * HEIGHT
/** .COM files load at offset 100h, so an address in the code is a file offset + 100h. */
const ORG = 0x100

// Bytes per glyph 16, block 0, 256 glyphs from 0, pointer 0 (filled in at run
// time), 25 rows, BIOS modes 0-3, end of list.
const TABLE = [0x10, 0, 0, 1, 0, 0, 0, 0, 0, 0, 25, 0, 1, 2, 3, 0xff]
const TABLE_POINTER = 6

/** Offset of the first match in [from, to), or -1. A null byte matches anything. */
function find(data: Uint8Array, pattern: (number | null)[], from: number, to = data.length): number {
  const last = Math.min(to, data.length - pattern.length + 1)
  for (let i = from; i < last; i++) {
    if (pattern.every((b, k) => b === null || data[i + k] === b)) return i
  }
  return -1
}

const lo = (n: number) => n & 0xff
const hi = (n: number) => (n >> 8) & 0xff
const word = (data: Uint8Array, at: number) => data[at] | (data[at + 1] << 8)

/** The font must fit in the file, leave space blank and draw every ASCII letter and digit. */
function isFont(data: Uint8Array, offset: number): boolean {
  if (offset < 3 || offset + FONT_SIZE > data.length) return false
  const inked = (ch: number) =>
    data.subarray(offset + ch * HEIGHT, offset + (ch + 1) * HEIGHT).some(b => b !== 0)
  if (inked(0x20)) return false
  for (let ch = 0x30; ch <= 0x7a; ch++) {
    const alnum = ch <= 0x39 || (ch >= 0x41 && ch <= 0x5a) || ch >= 0x61
    if (alnum && !inked(ch)) return false
  }
  return true
}

function readName(data: Uint8Array, offset: number, length: number): string | undefined {
  if (offset < 3 || offset + length > data.length) return undefined
  const bytes = data.subarray(offset, offset + length)
  if (bytes.some(b => b < 0x20 || b > 0x7e)) return undefined
  return String.fromCharCode(...bytes).trim() || undefined
}

function findFonts(data: Uint8Array): { offset: number; name?: string }[] {
  // JMP near over the data to the start-up code
  if (data.length < FONT_SIZE + 0x40 || data[0] !== 0xe9) return []
  const code = 3 + word(data, 1)
  if (code >= data.length) return []

  const table = find(data, TABLE, 3, 0x100)
  if (table < 0 || table + TABLE.length > code) return []

  // LDS SI,ES:[00A8h]: the code reads the BIOS save pointer at 0040:00A8
  if (find(data, [0x26, 0xc5, 0x36, 0xa8, 0x00], code) < 0) return []

  // MOV WORD [pointer],font   or   MOV BX,pointer / MOV WORD [BX],font
  const pointer = table + TABLE_POINTER + ORG
  const direct = find(data, [0xc7, 0x06, lo(pointer), hi(pointer)], code)
  const viaBx = find(data, [0xbb, lo(pointer), hi(pointer), 0xc7, 0x07], code)
  const store = direct >= 0 ? direct + 4 : viaBx >= 0 ? viaBx + 5 : -1
  if (store < 0 || store + 2 > data.length) return []
  const address = word(data, store)
  if (!isFont(data, address - ORG)) return []

  const fonts: { offset: number; name?: string }[] = [{ offset: address - ORG }]

  // Each switch copies another font over the default, then its name over the default's:
  //   MOV DI,font / MOV SI,other / MOV CX,800h / REP MOVSW
  //   MOV DI,name / MOV SI,otherName / MOV CX,n / REP MOVSB
  const fontCopy = [0xbf, lo(address), hi(address), 0xbe, null, null, 0xb9, 0x00, 0x08, 0xf3, 0xa5]
  const nameCopy = [0xbf, null, null, 0xbe, null, null, 0xb9, null, 0x00, 0xf3, 0xa4]
  for (let at = find(data, fontCopy, code); at >= 0; at = find(data, fontCopy, at + 1)) {
    const offset = word(data, at + 4) - ORG
    if (!isFont(data, offset) || fonts.some(f => f.offset === offset)) continue
    const next = at + fontCopy.length
    const hasName = find(data, nameCopy, next, next + 1) === next
    if (hasName) fonts[0].name ??= readName(data, word(data, next + 1) - ORG, data[next + 7])
    fonts.push({
      offset,
      name: hasName ? readName(data, word(data, next + 4) - ORG, data[next + 7]) : undefined,
    })
  }
  return fonts.sort((a, b) => a.offset - b.offset)
}

export function isVfontCom(buf: ArrayBuffer): boolean {
  return findFonts(new Uint8Array(buf)).length > 0
}

/** Every font in the program, in file order. The first is the one loaded by default. */
export function parseVfontCom(buf: ArrayBuffer): VfontComParseResult[] {
  const data = new Uint8Array(buf)
  const fonts = findFonts(data)
  if (!fonts.length) throw new Error('No embedded font found in this VFONT-style .COM file')
  return fonts.map(({ offset, name }) => ({
    fontData: data.slice(offset, offset + FONT_SIZE),
    startChar: 0,
    glyphWidth: 8,
    glyphHeight: HEIGHT,
    ...(name ? { fontName: name } : {}),
  }))
}
