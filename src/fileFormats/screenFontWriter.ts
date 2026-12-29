import { buildUnicodeReverse, cpToUnicode, isCharset } from '../charsets'
import type { FontWriteData } from '../fontSave'
import { isGlyphEmpty } from './glyphUtils'
import { BSAVE_HEADER, type C64Charset } from './screenFontParser'

/** Fill only represented characters. No platform template or ROM is needed. */
export function screenBitmap(font: FontWriteData, target: C64Charset | 'msx'): Uint8Array {
  const { bitmap, blank } = fillScreen(font, target)
  if (blank) throw new Error(noCharacters(target))
  return bitmap
}

const noCharacters = (target: C64Charset | 'msx') =>
  `This font has no characters in the ${target === 'msx' ? 'MSX' : 'C64'} character set`

/** Which inked glyphs a C64 or MSX file would leave out. Only one bank of a ROM needs to hold each. */
export function screenDropped(font: FontWriteData, format: ScreenOutput): number[] {
  if (format !== 'c64rom') return fillScreen(font, format).dropped
  if (romBank(font) !== undefined) return fillScreen(font, nativeBank(font)).dropped
  const mixed = new Set(fillScreen(font, 'c64').dropped)
  return fillScreen(font, 'c64upper').dropped.filter(i => mixed.has(i))
}

export type ScreenOutput = C64Charset | 'msx' | 'c64rom'

const nativeBank = (font: FontWriteData): C64Charset => font.detectedCharset === 'c64' ? 'c64' : 'c64upper'

/** The bank of the ROM this font was read from, when saving puts it back there. */
function romBank(font: FontWriteData): number | undefined {
  const index = Number(font.meta?.properties.C64_BANK)
  return font.c64Rom?.length === 4096 && (index === 0 || index === 1) ? index : undefined
}

/**
 * `blank` is set when none of the font's ink has a place in the target, and
 * `dropped` lists the inked glyphs that have none.
 */
function fillScreen(font: FontWriteData, target: C64Charset | 'msx') {
  const { fontData, glyphWidth, glyphHeight, startChar, glyphCount, detectedCharset, encodings } = font
  if (glyphWidth !== 8 || glyphHeight !== 8)
    throw new Error((target === 'msx' ? 'MSX' : 'C64') + ' export requires 8x8 fonts')
  const out = new Uint8Array(2048)
  const native = !detectedCharset || detectedCharset === target
  const destinations = buildUnicodeReverse(target)
  const present = new Set<number>()
  const dropped: number[] = []
  let ink = false, placedInk = false
  for (let i = 0; i < glyphCount; i++) {
    const code = startChar + i
    const glyph = fontData.subarray(i * 8, i * 8 + 8)
    const inked = !isGlyphEmpty(fontData, i * 8, 8)
    ink ||= inked
    let dst: number | undefined = code
    if (!native) {
      // The second half of a C64 bank contains inverse glyphs, not Latin-1.
      if ((detectedCharset === 'c64' || detectedCharset === 'c64upper') && code >= 128) {
        // Only one that is not a plain inverse is lost, as the rest can be made again
        const plain = (i - 128) * 8
        if (inked && !(plain >= 0 && glyph.every((row, y) => row === 255 - fontData[plain + y]))) dropped.push(i)
        continue
      }
      const unicode = encodings?.[i]
      const ch = unicode !== undefined && unicode >= 0 ? String.fromCodePoint(unicode)
        : isCharset(detectedCharset) ? cpToUnicode(code, detectedCharset) : String.fromCodePoint(code)
      dst = destinations.get(ch)
    }
    if (dst === undefined || dst < 0 || dst > 255 || present.has(dst)) {
      const same = dst !== undefined && present.has(dst) && glyph.every((row, y) => row === out[dst * 8 + y])
      if (inked && !same) dropped.push(i)
      continue
    }
    out.set(glyph, dst * 8)
    present.add(dst)
    placedInk ||= inked
  }
  if (target !== 'msx') {
    // Keep native reverse-video slots, including custom graphics. Synthesize
    // missing reverse slots when creating a bank from another character set.
    for (let i = 0; i < 128; i++) {
      if (present.has(i + 128)) continue
      for (let row = i * 8; row < i * 8 + 8; row++) out[row + 1024] = 255 - out[row]
    }
  }
  return { bitmap: out, blank: !present.size || (ink && !placedInk), dropped }
}

/** Where Graphos III loads its fonts, for fonts that never had a header. */
const BSAVE_START = 0x9200

/** An MSX font with the header BASIC's BSAVE writes, keeping the addresses it was opened with. */
export function writeMsxBsave(font: FontWriteData): Uint8Array {
  const data = screenBitmap(font, 'msx')
  const properties = font.meta?.properties
  const start = Number(properties?.BSAVE_START || BSAVE_START)
  const run = Number(properties?.BSAVE_RUN || start)
  const end = start + data.length - 1
  if (!Number.isInteger(start) || start < 0 || end > 0xFFFF)
    throw new Error(`BSAVE_START must be an address from 0 to ${0x10000 - data.length}`)
  if (!Number.isInteger(run) || run < 0 || run > 0xFFFF)
    throw new Error('BSAVE_RUN must be an address from 0 to 65535')
  const out = new Uint8Array(BSAVE_HEADER + data.length)
  const view = new DataView(out.buffer)
  view.setUint8(0, 0xFE)
  view.setUint16(1, start, true)
  view.setUint16(3, end, true)
  view.setUint16(5, run, true)
  out.set(data, BSAVE_HEADER)
  return out
}

export function writeC64Rom(font: FontWriteData): Uint8Array {
  const source = font.c64Rom
  const index = romBank(font)
  if (source && index !== undefined) {
    // Replace just the selected bank, keeping even nonstandard ROM layouts.
    const rom = source.slice()
    const offset = index * 2048
    const data = screenBitmap(font, nativeBank(font))
    for (let i = 0; i < 1024; i++) {
      const inverse = source[offset + i + 1024]
      if (data[i + 1024] === inverse && source[offset + i] + inverse === 255)
        data[i + 1024] = 255 - data[i]
    }
    rom.set(data, offset)
    return rom
  }
  const rom = new Uint8Array(4096)
  // A font of lowercase letters has none for the uppercase bank
  const upper = fillScreen(font, 'c64upper'), mixed = fillScreen(font, 'c64')
  if (upper.blank && mixed.blank) throw new Error(noCharacters('c64'))
  rom.set(upper.bitmap)
  rom.set(mixed.bitmap, 2048)
  return rom
}
