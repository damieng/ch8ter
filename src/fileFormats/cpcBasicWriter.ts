import type { FontWriteData } from '../fontSave'
import { requireCharsInRange } from './glyphUtils'

/** An ASCII Locomotive BASIC listing, also loadable from an AMSDOS data disk. */
export function writeCpcBasic(font: FontWriteData): string {
  if (font.glyphWidth !== 8 || font.glyphHeight !== 8) {
    throw new Error('Amstrad CPC export requires 8x8 fonts')
  }
  const first = Math.max(0, font.startChar)
  const end = Math.min(256, font.startChar + font.glyphCount)
  requireCharsInRange(font, 0, 255, 'Amstrad CPC')

  const lines = ['10 SYMBOL AFTER ' + first]
  for (let code = first; code < end; code++) {
    const offset = (code - font.startChar) * 8
    const rows = font.fontData.subarray(offset, offset + 8)
    lines.push((lines.length + 1) * 10 + ' SYMBOL ' + code + ',' + rows.join(','))
  }
  return lines.join('\r\n') + '\r\n'
}
