import { describe, expect, it } from 'vitest'
import { extractZipEntry, parseZip } from '../containers/zip'
import { loadFontFile } from '../fontLoad'
import { saveFontFile, saveFontFileAsync } from '../fontSave'
import { writeUfo } from './ufoWriter'

function sample() {
  // Blank space, a 3x3 ring and a dot at the right edge of a 10-pixel cell.
  const data = new Uint8Array([0, 0, 0, 0, 0, 0, 224, 0, 160, 0, 224, 0, 0, 0, 0, 64, 0, 0])
  const font = loadFontFile('Test.bin', data.buffer, { width: 10, height: 3, startChar: 32 })
  font.baseline = 1
  font.spacingMode = 'proportional'
  font.glyphMeta = [{ dwidth: [2, 0] }, { dwidth: [4, 0] }, null]
  font.encodings = [32, 79, 0x1fb02]
  return font
}

async function unpack(bytes: Uint8Array) {
  const { entries } = parseZip(bytes)
  const roots = new Set(entries.map(e => e.path.split('/')[0]))
  expect(roots.size).toBe(1)
  const [root] = roots
  expect(root.endsWith('.ufo')).toBe(true)
  const files = new Map<string, string>()
  for (const entry of entries) {
    expect(entry.path.split('/')).not.toContain('..')
    files.set(entry.path.slice(root.length + 1), new TextDecoder().decode(await extractZipEntry(bytes, entry)))
  }
  return files
}

describe('UFO 3 download', () => {
  it('writes a single editable package with a default layer, metadata and glyph order', async () => {
    const font = sample()
    const bytes = writeUfo(font)
    expect(saveFontFile('.ufoz', font)).toEqual(bytes)
    expect(await saveFontFileAsync('ufo', font)).toEqual(bytes)
    const files = await unpack(bytes)
    expect(files.get('metainfo.plist')).toContain('<key>formatVersion</key><integer>3</integer>')
    expect(files.get('layercontents.plist')).toContain('<string>public.default</string>\n<string>glyphs</string>')
    expect(files.get('fontinfo.plist')).toContain('<key>unitsPerEm</key><integer>300</integer>')
    expect(files.get('fontinfo.plist')).toContain('<key>ascender</key><integer>200</integer>')
    expect(files.get('fontinfo.plist')).toContain('<key>descender</key><integer>-100</integer>')
    expect(files.get('lib.plist')).toContain('<string>.notdef</string>\n<string>space</string>\n<string>O</string>\n<string>u1FB02</string>')
    expect(files.get('glyphs/contents.plist')).toContain('<key>O</key><string>glyph00002.glif</string>')
    expect(files.get('glyphs/glyph00000.glif')).not.toContain('<unicode')
  })

  it('keeps proportional blank glyphs, counters, baseline and non-BMP characters', async () => {
    const files = await unpack(writeUfo(sample()))
    const space = files.get('glyphs/glyph00001.glif')!
    expect(space).toContain('<advance width="200"/>')
    expect(space).not.toContain('<outline>')
    const ring = files.get('glyphs/glyph00002.glif')!
    expect(ring).toContain('<advance width="400"/>')
    expect(ring.match(/<contour>/g)).toHaveLength(2)
    expect(ring.match(/type="line"/g)).toHaveLength(8)
    expect(ring).toContain('y="-100"')
    const dot = files.get('glyphs/glyph00003.glif')!
    expect(dot).toContain('<unicode hex="1FB02"/>')
    expect(dot).toContain('<point x="1000" y="0" type="line"/>')
  })

  it('escapes metadata and keeps glyph names, paths and Unicode assignments unique', async () => {
    const font = sample()
    font.fontName = '../Tést & <Demo>\\..\x01'
    font.glyphMeta = [{ name: 'A' }, { name: 'a' }, { name: 'A' }]
    font.encodings = [65, 97, 65]
    const bytes = writeUfo(font)
    const paths = parseZip(bytes).entries.map(e => e.path.toLowerCase())
    expect(new Set(paths).size).toBe(paths.length)
    expect(paths.every(p => p.startsWith('_tést & _demo__.._.ufo/'))).toBe(true)
    const files = await unpack(bytes)
    expect(files.get('fontinfo.plist')).toContain('Tést &amp; &lt;Demo&gt;')
    expect(files.get('glyphs/glyph00003.glif')).toContain('name="A.1"')
    expect(files.get('glyphs/glyph00003.glif')).not.toContain('<unicode')
  })
})
