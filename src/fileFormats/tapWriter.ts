// Write ZX Spectrum TAP files containing a font as a CODE block.
//
// A TAP file is a sequence of blocks: [u16 length][flag + payload + parity].
// We emit the standard pair: a 17-byte header block (flag $00, type 3 =
// CODE, 10-byte name, length, start address) followed by the data block
// (flag $FF). Glyphs are 8x8, placed at their character codes.

import type { FontWriteData } from '../fontSave'
import { SPECTRUM_LOAD_ADDRESS, spectrumFontBytes } from './spectrumCode'

interface TapBlock { flag: number; payload: number[] }

function makeTap(blocks: TapBlock[]): Uint8Array {
  const parts: number[][] = []
  for (const b of blocks) {
    const parity = b.flag ^ b.payload.reduce((a, v) => a ^ v, 0)
    const body = [b.flag, ...b.payload, parity]
    parts.push([body.length & 0xFF, (body.length >> 8) & 0xFF, ...body])
  }
  return new Uint8Array(parts.flat())
}

export function writeTap(font: FontWriteData): Uint8Array {
  // TAP readers only recognise CODE lengths of 96, 128 or 256 characters.
  const bitmap = spectrumFontBytes(font, 'TAP')
  const fontBytes = new Uint8Array(bitmap.length <= 768 ? 768 : bitmap.length <= 1024 ? 1024 : 2048)
  fontBytes.set(bitmap)
  const name = (font.fontName || 'FONT').toUpperCase().replace(/[^A-Z0-9 ]/g, '').slice(0, 10)
  const header: TapBlock = {
    flag: 0x00,
    payload: [
      3, // CODE
      ...Array.from({ length: 10 }, (_, i) => i < name.length ? name.charCodeAt(i) : 0x20),
      fontBytes.length & 0xFF, (fontBytes.length >> 8) & 0xFF,
      SPECTRUM_LOAD_ADDRESS & 0xFF, (SPECTRUM_LOAD_ADDRESS >> 8) & 0xFF,
      0x80, 0x00, // param2 (unused for CODE)
    ],
  }
  const data: TapBlock = {
    flag: 0xFF,
    payload: [...fontBytes],
  }

  return makeTap([header, data])
}
