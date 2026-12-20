import { writeStoredZip } from '../containers/zipWriter'
import type { FontConversionData } from '../fontLoad'
import { buildOutlines, type OutlineGlyph } from './openType'

const declaration = '<?xml version="1.0" encoding="UTF-8"?>'

function xml(value: string) {
  return value.replace(/[^\t\n\r\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}

type Value = string | number | Value[]

function plist(value: Value | Record<string, Value>) {
  function encode(v: Value | Record<string, Value>): string {
    if (typeof v === 'string') return '<string>' + xml(v) + '</string>'
    if (typeof v === 'number') return '<integer>' + v + '</integer>'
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

function glyphName(code: number | undefined, id: number) {
  if (id === 0) return '.notdef'
  if (code === undefined) return 'glyph' + id
  if (code === 32) return 'space'
  if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) return String.fromCharCode(code)
  return (code <= 0xffff ? 'uni' : 'u') + hex(code)
}

function glif(g: OutlineGlyph, name: string, code: number | undefined) {
  const lines = [declaration, `<glyph name="${xml(name)}" format="2">`, `  <advance width="${g.advanceWidth}"/>`]
  if (code !== undefined) lines.push(`  <unicode hex="${hex(code)}"/>`)
  if (g.contours.length) {
    lines.push('  <outline>')
    for (const contour of g.contours) {
      lines.push('    <contour>')
      // UFO uses PostScript winding. A line point at the start closes the path.
      for (let i = contour.length - 1; i >= 0; i--) {
        const { x, y } = contour[i]
        lines.push(`      <point x="${x}" y="${y}" type="line"/>`)
      }
      lines.push('    </contour>')
    }
    lines.push('  </outline>')
  }
  return lines.join('\n') + '\n</glyph>\n'
}

function packageName(family: string) {
  // Keep the archive in one portable directory, even for imported font names.
  const name = Array.from(family.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')).slice(0, 60).join('')
    .replace(/^[. ]+|[. ]+$/g, '') || 'Font'
  return (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name) ? '_' : '') + name + '.ufo'
}

/** UFO 3 ZIP with one default layer of editable GLIF 2 outlines. */
export function writeUfo(font: FontConversionData): Uint8Array {
  const { family, unitsPerEm, ascent, descent, scale, glyphs, mapping } = buildOutlines(font)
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

  const codes = new Map<number, number>()
  for (const [code, id] of mapping) codes.set(id, code)
  const contents = new Map<string, string>()
  for (const [id, glyph] of glyphs.entries()) {
    const code = codes.get(id)
    const source = font.glyphMeta?.[id - 1]?.name
    const base = source && /^[A-Za-z_][A-Za-z0-9._-]*$/.test(source) ? source : glyphName(code, id)
    let name = base
    for (let n = 1; contents.has(name); n++) name = base + '.' + n
    // Numeric paths avoid collisions between e.g. A and a on Windows and macOS.
    const file = 'glyph' + id.toString().padStart(5, '0') + '.glif'
    contents.set(name, file)
    add('glyphs/' + file, glif(glyph, name, code))
  }
  add('glyphs/contents.plist', plist(Object.fromEntries(contents)))
  add('lib.plist', plist({ 'public.glyphOrder': [...contents.keys()] }))
  return writeStoredZip(files)
}
