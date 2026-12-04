// What a cell of an imported PNG sheet will become, for the import preview.

import { type PngImportSettings } from './pngImport'
import { cpToUnicode, type Charset } from '../charsets'
import { unicodeName } from '../unicodeNames'

/**
 * Cell index (reading order) under a point given in image pixels, or null when
 * the point is on a border, in a gap or off the grid.
 */
export function cellAt(
  x: number, y: number, s: PngImportSettings, grid: { cols: number; rows: number },
): number | null {
  const gx = x / s.scale - s.borderX
  const gy = y / s.scale - s.borderY
  if (gx < 0 || gy < 0) return null
  const col = Math.floor(gx / (s.glyphWidth + s.gapX))
  const row = Math.floor(gy / (s.glyphHeight + s.gapY))
  if (col >= grid.cols || row >= grid.rows) return null
  if (gx - col * (s.glyphWidth + s.gapX) >= s.glyphWidth) return null
  if (gy - row * (s.glyphHeight + s.gapY) >= s.glyphHeight) return null
  return row * grid.cols + col
}

export interface CellTarget {
  /** Character code the glyph is stored at in the new font */
  code: number
  /** The text it stands for */
  char: string
  /** Code points of that text, formatted U+XXXX */
  codePoints: string
  /** Unicode name, when it is a single known code point */
  name?: string
  /** False for controls, spaces and the like, which would show as nothing */
  printable: boolean
}

/**
 * Where cell `cell` will land. With mapping text the i-th cell becomes its i-th
 * character; otherwise cells run on from `startChar` and the codepage says what
 * each code means. Null means the cell is not imported.
 */
export function cellTarget(cell: number, startChar: number, codepage: Charset, mapping?: string): CellTarget | null {
  let code: number
  let char: string
  if (mapping) {
    const mapped = [...mapping][cell]
    if (mapped === undefined) return null
    code = mapped.codePointAt(0)!
    char = mapped
  } else {
    code = startChar + cell
    if (code > 0x10FFFF) return null
    // Codepages only redefine the first 256 codes
    char = code < 256 ? cpToUnicode(code, codepage) : String.fromCodePoint(code)
  }

  const points = [...char].map(c => c.codePointAt(0)!)
  return {
    code,
    char,
    codePoints: points.map(p => 'U+' + p.toString(16).toUpperCase().padStart(4, '0')).join(' '),
    name: points.length === 1 ? unicodeName(points[0]) : undefined,
    printable: !/^[\p{C}\p{Z}]*$/u.test(char),
  }
}
