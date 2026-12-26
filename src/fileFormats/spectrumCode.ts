import type { FontWriteData } from '../fontSave'
import { glyphsByCode, requireCharsInRange } from './glyphUtils'

/** The Spectrum CHARS pointer can point directly at the start of this CODE file. */
export const SPECTRUM_LOAD_ADDRESS = 32768

export function spectrumFontBytes(font: FontWriteData, format: string): Uint8Array {
  const { glyphWidth, glyphHeight, startChar, glyphCount } = font
  if (glyphWidth !== 8 || glyphHeight !== 8) {
    throw new Error(`ZX Spectrum ${format} export requires 8x8 fonts`)
  }
  requireCharsInRange(font, 0, 255, 'ZX Spectrum')

  // Keep leading slots blank so each glyph starts at its character code times eight.
  const numChars = Math.max(96, Math.min(256, startChar + glyphCount))
  return glyphsByCode(font).subarray(0, numChars * 8)
}
