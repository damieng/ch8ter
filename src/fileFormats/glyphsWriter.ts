import { type FontColor, isFullText, paletteSets } from '../fontColor'
import type { FontConversionData } from '../fontLoad'
import { buildEditableOutlines, type EditableGlyph } from './editableOutlines'

// A single master only needs an ID unique within this document.
const masterId = 'Regular'

// Quoted OpenStep strings support JSON's common escapes, but not its \uXXXX form.
function quote(value: string) {
  return JSON.stringify(value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff]/gu, ''))
}

function shapes(contours: EditableGlyph['contours']) {
  const paths = contours.map(contour => {
    const nodes = contour.map(({ x, y }) => `(${x},${y},l)`)
    // Glyphs stores the start point of a closed contour last.
    nodes.push(nodes.shift()!)
    return `{ closed = 1; nodes = (${nodes.join(',')}); }`
  })
  return paths.length ? [`shapes = (\n${paths.join(',\n')}\n);`] : []
}

/** Layers need an ID that is unique in the document, in the form of a UUID. */
function layerId(glyph: number, layer: number) {
  const digits = (value: number, length: number) => value.toString(16).toUpperCase().padStart(length, '0')
  return quote(`${digits(glyph, 8)}-0000-4000-8000-${digits(layer, 12)}`)
}

function glyphSource({ name, code, contours, advanceWidth, layers }: EditableGlyph, id: number, color?: FontColor) {
  const lines = ['{', `glyphname = ${quote(name)};`]
  // Version 3 uses decimal Unicode scalars, not hexadecimal strings.
  if (code !== undefined) lines.push(`unicode = ${code};`)
  lines.push('layers = ({', `layerId = ${masterId};`, `width = ${advanceWidth};`)
  lines.push(...shapes(contours))
  // The master layer is what apps without color show. Glyphs stacks the others in this order.
  layers.forEach((layer, i) => lines.push('},', '{', `associatedMasterId = ${masterId};`,
    // Its palette leaves out the transparent entry
    `attr = { colorPalette = ${isFullText(color!.palette[layer.index]) ? '"*"' : layer.index - 1}; };`,
    `layerId = ${layerId(id, i)};`, `width = ${advanceWidth};`, ...shapes(layer.contours)))
  lines.push('});', '}')
  return lines.join('\n')
}

/** Glyphs 3 single-file source. See GlyphsSDK/GlyphsFileFormat/GlyphsFileFormatv3.md. */
export function writeGlyphs(font: FontConversionData): string {
  const { glyphs, family, unitsPerEm, ascent, descent, scale } = buildEditableOutlines(font)
  const metrics = [
    ['ascender', ascent],
    ['cap height', font.capHeight && font.capHeight > 0 ? font.capHeight * scale : ascent],
    ['x-height', font.xHeight && font.xHeight > 0 ? font.xHeight * scale : Math.round(ascent * 0.7)],
    ['baseline', 0],
    ['descender', -descent],
    ['italic angle', 0],
  ] as const
  const lines = [
    '{',
    '.appVersion = "895";', // Same compatibility value as glyphsLib for generated sources.
    '.formatVersion = 3;',
    `familyName = ${quote(family)};`,
    'versionMajor = 1;',
    'versionMinor = 0;',
    `unitsPerEm = ${unitsPerEm};`,
    'axes = ({ name = Weight; tag = wght; });',
    `metrics = (${metrics.map(([type]) => `{ type = ${quote(type)}; }`).join(', ')});`,
    'fontMaster = ({',
    `id = ${masterId};`,
    'name = Regular;',
    'axesValues = (400);',
    `metricValues = (${metrics.map(([, pos]) => `{ pos = ${pos}; }`).join(', ')});`,
    '});',
    'instances = ({ name = Regular; axesValues = (400); });',
  ]
  if (font.meta?.copyright) {
    lines.push(`properties = ({ key = copyrights; value = ${quote(font.meta.copyright)}; });`)
  }
  const { color } = font
  if (color && glyphs.some(g => g.layers.length)) {
    const palettes = paletteSets(color).map(({ colors }) => `(${colors.slice(1)
      .map(({ rgba }) => `(${[24, 16, 8, 0].map(shift => rgba >>> shift & 255).join(',')})`).join(', ')})`)
    lines.push(`customParameters = ({ name = "Color Palettes"; value = (${palettes.join(',\n')}); });`)
  }
  lines.push('glyphs = (', glyphs.map((glyph, id) => glyphSource(glyph, id, color)).join(',\n'), ');', '}', '')
  return lines.join('\n')
}
