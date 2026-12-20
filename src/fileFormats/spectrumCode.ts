import type { FontWriteData } from '../fontSave'

/** The Spectrum CHARS pointer can point directly at the start of this CODE file. */
export const SPECTRUM_LOAD_ADDRESS = 32768

export function spectrumFontBytes(
  { fontData, glyphWidth, glyphHeight, startChar, glyphCount }: FontWriteData,
  format: string,
): Uint8Array {
  if (glyphWidth !== 8 || glyphHeight !== 8) {
    throw new Error(`ZX Spectrum ${format} export requires 8x8 fonts`)
  }

  // Keep leading slots blank so each glyph starts at its character code times eight.
  const numChars = Math.max(96, Math.min(256, startChar + glyphCount))
  const fontBytes = new Uint8Array(numChars * 8)
  for (let i = 0; i < glyphCount; i++) {
    const charCode = startChar + i
    if (charCode < 0 || charCode > 255) continue
    fontBytes.set(fontData.subarray(i * 8, i * 8 + 8), charCode * 8)
  }
  return fontBytes
}
