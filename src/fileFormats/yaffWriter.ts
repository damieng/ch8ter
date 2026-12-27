// Write .yaff (Yet Another Font Format) bitmap font files.

import { bpr, getBit, glyphByteSize } from '../bitUtils'
import { isGlyphEmpty } from './glyphUtils'
import { inkLevels } from './inkLevels'
import type { FontWriteData } from '../fontSave'

export function writeYaff(params: FontWriteData): string {
  const { fontData, glyphWidth: w, glyphHeight: h, startChar, glyphCount, baseline, glyphMeta, fontName: name } = params
  const rowBytes = bpr(w)
  const bpg = glyphByteSize(w, h)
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
  // Skip empty glyphs, except a space or one with an advance width of its own
  const included: { i: number; bearing: number }[] = []
  for (let i = 0; i < glyphCount; i++) {
    if (startChar + i !== 0x20 && !glyphMeta?.[i] && isGlyphEmpty(fontData, i * bpg, bpg)) continue
    included.push({ i, bearing: (glyphMeta?.[i]?.dwidth?.[0] ?? w) - w })
  }

  // The rows are the whole cell, so the right bearing holds what differs from its width
  const bearings = new Set(included.map(g => g.bearing))
  const shared = bearings.size === 1 ? [...bearings][0] : 0
  lines.push(`spacing: ${bearings.size > 1 ? 'proportional' : shared ? 'monospace' : 'character-cell'}`)
  lines.push(`shift-up: ${baseline - h}`)
  if (shared) lines.push(`right-bearing: ${shared}`)
  if (levels) lines.push(`levels: ${max + 1}`)
  lines.push('')

  for (const { i, bearing } of included) {
    const charCode = startChar + i
    const offset = i * bpg

    // A codepoint label is one byte. Codes above that are Unicode.
    lines.push(charCode < 256 ? `0x${charCode.toString(16).padStart(2, '0')}:` : `u+${charCode.toString(16).padStart(4, '0')}:`)

    for (let y = 0; y < h; y++) {
      let row = '    '
      for (let x = 0; x < w; x++) {
        row += pixel((i * h + y) * w + x, getBit(fontData, offset + y * rowBytes, x))
      }
      lines.push(row)
    }
    if (bearing !== shared) lines.push('', `    right-bearing: ${bearing}`)
    lines.push('')
  }

  return lines.join('\n')
}
