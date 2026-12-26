import { describe, expect, it } from 'vitest'
import { extractZipEntry, parseZip } from '../containers/zip'
import { loadFontFile } from '../fontLoad'
import { saveFontFile, saveFontFileAsync } from '../fontSave'
import { writeUfo } from './ufoWriter'
import type { FontColor } from '../fontColor'

function sample() {
  // Blank space, a 3x3 ring and a dot at the right edge of a 10-pixel cell.
  const data = new Uint8Array([0, 0, 0, 0, 0, 0, 224, 0, 160, 0, 224, 0, 0, 0, 0, 64, 0, 0])
  const font = loadFontFile('Test.bin', data.buffer, { width: 10, height: 3, startChar: 32 })
  font.baseline = 2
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

/** The sample's ring in three colors, with a dot of plain text color. */
function colored(palette: FontColor['palette']) {
  const font = sample()
  const pixels = new Uint8Array(90)
  pixels.set([1, 1, 2], 30)
  pixels.set([1, 0, 2], 40)
  pixels.set([1, 3, 2], 50)
  pixels[79] = 3
  font.color = { pixels, palette }
  return font
}

const compact = (text = '') => text.replace(/\n\s*/g, '')
const LIB = 'com.github.googlei18n.ufo2ft.'

describe('UFO 3 color', () => {
  it('stacks layer glyphs without characters, and names the text color', async () => {
    const files = await unpack(writeUfo(colored([{ rgba: 0 }, { rgba: 0xff0000ff }, { rgba: 0x00ff0080 }, { rgba: 255, text: true }])))
    const lib = compact(files.get('lib.plist'))
    expect(lib).toContain('<string>u1FB02</string><string>O.color0</string><string>O.color1</string><string>O.color2</string></array>')
    expect(lib).toContain(`<key>${LIB}colorPalettes</key><array><array>` +
      '<array><real>1</real><real>0</real><real>0</real><real>1</real></array>' +
      '<array><real>0</real><real>1</real><real>0</real><real>0.50196</real></array>')
    // The dot is all text color, so it needs no layers
    expect(lib).toContain(`<key>${LIB}colorLayers</key><dict><key>O</key><array>` +
      '<array><string>O.color0</string><integer>65535</integer></array>' +
      '<array><string>O.color1</string><integer>0</integer></array>' +
      '<array><string>O.color2</string><integer>1</integer></array></array></dict>')
    const contents = files.get('glyphs/contents.plist')!
    expect(contents).toContain('<key>O.color2</key><string>glyph00006.glif</string>')
    const layer = files.get('glyphs/glyph00006.glif')!
    expect(layer).toContain('<advance width="400"/>')
    expect(layer).not.toContain('<unicode')
    expect(layer.match(/<contour>/g)).toHaveLength(1)
    // The plain glyph is still the whole ring
    expect(files.get('glyphs/glyph00002.glif')!.match(/<contour>/g)).toHaveLength(2)
  })

  it('describes translucent text color with paints', async () => {
    const lib = compact((await unpack(writeUfo(colored([{ rgba: 0 }, { rgba: 0xff0000ff }, { rgba: 51, text: true }, { rgba: 255, text: true }])))).get('lib.plist'))
    const paint = (name: string, index: number, alpha: number) => '<dict><key>Format</key><integer>10</integer>' +
      `<key>Glyph</key><string>${name}</string><key>Paint</key><dict><key>Format</key><integer>2</integer>` +
      `<key>PaletteIndex</key><integer>${index}</integer><key>Alpha</key><real>${alpha}</real></dict></dict>`
    expect(lib).toContain('<key>O</key><dict><key>Format</key><integer>1</integer><key>Layers</key><array>' + paint('O.color0', 65535, 1) + paint('O.color1', 0, 1) + paint('O.color2', 65535, 0.2) + '</array></dict></dict>')
  })

  it('uses the glyph itself as a layer of the same shape, and keeps names unique', async () => {
    const font = colored([{ rgba: 0 }, { rgba: 0xff0000ff }, { rgba: 0x00ff00ff }, { rgba: 0x0000ffff }])
    font.glyphMeta![2] = { name: 'O.color1' }
    const lib = compact((await unpack(writeUfo(font))).get('lib.plist'))
    expect(lib).toContain('<key>O</key><array><array><string>O</string><integer>0</integer></array>' +
      '<array><string>O.color1_</string><integer>1</integer></array>')
    expect(lib).toContain('<key>O.color1</key><array><array><string>O.color1</string><integer>2</integer></array></array>')
  })

  it('leaves out the color keys when nothing is colored', async () => {
    const font = colored([{ rgba: 0 }, ...Array(3).fill({ rgba: 255, text: true })])
    expect(writeUfo(font)).toEqual(writeUfo(sample()))
  })
})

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
