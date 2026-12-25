import { isAmigaHunk } from './amigaFontParser'
import type { FontMeta } from './bdfParser'

// Screen-code bitmaps have no magic bytes. Only assume a platform from an
// explicit file name or a strong structural match, never just a .bin size.
export type ScreenFormat = 'msx' | 'c64rom' | 'c64upper' | 'c64mixed'
export type C64Charset = 'c64' | 'c64upper'
export const C64_ROM = 'C64 Character ROM'
const C64_ROM_SIZE = 4096
export const MSX_FONT = 'MSX International'
export const MSX_BSAVE = 'MSX BSAVE'

/** Keep the platform/bank in names for file extensions shared with raw and DOS fonts. */
export function screenOutputBase(base: string, key: string) {
  const suffix = key === 'msx' ? '-msx' : key === 'c64rom' ? '-c64'
    : key === 'c64upper' ? '.upper' : key === 'c64mixed' ? '.both' : ''
  return suffix ? base.replace(/(?:-msx|-c64|\.upper|\.both)+$/i, '') + suffix : base
}

export function screenFormat(name: string, buf: ArrayBuffer): ScreenFormat | undefined {
  const file = name.toLowerCase().split(/[\\/]/).pop()!
  if (file.endsWith('.msx') || file.endsWith('.alf') || (buf.byteLength === 2048 && /(?:^|[._ -])msx\.(fnt|bin)$/.test(file))) return 'msx'
  // An Amiga colour font 64 pixels tall with 16 colours or more is also a "64C"
  const is64c = file.endsWith('.64c') && !isAmigaHunk(buf)
  // A .64c this size is a whole character ROM, saved without a load address
  if (is64c && buf.byteLength === C64_ROM_SIZE) return 'c64rom'
  if (is64c)
    return /(?:^|[._ -])(upper|uppercase|graphics)\.64c$/.test(file) ? 'c64upper' : 'c64mixed'
  if (file === 'chargen' || file.endsWith('.rom')) return 'c64rom'
  if (buf.byteLength !== C64_ROM_SIZE) return
  if (/(?:^|[._ -])(?:c64|chargen|c64rom)\.bin$/.test(file)) return 'c64rom'
  if (!file.endsWith('.bin')) return
  // A standard character ROM has two banks with 128 inverse characters
  // each. Allow a handful of hand-edited rows in either bank.
  const bytes = new Uint8Array(buf)
  for (const offset of [0, 2048]) {
    let exceptions = 0
    for (let i = offset; i < offset + 1024; i++) {
      if (bytes[i] + bytes[i + 1024] !== 255 && ++exceptions > 8) return
    }
  }
  return 'c64rom'
}

const MSX_FONT_SIZE = 2048
export const BSAVE_HEADER = 7

/**
 * MSX programs such as Graphos III save fonts with BASIC's BSAVE, which puts
 * FE and the start, end and run addresses in front. Whatever follows the end
 * address is left over from the disk sector.
 */
function msxFontBytes(buf: ArrayBuffer): { fontData: Uint8Array; meta: FontMeta } {
  if (buf.byteLength === MSX_FONT_SIZE)
    return { fontData: new Uint8Array(buf.slice(0)), meta: { format: MSX_FONT, properties: {} } }
  if (buf.byteLength >= BSAVE_HEADER + MSX_FONT_SIZE) {
    const view = new DataView(buf)
    const start = view.getUint16(1, true)
    if (view.getUint8(0) === 0xFE && view.getUint16(3, true) - start + 1 === MSX_FONT_SIZE)
      return {
        fontData: new Uint8Array(buf.slice(BSAVE_HEADER, BSAVE_HEADER + MSX_FONT_SIZE)),
        // Kept for saving. The end address follows from the start.
        meta: { format: MSX_BSAVE, properties: { BSAVE_START: String(start), BSAVE_RUN: String(view.getUint16(5, true)) } },
      }
  }
  throw new Error('MSX International fonts require exactly 2048 bytes (256 × 8×8), with or without a BSAVE header')
}

export function parseMsxFont(buf: ArrayBuffer) {
  return {
    ...msxFontBytes(buf), glyphWidth: 8, glyphHeight: 8, startChar: 0,
    detectedCharset: 'msx', baseline: 6,
  }
}

export function parse64c(buf: ArrayBuffer, charset: C64Charset) {
  if (buf.byteLength < 10 || buf.byteLength > 2050 || (buf.byteLength - 2) % 8 !== 0)
    throw new Error('A .64c file needs a two-byte load address and 1–256 complete 8×8 glyphs')
  const address = new DataView(buf).getUint16(0, true)
  return {
    fontData: new Uint8Array(buf.slice(2)), glyphWidth: 8, glyphHeight: 8, startChar: 0,
    detectedCharset: charset, baseline: 6,
    meta: { format: 'C64 Character Set', properties: { C64_LOAD_ADDRESS: String(address) } },
  }
}

// Hardware ROMs put uppercase/graphics first. PixelWorld writes mixed case
// first. Match A-Z in slots 1-26 against slots 65-90 to identify that layout.
function sharedCapitals(upper: Uint8Array, mixed: Uint8Array) {
  let matches = 0
  for (let i = 8; i < 27 * 8; i += 8) {
    const glyph = upper.subarray(i, i + 8)
    if (glyph.some(Boolean) && glyph.every((b, row) => b === mixed[512 + i + row])) matches++
  }
  return matches
}

export function parseC64Rom(buf: ArrayBuffer) {
  if (buf.byteLength !== C64_ROM_SIZE) throw new Error('A C64 character ROM requires exactly 4096 bytes')
  const first = new Uint8Array(buf.slice(0, 2048))
  const second = new Uint8Array(buf.slice(2048))
  const mixedFirst = sharedCapitals(second, first) > sharedCapitals(first, second)
  return [first, second].map((fontData, index) => {
    const mixed = (index === 0) === mixedFirst
    const detectedCharset: C64Charset = mixed ? 'c64' : 'c64upper'
    const label = mixed ? 'Mixed Case' : 'Uppercase / Graphics'
    return {
      fontData, detectedCharset, startChar: 0, glyphWidth: 8, glyphHeight: 8, baseline: 6,
      meta: { format: C64_ROM, family: label, properties: { C64_BANK: String(index) } },
    }
  })
}
