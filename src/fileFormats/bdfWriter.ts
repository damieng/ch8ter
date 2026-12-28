// Write BDF (Bitmap Distribution Format) font files from our internal format.

import { bpr, getBit, glyphByteSize } from '../bitUtils'
import { isGlyphEmpty } from './glyphUtils'
import { inkLevels } from './inkLevels'
import { packIndices } from '../fontColor'
import type { FontWriteData } from '../fontSave'

// BDF properties that are defined as integers per the spec
const NUMERIC_PROPS = new Set([
  'FONT_ASCENT', 'FONT_DESCENT', 'DEFAULT_CHAR', 'PIXEL_SIZE', 'POINT_SIZE',
  'RESOLUTION_X', 'RESOLUTION_Y', 'AVERAGE_WIDTH', 'SPACING', 'CAP_HEIGHT',
  'X_HEIGHT', 'QUAD_WIDTH', 'WEIGHT', 'RESOLUTION', 'STRIKEOUT_ASCENT',
  'STRIKEOUT_DESCENT', 'SUBSCRIPT_X', 'SUBSCRIPT_Y', 'SUBSCRIPT_SIZE',
  'SUPERSCRIPT_X', 'SUPERSCRIPT_Y', 'SUPERSCRIPT_SIZE', 'FIGURE_WIDTH',
  'AVG_CAPITAL_WIDTH', 'AVG_LOWERCASE_WIDTH', 'UNDERLINE_POSITION',
  'UNDERLINE_THICKNESS', 'RAW_ASCENT', 'RAW_DESCENT', 'NORM_SPACE',
  'RELATIVE_WEIGHT', 'RELATIVE_SETWIDTH', 'ITALIC_ANGLE', 'DESTINATION',
  'MIN_SPACE', 'MAX_SPACE', 'END_SPACE', 'BITS_PER_PIXEL',
])

export function writeBdf(params: FontWriteData): string {
  const { fontData, glyphWidth: w, glyphHeight: h, startChar, glyphCount, baseline, meta, glyphMeta, fontName: paramFontName } = params
  const rowBytes = bpr(w)
  const bpg = glyphByteSize(w, h)
  const lines: string[] = []
  const levels = inkLevels(params.color)

  const fontName = meta?.fontName || `-misc-unknown-medium-r-normal--${h}-${h * 10}-75-75-c-${w * 10}-iso10646-1`

  // 2.3 and the fourth SIZE field are the grayscale extension
  lines.push(`STARTFONT ${levels ? '2.3' : '2.1'}`)
  lines.push(`FONT ${fontName}`)
  lines.push(`SIZE ${meta?.pointSize || h} ${meta?.xDpi || 75} ${meta?.yDpi || 75}${levels ? ' ' + levels.bits : ''}`)
  lines.push(`FONTBOUNDINGBOX ${w} ${h} 0 ${-(h - baseline)}`)

  // Properties
  const props = meta?.properties ? { ...meta.properties } : {} as Record<string, string>
  if (paramFontName && !('FAMILY_NAME' in props)) props['FAMILY_NAME'] = paramFontName
  if (!('FONT_ASCENT' in props)) props['FONT_ASCENT'] = String(baseline)
  if (!('FONT_DESCENT' in props)) props['FONT_DESCENT'] = String(h - baseline)
  if (levels) props['BITS_PER_PIXEL'] = String(levels.bits)
  else if (props['BITS_PER_PIXEL'] !== '1') delete props['BITS_PER_PIXEL']
  const propKeys = Object.keys(props)
  if (propKeys.length > 0) {
    lines.push(`STARTPROPERTIES ${propKeys.length}`)
    for (const key of propKeys) {
      const val = props[key]
      if (NUMERIC_PROPS.has(key) && /^-?\d+$/.test(val)) {
        lines.push(`${key} ${val}`)
      } else {
        lines.push(`${key} "${val}"`)
      }
    }
    lines.push('ENDPROPERTIES')
  }

  // Determine which glyphs to include: skip empty ones unless space or has metadata
  const includeIdx: number[] = []
  for (let i = 0; i < glyphCount; i++) {
    const charCode = startChar + i
    const gm = glyphMeta?.[i]
    if (charCode === 0x20 || gm) { includeIdx.push(i); continue }
    if (!isGlyphEmpty(fontData, i * bpg, bpg)) includeIdx.push(i)
  }

  lines.push(`CHARS ${includeIdx.length}`)

  const bbOffY = -(h - baseline)

  for (const i of includeIdx) {
    const charCode = startChar + i
    const gm = glyphMeta?.[i]
    const name = gm?.name || (charCode >= 33 && charCode <= 126 ? String.fromCharCode(charCode) : `char${charCode}`)

    lines.push(`STARTCHAR ${name}`)
    lines.push(`ENCODING ${charCode}`)
    if (gm?.swidth) {
      lines.push(`SWIDTH ${gm.swidth[0]} ${gm.swidth[1]}`)
    } else {
      const pointSize = meta?.pointSize || h
      const xDpi = meta?.xDpi || 75
      const swidth = Math.round((w * 72000) / (pointSize * xDpi))
      lines.push(`SWIDTH ${swidth} 0`)
    }
    if (gm?.dwidth) {
      lines.push(`DWIDTH ${gm.dwidth[0]} ${gm.dwidth[1]}`)
    } else {
      lines.push(`DWIDTH ${w} 0`)
    }
    lines.push(`BBX ${w} ${h} 0 ${bbOffY}`)
    lines.push('BITMAP')

    const offset = i * bpg
    for (let y = 0; y < h; y++) {
      const start = offset + y * rowBytes
      const row = levels
        ? packIndices(Uint8Array.from({ length: w }, (_, x) => getBit(fontData, start, x) ? levels.at((i * h + y) * w + x) : 0), levels.bits)
        : fontData.subarray(start, start + rowBytes)
      let hex = ''
      for (const byte of row) hex += byte.toString(16).toUpperCase().padStart(2, '0')
      lines.push(hex)
    }
    lines.push('ENDCHAR')
  }

  lines.push('ENDFONT')
  lines.push('')
  return lines.join('\n')
}
