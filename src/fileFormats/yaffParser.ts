// Parse .yaff (Yet Another Font Format) bitmap font files.
// Format: key:value metadata, then glyph labels (0xNN: or u+NNNN: or named)
// followed by indented rows of '@' (set) and '.' (unset) pixels. Grayscale fonts
// give a number of levels and put hex digits between the two.

import { bpr, setBit } from '../bitUtils'
import type { FontColor } from '../fontColor'
import { levelsToColor } from './inkLevels'

export interface YaffParseResult {
  fontData: Uint8Array
  startChar: number
  glyphWidth: number
  glyphHeight: number
  populated: Set<number>
  name: string | null
  color?: FontColor // grayscale fonts only
}

export function parseYaff(text: string): YaffParseResult {
  const lines = text.split(/\r?\n/)

  // Collect metadata and glyph blocks
  const meta: Record<string, string> = {}
  const glyphs: { codepoint: number | null; label: string; rows: string[] }[] = []
  let currentGlyph: { codepoint: number | null; label: string; rows: string[] } | null = null

  for (const line of lines) {
    // Comments
    if (line.startsWith('#') || line.length === 0) continue

    // Indented line = bitmap row for current glyph
    if (/^\s+/.test(line) && currentGlyph) {
      // Properties of a glyph, such as its bearings, follow its pixels
      if (!line.includes(':')) currentGlyph.rows.push(line.trim())
      continue
    }

    // Non-indented line with colon = either metadata or glyph label
    const colonIdx = line.indexOf(':')
    if (colonIdx < 0) continue

    const key = line.substring(0, colonIdx).trim()
    const value = line.substring(colonIdx + 1).trim()

    // Glyph label: 0xNN, u+NNNN, or named (like "default")
    const hexMatch = key.match(/^0x([0-9a-fA-F]+)$/)
    const uniMatch = key.match(/^u\+([0-9a-fA-F]+)$/i)

    // Several labels may be stacked over one bitmap (0x41: / u+0041: / A:). A label that
    // follows another with no rows yet joins its glyph by sharing its row list.
    const sharedRows: string[] = currentGlyph && currentGlyph.rows.length === 0 ? currentGlyph.rows : []

    if (hexMatch) {
      currentGlyph = { codepoint: parseInt(hexMatch[1], 16), label: key, rows: sharedRows }
      glyphs.push(currentGlyph)
    } else if (uniMatch) {
      currentGlyph = { codepoint: parseInt(uniMatch[1], 16), label: key, rows: sharedRows }
      glyphs.push(currentGlyph)
    } else if (value === '' && !key.includes(' ')) {
      // Named glyph (like "default:", "placeholder_d7:")
      currentGlyph = { codepoint: null, label: key, rows: sharedRows }
      glyphs.push(currentGlyph)
    } else {
      // Metadata
      meta[key] = value
      currentGlyph = null
    }
  }

  // Filter to only glyphs with valid codepoints and rows
  const coded = glyphs.filter(g => g.codepoint !== null && g.rows.length > 0) as
    { codepoint: number; label: string; rows: string[] }[]

  if (coded.length === 0) throw new Error('No glyphs found in YAFF file')

  const levelCount = meta['levels'] ?? '2'
  if (!/^(2|4|16|256)$/.test(levelCount)) throw new Error(`Unsupported number of YAFF levels: ${levelCount}`)
  const max = parseInt(levelCount) - 1
  const pixelChars = max === 255 ? 2 : 1

  // The cell must hold the widest and tallest glyph (the first may be a narrow space), and
  // at least the declared cell-size
  const declared = /^(\d+)x(\d+)$/i.exec(meta['cell-size'] ?? '')
  let glyphHeight = declared ? parseInt(declared[2]) : 0
  let glyphWidth = declared ? parseInt(declared[1]) : 0
  for (const g of coded) {
    glyphHeight = Math.max(glyphHeight, g.rows.length)
    for (const row of g.rows) glyphWidth = Math.max(glyphWidth, Math.floor(row.length / pixelChars))
  }
  if (glyphWidth === 0 || glyphHeight === 0) throw new Error('YAFF glyphs have no pixels')

  // Find codepoint range
  let minCp = 0x7FFFFFFF, maxCp = 0
  for (const g of coded) {
    if (g.codepoint < minCp) minCp = g.codepoint
    if (g.codepoint > maxCp) maxCp = g.codepoint
  }

  const totalSlots = maxCp - minCp + 1
  if (totalSlots > 65536) throw new Error(`Yaff codepoint range too large (${minCp}..${maxCp}, ${totalSlots} slots). Maximum is 65536 glyphs.`)
  const rowBytes = bpr(glyphWidth)
  const bpg = glyphHeight * rowBytes
  const fontData = new Uint8Array(totalSlots * bpg)
  const populated = new Set<number>()
  const levels = max > 1 ? new Uint8Array(totalSlots * glyphWidth * glyphHeight) : null

  for (const g of coded) {
    const idx = g.codepoint - minCp
    const offset = idx * bpg
    populated.add(idx)

    for (let y = 0; y < glyphHeight && y < g.rows.length; y++) {
      const row = g.rows[y]
      for (let x = 0; (x + 1) * pixelChars <= row.length; x++) {
        const pixel = row.substring(x * pixelChars, (x + 1) * pixelChars)
        const level = pixel[0] === '@' ? max : levels && /^[0-9a-f]+$/i.test(pixel) ? Math.min(max, parseInt(pixel, 16)) : 0
        if (!level) continue
        setBit(fontData, offset + y * rowBytes, x)
        if (levels) levels[(idx * glyphHeight + y) * glyphWidth + x] = level
      }
    }
  }

  return {
    fontData,
    startChar: minCp,
    glyphWidth,
    glyphHeight,
    populated,
    name: meta['name'] || null,
    ...(levels && { color: levelsToColor(levels, max) }),
  }
}
