// Parse .yaff (Yet Another Font Format) bitmap font files.
// Format: key:value metadata, then glyph labels (0xNN:, u+NNNN:, 'A': or a name)
// followed by indented rows of '@' (set) and '.' (unset) pixels. Grayscale fonts
// give a number of levels and put hex digits between the two. Indented key:value
// lines give the glyph's bearings and its height above the baseline.

import { bpr, setBit, glyphByteSize } from '../bitUtils'
import type { FontColor } from '../fontColor'
import type { GlyphMeta } from './bdfParser'
import { levelsToColor } from './inkLevels'

export interface YaffParseResult {
  fontData: Uint8Array
  startChar: number
  glyphWidth: number
  glyphHeight: number
  populated: Set<number>
  name: string | null
  /** Advance widths, or null when every glyph advances by the whole cell. */
  glyphMeta: (GlyphMeta | null)[] | null
  /** Absent when the file does not say where the baseline is. */
  baseline?: number
  color?: FontColor // grayscale fonts only
}

type Properties = Record<string, string>

interface YaffGlyph {
  codepoints: number[]  // positions in the font's own codepage
  characters: number[]  // Unicode
  rows: string[]
  properties: Properties
}

/** Same limit as a bitmap strike: no real font comes near it. */
const MAX_FONT_BYTES = 64 * 1024 * 1024

/** The key and value of a line. A quoted label can itself contain a colon. */
function splitLine(line: string): [key: string, value: string] | null {
  const match = /^('.*'|".*"|[^:]*):(.*)$/u.exec(line)
  return match && [match[1].trim(), match[2].trim()]
}

/** Add the code a label stands for. Names and sequences of several characters have none. */
function addLabel(glyph: YaffGlyph, label: string) {
  const unicode = /^u\+([0-9a-f]+)$/i.exec(label)
  const quoted = /^'(.)'$/u.exec(label)
  if (unicode) glyph.characters.push(parseInt(unicode[1], 16))
  else if (quoted) glyph.characters.push(quoted[1].codePointAt(0)!)
  else if (/^(0x[0-9a-f]+|0o[0-7]+)$/i.test(label)) glyph.codepoints.push(Number(label.toLowerCase()))
  else if (/^\d+$/.test(label)) glyph.codepoints.push(parseInt(label, 10))
}

/** A distance in pixels, under its present name or the one used before YAFF 1.0. */
function distance(properties: Properties, name: string): number | undefined {
  const [left, up] = properties['offset']?.split(/\s+/) ?? []
  const old = { 'left-bearing': left, 'shift-up': up, 'right-bearing': properties['tracking'] }[name]
  const value = parseInt(properties[name] ?? old ?? '', 10)
  return Number.isNaN(value) ? undefined : value
}

export function parseYaff(text: string): YaffParseResult {
  const meta: Properties = {}
  const glyphs: YaffGlyph[] = []
  let current: YaffGlyph | null = null

  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('#') || line.trim() === '') continue

    if (/^\s/.test(line)) {
      if (!current) continue
      const property = splitLine(line.trim())
      if (property) current.properties[property[0]] = property[1]
      else current.rows.push(line.trim())
      continue
    }

    const parts = splitLine(line)
    if (!parts) continue
    const [key, value] = parts
    if (value !== '') {
      meta[key] = value
      current = null
      continue
    }
    // Labels stacked over one bitmap (0x41: / u+0041: / 'A':) all name the same glyph
    if (!current || current.rows.length) {
      current = { codepoints: [], characters: [], rows: [], properties: {} }
      glyphs.push(current)
    }
    addLabel(current, key)
  }

  // A glyph's codepage position only counts where no other glyph is that Unicode character
  const coded = new Map<number, YaffGlyph>()
  const drawn = glyphs.filter(g => g.rows.length > 0)
  for (const g of drawn) for (const code of g.codepoints) coded.set(code, g)
  for (const g of drawn) for (const code of g.characters) coded.set(code, g)

  if (coded.size === 0) throw new Error('No glyphs found in YAFF file')

  const levelCount = meta['levels'] ?? '2'
  if (!/^(2|4|16|256)$/.test(levelCount)) throw new Error(`Unsupported number of YAFF levels: ${levelCount}`)
  const max = parseInt(levelCount) - 1
  const pixelChars = max === 255 ? 2 : 1

  // Distances set for the whole font add to those of each glyph
  const metric = (g: YaffGlyph, name: string) => (distance(meta, name) ?? 0) + (distance(g.properties, name) ?? 0)
  const placed = [...coded].map(([code, g]) => {
    // A lone dash is a glyph with no pixels at all
    const rows = g.rows.length === 1 && g.rows[0] === '-' ? [] : g.rows
    const width = Math.max(0, ...rows.map(row => Math.floor(row.length / pixelChars)))
    const left = metric(g, 'left-bearing')
    return { code, rows, width, left, bottom: metric(g, 'shift-up'), advance: left + width + metric(g, 'right-bearing') }
  })

  // The cell holds every glyph where it lies around the origin, and at least the declared
  // cell-size. Moving all glyphs right to fit a negative bearing keeps their spacing.
  const declared = /^(\d+)\s*x\s*(\d+)$/i.exec(meta['cell-size'] ?? '')
  let left = 0, right = 0, top = 0, bottom = 0
  for (const g of placed) {
    left = Math.min(left, g.left)
    right = Math.max(right, g.left + g.width)
    top = Math.max(top, g.bottom + g.rows.length)
    bottom = Math.min(bottom, g.bottom)
  }
  const glyphWidth = Math.max(right - left, declared ? parseInt(declared[1]) : 0)
  const glyphHeight = Math.max(top - bottom, declared ? parseInt(declared[2]) : 0)
  if (glyphWidth === 0 || glyphHeight === 0) throw new Error('YAFF glyphs have no pixels')

  let minCp = 0x7FFFFFFF, maxCp = 0
  for (const { code } of placed) {
    if (code < minCp) minCp = code
    if (code > maxCp) maxCp = code
  }

  const totalSlots = maxCp - minCp + 1
  if (totalSlots > 65536) throw new Error(`Yaff codepoint range too large (${minCp}..${maxCp}, ${totalSlots} slots). Maximum is 65536 glyphs.`)
  const rowBytes = bpr(glyphWidth)
  const bpg = glyphByteSize(glyphWidth, glyphHeight)
  if (totalSlots * bpg > MAX_FONT_BYTES) throw new Error(`YAFF cell too large (${glyphWidth}×${glyphHeight})`)
  const fontData = new Uint8Array(totalSlots * bpg)
  const glyphMeta: (GlyphMeta | null)[] = new Array(totalSlots).fill(null)
  const populated = new Set<number>()
  const levels = max > 1 ? new Uint8Array(totalSlots * glyphWidth * glyphHeight) : null

  for (const g of placed) {
    const idx = g.code - minCp
    const firstRow = top - g.bottom - g.rows.length
    populated.add(idx)
    glyphMeta[idx] = { dwidth: [Math.max(0, g.advance), 0] }

    for (const [i, row] of g.rows.entries()) {
      const y = firstRow + i
      for (let column = 0; (column + 1) * pixelChars <= row.length; column++) {
        const pixel = row.substring(column * pixelChars, (column + 1) * pixelChars)
        const level = pixel[0] === '@' ? max : levels && /^[0-9a-f]+$/i.test(pixel) ? Math.min(max, parseInt(pixel, 16)) : 0
        if (!level) continue
        const x = g.left - left + column
        setBit(fontData, idx * bpg + y * rowBytes, x)
        if (levels) levels[(idx * glyphHeight + y) * glyphWidth + x] = level
      }
    }
  }

  const hasBaseline = [meta, ...drawn.map(g => g.properties)].some(p => distance(p, 'shift-up') !== undefined)
  return {
    fontData,
    startChar: minCp,
    glyphWidth,
    glyphHeight,
    populated,
    name: meta['name'] || null,
    glyphMeta: placed.some(g => g.advance !== glyphWidth) ? glyphMeta : null,
    ...(hasBaseline && { baseline: top }),
    ...(levels && { color: levelsToColor(levels, max) }),
  }
}
