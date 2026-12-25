// Determine whether a .fnt file is Atari 8-bit, Windows FNT, DOS VFONT, Atari ST
// GDOS GEM, a headerless Atari ST font, or a raw DOS EGA/VGA font, and dispatch
// to the appropriate parser.
//
// Detection strategy:
//   - Atari 8-bit: exactly 1024 bytes, first 8 bytes all zero (space glyph)
//   - Windows FNT: first 2 bytes (UInt16LE) are 0x0100, 0x0200, or 0x0300,
//     and bytes 2-5 (UInt32LE dfSize) plausibly match the buffer length.
//   - DOS VFONT: "FV" 0 height, then 256 * height bytes.
//   - GDOS GEM: everything else. If the GDOS parser rejects it, the headerless
//     layouts are tried:
//     - DEGAS: 2050 bytes ending in a word of 0 or 1.
//     - Atari ST system font: 4096 bytes in the ROM's row order.
//     - DOS: any other size of exactly 256 glyphs of 8 pixels wide.

import { isWindowsFnt, parseWindowsFnt } from './windowsFntParser'
import { parseGdosFont, type GdosFontParseResult } from './gdosFontParser'
import type { WindowsFntParseResult } from './windowsFntParser'
import { parseCh8 } from './ch8Format'

export interface Atari8BitParseResult {
  fontData: Uint8Array
  startChar: number
  glyphWidth: number
  glyphHeight: number
  populated: Set<number>
  glyphMeta: null
  baseline: number
  meta: null
}

function isAtari8Bit(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength !== 1024) return false
  const bytes = new Uint8Array(buffer)
  // First 8 bytes (space glyph) must be all zero
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== 0) return false
  }
  return true
}

function parseAtari8Bit(buffer: ArrayBuffer): Atari8BitParseResult {
  const raw = parseCh8(buffer, 8)
  // Remap from internal (screen) code order to ATASCII order:
  //   Internal 0-63  → ATASCII 0x20-0x5F (space through _)
  //   Internal 64-95 → ATASCII 0x00-0x1F (graphics)
  //   Internal 96-127→ ATASCII 0x60-0x7F (lowercase etc)
  const fontData = new Uint8Array(1024)
  for (let internal = 0; internal < 128; internal++) {
    const atascii = internal < 64 ? internal + 32
      : internal < 96 ? internal - 64
      : internal
    const src = internal * 8
    const dst = atascii * 8
    for (let b = 0; b < 8; b++) fontData[dst + b] = raw[src + b]
  }
  return {
    fontData,
    startChar: 0,
    glyphWidth: 8,
    glyphHeight: 8,
    populated: new Set<number>(),
    glyphMeta: null,
    baseline: 6,
    meta: null,
  }
}

/** A 256-glyph, 8-pixel-wide DOS screen font, as loaded into EGA/VGA font RAM. */
export interface DosFntParseResult {
  fontData: Uint8Array
  startChar: number
  glyphWidth: number
  glyphHeight: number
  glyphMeta: null
  meta: null
}

/** Heights a DOS EGA/VGA text font can have (VGA character cells go up to 32 rows). */
const DOS_MIN_HEIGHT = 6
const DOS_MAX_HEIGHT = 32
const VFONT_HEADER = 4

function dosFont(bytes: Uint8Array, offset: number, height: number): DosFntParseResult {
  return {
    fontData: bytes.slice(offset, offset + 256 * height),
    startChar: 0,
    glyphWidth: 8,
    glyphHeight: height,
    glyphMeta: null,
    meta: null,
  }
}

/**
 * Cove Software's VFONT loader (also written by the LETTERS editor): the word
 * "VF" (stored little-endian, so the file starts "FV"), a zero byte, the
 * number of rows per glyph, then 256 glyphs of one byte per row.
 */
function vfontHeight(buffer: ArrayBuffer): number | null {
  const b = new Uint8Array(buffer)
  if (b.length < VFONT_HEADER || b[0] !== 0x46 || b[1] !== 0x56 || b[2] !== 0) return null
  const height = b[3]
  if (height < 1 || height > DOS_MAX_HEIGHT) return null
  return b.length >= VFONT_HEADER + 256 * height ? height : null
}

/** A headerless dump of DOS font RAM: 256 glyphs, one byte per row. */
function rawDosHeight(buffer: ArrayBuffer): number | null {
  const n = buffer.byteLength
  if (n % 256 !== 0) return null
  const height = n / 256
  return height >= DOS_MIN_HEIGHT && height <= DOS_MAX_HEIGHT ? height : null
}

/** A headerless 8×16 Atari ST screen font. */
export interface AtariStFntParseResult {
  fontData: Uint8Array
  startChar: number
  glyphWidth: number
  glyphHeight: number
  glyphMeta: null
  meta: { format: string; properties: Record<string, string> }
}

const ST_HEIGHT = 16
const DEGAS_GLYPHS = 128
const DEGAS_DATA = DEGAS_GLYPHS * ST_HEIGHT

function atariStFont(fontData: Uint8Array, format: string): AtariStFntParseResult {
  return { fontData, startChar: 0, glyphWidth: 8, glyphHeight: ST_HEIGHT, glyphMeta: null, meta: { format, properties: {} } }
}

/**
 * DEGAS paint program font: 128 glyphs of 8×16, then a word that is 0 or 1.
 * Transfers in 128-byte blocks can leave it padded with zeros to 2176 bytes.
 */
function parseDegasFont(buffer: ArrayBuffer): AtariStFntParseResult | null {
  if (buffer.byteLength !== DEGAS_DATA + 2 && buffer.byteLength !== DEGAS_DATA + 128) return null
  const bytes = new Uint8Array(buffer)
  if (new DataView(buffer).getUint16(DEGAS_DATA, false) > 1) return null
  if (bytes.subarray(DEGAS_DATA + 2).some(b => b !== 0)) return null
  return atariStFont(bytes.slice(0, DEGAS_DATA), 'Atari ST DEGAS')
}

/**
 * A 256-glyph 8×16 font in the order the ST's ROM keeps it: row 0 of every
 * glyph, then row 1, and so on. DOS dumps of the same size store whole glyphs,
 * so the space character tells them apart: it is blank in the right order only.
 */
function parseAtariStSystemFont(buffer: ArrayBuffer): AtariStFntParseResult | null {
  if (buffer.byteLength !== 256 * ST_HEIGHT) return null
  const bytes = new Uint8Array(buffer)
  const SPACE = 32
  if (!bytes.subarray(SPACE * ST_HEIGHT, (SPACE + 1) * ST_HEIGHT).some(b => b !== 0)) return null
  for (let row = 0; row < ST_HEIGHT; row++) if (bytes[row * 256 + SPACE] !== 0) return null

  const fontData = new Uint8Array(bytes.length)
  for (let glyph = 0; glyph < 256; glyph++)
    for (let row = 0; row < ST_HEIGHT; row++)
      fontData[glyph * ST_HEIGHT + row] = bytes[row * 256 + glyph]
  return atariStFont(fontData, 'Atari ST System Font')
}

export type FntParseResult =
  | (GdosFontParseResult & { source: 'gdos' })
  | (WindowsFntParseResult & { source: 'windows' })
  | (Atari8BitParseResult & { source: 'atari8bit' })
  | (AtariStFntParseResult & { source: 'atarist' })
  | (DosFntParseResult & { source: 'vfont' | 'dos' })

export function openFnt(buffer: ArrayBuffer): FntParseResult {
  if (isAtari8Bit(buffer)) {
    return { ...parseAtari8Bit(buffer), source: 'atari8bit' }
  }
  if (isWindowsFnt(buffer)) {
    return { ...parseWindowsFnt(buffer), source: 'windows' }
  }
  const vfont = vfontHeight(buffer)
  if (vfont !== null) {
    return { ...dosFont(new Uint8Array(buffer), VFONT_HEADER, vfont), source: 'vfont' }
  }
  try {
    return { ...parseGdosFont(buffer), source: 'gdos' }
  } catch (err) {
    // GDOS has a real header, so it gets the first say on anything headerless
    const atariSt = parseDegasFont(buffer) ?? parseAtariStSystemFont(buffer)
    if (atariSt) return { ...atariSt, source: 'atarist' }
    const raw = rawDosHeight(buffer)
    if (raw === null) throw err
    return { ...dosFont(new Uint8Array(buffer), 0, raw), source: 'dos' }
  }
}

/**
 * DOS font tools also named dumps after their height: LCD.F14, CP850.F08.
 * Other programs use .F01, .F02… for numbered parts, so the size must agree.
 */
export function parseDosHeightFont(name: string, buffer: ArrayBuffer): DosFntParseResult | null {
  const height = Number(/\.f(\d\d)$/i.exec(name)?.[1])
  return height > 0 && height === rawDosHeight(buffer) ? dosFont(new Uint8Array(buffer), 0, height) : null
}
