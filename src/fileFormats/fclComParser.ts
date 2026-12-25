// Parse font loaders for the HP 100LX and 200LX palmtops, made by Gilles Kohl's
// FCL (Font Compiler and Loader). The program is read, never run: its fonts
// are a list of records after the loader's code and sign-on message.
// Layout: docs/formats/HP-FCL-COM.md

import type { Charset } from '../charsets'
import { bpr } from '../bitUtils'

export interface FclComParseResult {
  fontData: Uint8Array
  startChar: number
  glyphWidth: number
  glyphHeight: number
  baseline: number
  /** Characters the file defines. The palmtop keeps its own glyphs for the rest. */
  populated: Set<number>
  detectedCharset: Charset
}

const SIGNATURE = 'GK94'
const BANNER = 'FCL font loader V'
const BANNER_OFFSET = 0x240
const RECORDS = 0x261
const GLYPHS = 256

const GLYPH = 0
const FONT = 1
const END = 0xFF

/** The palmtop's own font numbers. */
const CELLS: Record<number, { width: number; height: number; baseline: number }> = {
  1: { width: 6, height: 8, baseline: 7 },    // HP 95LX graphics text
  2: { width: 16, height: 12, baseline: 10 }, // 40×16 text
  4: { width: 8, height: 8, baseline: 7 },    // 80×25 text
  8: { width: 10, height: 11, baseline: 9 },  // 64×18 text
}

/** Codepages are stored as BCD. Ch8ter has no CP852 table, so those open as CP437. */
const CODEPAGES: Record<number, Charset> = {
  0x000: 'cp437', // applies to any codepage
  0x437: 'cp437',
  0x850: 'cp850',
  0x852: 'cp437',
  0x860: 'cp860',
  0x863: 'cp863',
  0x865: 'cp865',
}

function hasText(bytes: Uint8Array, offset: number, text: string): boolean {
  return [...text].every((c, i) => bytes[offset + i] === c.charCodeAt(0))
}

export function isFclCom(buf: ArrayBuffer): boolean {
  const bytes = new Uint8Array(buf)
  return bytes[0] === 0xE9 && hasText(bytes, 3, SIGNATURE) && hasText(bytes, BANNER_OFFSET, BANNER)
}

/** Every font in the loader. A font can be split over several font records. */
export function parseFclCom(buf: ArrayBuffer): FclComParseResult[] {
  if (!isFclCom(buf)) throw new Error('Not an HP palmtop FCL font loader')
  const view = new DataView(buf)
  const fonts = new Map<string, FclComParseResult>()
  let font: FclComParseResult | undefined
  let pos = RECORDS
  const need = (size: number) => {
    if (pos + size > buf.byteLength) throw new Error('The font records are truncated')
  }

  for (;;) {
    need(2)
    const code = view.getUint8(pos)
    const kind = view.getUint8(pos + 1)
    pos += 2
    if (kind === END) break
    if (kind === FONT) {
      need(4)
      const codepage = view.getUint16(pos, true)
      const cell = CELLS[code]
      if (!cell || view.getUint16(pos + 2, true) !== cell.height) throw new Error(`Unknown palmtop font: ${code}`)
      if (!(codepage in CODEPAGES)) throw new Error(`Unknown codepage: ${codepage.toString(16)}`)
      pos += 4
      const key = `${code}:${codepage}`
      font = fonts.get(key)
      if (!font) {
        font = {
          fontData: new Uint8Array(GLYPHS * cell.height * bpr(cell.width)),
          startChar: 0,
          glyphWidth: cell.width,
          glyphHeight: cell.height,
          baseline: cell.baseline,
          populated: new Set(),
          detectedCharset: CODEPAGES[codepage],
        }
        fonts.set(key, font)
      }
    } else if (kind === GLYPH) {
      if (!font) throw new Error('A glyph comes before the first font')
      const { glyphWidth, glyphHeight, fontData } = font
      need(glyphHeight * 2)
      const rowBytes = bpr(glyphWidth)
      for (let y = 0; y < glyphHeight; y++, pos += 2) {
        // Rows are always two bytes. Bits past the cell's width mean nothing
        const row = view.getUint16(pos) & (0xFFFF << (16 - glyphWidth))
        const out = (code * glyphHeight + y) * rowBytes
        fontData[out] = row >> 8
        if (rowBytes === 2) fontData[out + 1] = row & 0xFF
      }
      font.populated.add(code)
    } else {
      throw new Error(`Unknown font record: ${kind}`)
    }
  }
  return [...fonts.values()].filter(f => f.populated.size > 0)
}
