import { buildUnicodeReverse, cpToUnicode, isCharset } from '../charsets'
import type { FontWriteData } from '../fontSave'
import type { C64Charset } from './screenFontParser'

/** Fill only represented characters. No platform template or ROM is needed. */
export function screenBitmap(font: FontWriteData, target: C64Charset | 'msx'): Uint8Array {
  const { fontData, glyphWidth, glyphHeight, startChar, glyphCount, detectedCharset, encodings } = font
  if (glyphWidth !== 8 || glyphHeight !== 8)
    throw new Error((target === 'msx' ? 'MSX' : 'C64') + ' export requires 8x8 fonts')
  const out = new Uint8Array(2048)
  const native = !detectedCharset || detectedCharset === target
  const destinations = buildUnicodeReverse(target)
  const present = new Set<number>()
  for (let i = 0; i < glyphCount; i++) {
    const code = startChar + i
    let dst: number | undefined = code
    if (!native) {
      // The second half of a C64 bank contains inverse glyphs, not Latin-1.
      if ((detectedCharset === 'c64' || detectedCharset === 'c64upper') && code >= 128) continue
      const unicode = encodings?.[i]
      const ch = unicode !== undefined && unicode >= 0 ? String.fromCodePoint(unicode)
        : isCharset(detectedCharset) ? cpToUnicode(code, detectedCharset) : String.fromCodePoint(code)
      dst = destinations.get(ch)
    }
    if (dst === undefined || dst < 0 || dst > 255 || present.has(dst)) continue
    out.set(fontData.subarray(i * 8, i * 8 + 8), dst * 8)
    present.add(dst)
  }
  if (target !== 'msx') {
    // Keep native reverse-video slots, including custom graphics. Synthesize
    // missing reverse slots when creating a bank from another character set.
    for (let i = 0; i < 128; i++) {
      if (present.has(i + 128)) continue
      for (let row = i * 8; row < i * 8 + 8; row++) out[row + 1024] = 255 - out[row]
    }
  }
  return out
}

export function writeC64Rom(font: FontWriteData): Uint8Array {
  const source = font.c64Rom
  const index = Number(font.meta?.properties.C64_BANK)
  if (source?.length === 4096 && (index === 0 || index === 1)) {
    // Replace just the selected bank, keeping even nonstandard ROM layouts.
    const rom = source.slice()
    const offset = index * 2048
    const data = screenBitmap(font, font.detectedCharset === 'c64' ? 'c64' : 'c64upper')
    for (let i = 0; i < 1024; i++) {
      const inverse = source[offset + i + 1024]
      if (data[i + 1024] === inverse && source[offset + i] + inverse === 255)
        data[i + 1024] = 255 - data[i]
    }
    rom.set(data, offset)
    return rom
  }
  const rom = new Uint8Array(4096)
  rom.set(screenBitmap(font, 'c64upper'))
  rom.set(screenBitmap(font, 'c64'), 2048)
  return rom
}
