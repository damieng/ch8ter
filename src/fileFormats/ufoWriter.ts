import { writeStoredZip } from '../containers/zipWriter'
import { type FontColor, paletteSets } from '../fontColor'
import type { FontConversionData } from '../fontLoad'
import { TEXT_COLOR, isShade } from './colorLayers'
import { buildEditableOutlines, type EditableGlyph } from './editableOutlines'

const declaration = '<?xml version="1.0" encoding="UTF-8"?>'

function xml(value: string) {
  return value.replace(/[^\t\n\r\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}

/** A fraction, which a property list must keep apart from whole numbers. */
class Real {
  readonly value: number
  constructor(value: number) { this.value = value }
}

type Value = string | number | Real | Value[] | { [key: string]: Value }

function plist(value: Value) {
  function encode(v: Value): string {
    if (typeof v === 'string') return '<string>' + xml(v) + '</string>'
    if (typeof v === 'number') return '<integer>' + v + '</integer>'
    if (v instanceof Real) return '<real>' + v.value + '</real>'
    if (Array.isArray(v)) return '<array>\n' + v.map(encode).join('\n') + '\n</array>'
    const entries = Object.entries(v).map(([key, item]) => '<key>' + xml(key) + '</key>' + encode(item))
    return '<dict>\n' + entries.join('\n') + '\n</dict>'
  }
  return declaration + '\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n' +
    '<plist version="1.0">\n' + encode(value) + '\n</plist>\n'
}

function hex(code: number) {
  return code.toString(16).toUpperCase().padStart(4, '0')
}

function glif(g: Pick<EditableGlyph, 'name' | 'code' | 'advanceWidth' | 'contours'>) {
  const { name, code } = g
  const lines = [declaration, `<glyph name="${xml(name)}" format="2">`, `  <advance width="${g.advanceWidth}"/>`]
  if (code !== undefined) lines.push(`  <unicode hex="${hex(code)}"/>`)
  if (g.contours.length) {
    lines.push('  <outline>')
    for (const contour of g.contours) {
      lines.push('    <contour>')
      for (const { x, y } of contour) {
        lines.push(`      <point x="${x}" y="${y}" type="line"/>`)
      }
      lines.push('    </contour>')
    }
    lines.push('  </outline>')
  }
  return lines.join('\n') + '\n</glyph>\n'
}

/** An opacity or color channel as a fraction, rounded without losing its byte. */
function fraction(byte: number) {
  return new Real(+(byte / 255).toFixed(5))
}

/**
 * The color layers as ufo2ft and fontmake compile them. Each layer is a glyph,
 * stacked bottom first. Only paints can give the text color an opacity, so
 * glyphs that need it are described with those. The formats are COLR version 1's:
 * 1 stacks layers, 10 fills a glyph and 2 is a plain color.
 */
function colorSource(glyphs: EditableGlyph[], color: FontColor) {
  const names = new Set(glyphs.map(g => g.name))
  const added: Parameters<typeof glif>[0][] = []
  const stacks: Record<string, Value> = {}
  for (const g of glyphs) {
    if (!g.layers.length) continue
    const paints = g.layers.some(layer => isShade(color, layer.index))
    const layers = g.layers.map(({ index, whole, contours }, i) => {
      let name = g.name
      if (!whole) {
        name += '.color' + i
        while (names.has(name)) name += '_'
        names.add(name)
        added.push({ name, code: undefined, advanceWidth: g.advanceWidth, contours })
      }
      const entry = color.palette[index]
      // The palette leaves out the transparent entry
      const number = entry.text ? TEXT_COLOR : index - 1
      if (!paints) return [name, number]
      const solid = { Format: 2, PaletteIndex: number, Alpha: fraction(entry.text ? entry.rgba & 255 : 255) }
      return { Format: 10, Glyph: name, Paint: solid }
    })
    stacks[g.name] = paints ? { Format: 1, Layers: layers } : layers
  }
  const lib: Record<string, Value> = Object.keys(stacks).length ? {
    'com.github.googlei18n.ufo2ft.colorPalettes':
      paletteSets(color).map(({ colors }) => colors.slice(1).map(({ rgba }) => [24, 16, 8, 0].map(shift => fraction(rgba >>> shift & 255)))),
    'com.github.googlei18n.ufo2ft.colorLayers': stacks,
  } : {}
  return { added, lib }
}

function packageName(family: string) {
  // Keep the archive in one portable directory, even for imported font names.
  const name = Array.from(family.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')).slice(0, 60).join('')
    .replace(/^[. ]+|[. ]+$/g, '') || 'Font'
  return (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name) ? '_' : '') + name + '.ufo'
}

/** UFO 3 ZIP with one default layer of editable GLIF 2 outlines. */
export function writeUfo(font: FontConversionData): Uint8Array {
  const { family, unitsPerEm, ascent, descent, scale, glyphs } = buildEditableOutlines(font)
  const root = packageName(family)
  const files: { path: string; data: Uint8Array }[] = []
  const encoder = new TextEncoder()
  function add(path: string, text: string) {
    files.push({ path: root + '/' + path, data: encoder.encode(text) })
  }

  const info: Record<string, Value> = {
    familyName: family, styleName: 'Regular', unitsPerEm, ascender: ascent, descender: -descent,
  }
  if (font.capHeight && font.capHeight > 0) info.capHeight = font.capHeight * scale
  if (font.xHeight && font.xHeight > 0) info.xHeight = font.xHeight * scale
  if (font.meta?.copyright) info.copyright = font.meta.copyright
  add('metainfo.plist', plist({ creator: 'com.damieng.ch8ter', formatVersion: 3 }))
  add('fontinfo.plist', plist(info))
  add('layercontents.plist', plist([['public.default', 'glyphs']]))

  const { added, lib } = font.color ? colorSource(glyphs, font.color) : { added: [], lib: {} }
  const contents = new Map<string, string>()
  for (const [id, glyph] of [...glyphs, ...added].entries()) {
    // Numeric paths avoid collisions between e.g. A and a on Windows and macOS.
    const file = 'glyph' + id.toString().padStart(5, '0') + '.glif'
    contents.set(glyph.name, file)
    add('glyphs/' + file, glif(glyph))
  }
  add('glyphs/contents.plist', plist(Object.fromEntries(contents)))
  add('lib.plist', plist({ 'public.glyphOrder': [...contents.keys()], ...lib }))
  return writeStoredZip(files)
}
