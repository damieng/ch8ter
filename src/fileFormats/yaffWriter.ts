// Write .yaff (Yet Another Font Format) bitmap font files.

import { bpr, getBit } from '../bitUtils'
import { isGlyphEmpty } from './glyphUtils'
import { inkLevels } from './inkLevels'
import type { FontWriteData } from '../fontSave'

export function writeYaff(params: FontWriteData): string {
  const { fontData, glyphWidth: w, glyphHeight: h, startChar, glyphCount, fontName: name } = params
  const rowBytes = bpr(w)
  const bpg = h * rowBytes
  const lines: string[] = []
  const levels = inkLevels(params.color)
  const max = levels ? 2 ** levels.bits - 1 : 1
  const digits = levels?.bits === 8 ? 2 : 1

  function pixel(i: number, inked: boolean) {
    const level = !inked ? 0 : levels ? levels.at(i) : 1
    if (level === 0) return '.'.repeat(digits)
    if (level === max) return '@'.repeat(digits)
    return level.toString(16).toUpperCase().padStart(digits, '0')
  }

  lines.push(`name: ${name}`)
  lines.push(`size: ${h}`)
  lines.push(`spacing: character-cell`)
  if (levels) lines.push(`levels: ${max + 1}`)
  lines.push('')

  for (let i = 0; i < glyphCount; i++) {
    const charCode = startChar + i
    const offset = i * bpg

    // Skip empty glyphs (except space)
    if (charCode !== 0x20 && isGlyphEmpty(fontData, offset, bpg)) continue

    lines.push(`0x${charCode.toString(16).padStart(2, '0')}:`)

    for (let y = 0; y < h; y++) {
      let row = '    '
      for (let x = 0; x < w; x++) {
        row += pixel((i * h + y) * w + x, getBit(fontData, offset + y * rowBytes, x))
      }
      lines.push(row)
    }
    lines.push('')
  }

  return lines.join('\n')
}
