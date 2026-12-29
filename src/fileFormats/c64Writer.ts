// Write Commodore 64 .64c font files.
//
// A .64c file is a raw character dump prefixed with a 2-byte load address
// (little endian). Character sets conventionally load at $D000, the address
// of the C64's character ROM. Glyphs are 8x8, stored in screen-code order
// (character code * 8 bytes each).

import type { FontWriteData } from '../fontSave'
import type { C64Charset } from './screenFontParser'
import { screenBitmap } from './screenFontWriter'

/** Default load address: the C64 character ROM ($D000). */
const LOAD_ADDRESS = 0xD000

/** The bank a .64c file holds when none is asked for. */
export const c64Target = (font: FontWriteData): C64Charset => font.detectedCharset === 'c64upper' ? 'c64upper' : 'c64'

export function write64c(font: FontWriteData, target: C64Charset = c64Target(font)): Uint8Array {
  const out = new Uint8Array(2 + 256 * 8)
  const address = Number(font.meta?.properties.C64_LOAD_ADDRESS ?? LOAD_ADDRESS)
  new DataView(out.buffer).setUint16(0, address, true)
  out.set(screenBitmap(font, target), 2)
  return out
}
