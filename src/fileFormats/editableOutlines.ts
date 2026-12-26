import type { FontConversionData } from '../fontLoad'
import { buildOutlines, traceColorLayers } from './openType'

function glyphName(code: number | undefined, id: number) {
  if (id === 0) return '.notdef'
  if (code === undefined) return 'glyph' + id
  if (code === 32) return 'space'
  if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) return String.fromCharCode(code)
  return (code <= 0xffff ? 'uni' : 'u') + code.toString(16).toUpperCase().padStart(4, '0')
}

/** Editable source formats share names, Unicode assignments and PostScript winding. */
export function buildEditableOutlines(font: FontConversionData) {
  const { glyphs, mapping, family, unitsPerEm, ascent, descent, scale } = buildOutlines(font)
  const codes = new Map<number, number>()
  for (const [code, id] of mapping) codes.set(id, code)
  const names = new Set<string>()
  const nextSuffix = new Map<string, number>()
  const named = glyphs.map((glyph, id) => {
    const { sourceIndex, contours, advanceWidth } = glyph
    const code = codes.get(id)
    const source = sourceIndex === undefined ? undefined : font.glyphMeta?.[sourceIndex]?.name
    const base = source && /^[A-Za-z_][A-Za-z0-9._-]*$/.test(source) ? source : glyphName(code, id)
    let name = base
    let suffix = nextSuffix.get(base) ?? 1
    while (names.has(name)) name = base + '.' + suffix++
    nextSuffix.set(base, suffix)
    names.add(name)
    // The tracer returns fresh TrueType contours with the opposite winding.
    const layers = traceColorLayers(font, glyph, scale, ascent)
    for (const contour of [contours, ...layers.map(layer => layer.contours)].flat()) contour.reverse()
    return { name, code, advanceWidth, contours, layers }
  })
  return { glyphs: named, family, unitsPerEm, ascent, descent, scale }
}

export type EditableGlyph = ReturnType<typeof buildEditableOutlines>['glyphs'][number]
