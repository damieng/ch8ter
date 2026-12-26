import { describe, expect, it } from 'vitest'
import { loadFontFile } from '../fontLoad'
import { saveFontFile, saveFontFileAsync, TEXT_FORMATS } from '../fontSave'
import { writeGlyphs } from './glyphsWriter'

function sample() {
  // Two-byte rows. A blank space, a ring with a counter, and a right-edge pixel.
  const data = Uint8Array.of(0, 0, 0, 0, 0, 0, 224, 0, 160, 0, 224, 0, 0, 0, 0, 64, 0, 0)
  const font = loadFontFile('Sample.bin', data.buffer, { width: 10, height: 3, startChar: 32 })
  font.baseline = 2
  font.capHeight = 2
  font.xHeight = 1
  font.spacingMode = 'proportional'
  font.glyphMeta = [{ dwidth: [2, 0] }, { dwidth: [4, 0] }, null]
  font.encodings = [32, 79, 0x1fb02]
  return font
}

describe('Glyphs 3 color', () => {
  function colored(solid = false) {
    const font = sample()
    const pixels = new Uint8Array(90)
    pixels.set([1, 1, 2], 30)
    pixels.set([1, 0, 2], 40)
    pixels.set([1, 3, 2], 50)
    pixels[79] = 3
    const entry = { rgba: 255, text: true }
    font.color = { pixels, palette: solid ? [{ rgba: 0 }, entry, entry, entry]
      : [{ rgba: 0 }, { rgba: 0xff8000ff }, { rgba: 0x00000033, text: true }, entry] }
    return font
  }

  it('stacks palette layers above the master and keeps it as the plain shape', () => {
    const text = writeGlyphs(colored())
    expect(text).toContain('customParameters = ({ name = "Color Palettes"; value = (((255,128,0,255), (0,0,0,51), (0,0,0,255))); });')
    const [, , , ring, dot] = text.split('glyphname = ')
    // The text color by its own name, and a shade of it as the nearest thing Glyphs has
    expect([...ring.matchAll(/colorPalette = (.+?);/g)].map(m => m[1])).toEqual(['"*"', '0', '1'])
    expect(ring.match(/associatedMasterId = Regular;/g)).toHaveLength(3)
    expect(ring.match(/layerId = Regular;/g)).toHaveLength(1)
    expect(ring.match(/width = 400;/g)).toHaveLength(4)
    const master = ring.split('associatedMasterId')[0]
    expect(master.match(/closed = 1;/g)).toHaveLength(2)
    expect(dot).not.toContain('colorPalette')
    const ids = [...text.matchAll(/layerId = "(.+?)";/g)].map(m => m[1])
    expect(ids).toHaveLength(3)
    expect(new Set(ids).size).toBe(3)
    for (const id of ids) expect(id).toMatch(/^[\dA-F]{8}-[\dA-F]{4}-4[\dA-F]{3}-[89AB][\dA-F]{3}-[\dA-F]{12}$/)
  })

  it('writes a font entirely in the text color like a mono one', () => {
    expect(writeGlyphs(colored(true))).toBe(writeGlyphs(sample()))
  })
})

describe('Glyphs 3 export', () => {
  it('writes one Regular master with matching layers and baseline-relative metrics', async () => {
    const font = sample()
    const text = writeGlyphs(font)
    expect(TEXT_FORMATS.has('glyphs')).toBe(true)
    expect(saveFontFile('.GLYPHS', font)).toBe(text)
    expect(await saveFontFileAsync('glyphs', font)).toBe(text)
    expect(text).toContain('.formatVersion = 3;')
    expect(text).toContain('unitsPerEm = 300;')
    expect(text).toContain('id = Regular;')
    expect(text.match(/layerId = Regular;/g)).toHaveLength(4)
    expect([...text.matchAll(/pos = (-?\d+);/g)].map(m => Number(m[1]))).toEqual([200, 200, 100, 0, -100, 0])
  })

  it('keeps spaces, advances, closed contours and decimal non-BMP code points', () => {
    const [, notdef, space, ring, dot] = writeGlyphs(sample()).split('glyphname = ')
    expect(notdef).toContain('".notdef"')
    expect(notdef).not.toContain('unicode =')
    expect(space).toContain('width = 200;')
    expect(space).not.toContain('shapes =')
    expect(ring).toContain('"O";\nunicode = 79;')
    expect(ring).toContain('width = 400;')
    expect(ring.match(/closed = 1;/g)).toHaveLength(2)
    expect(ring.match(/,l\)/g)).toHaveLength(8)
    expect(ring).toContain(',-100,l)')
    expect(dot).toContain(`"u1FB02";\nunicode = ${0x1fb02};`)
    // The closing node is the start point in the equivalent UFO outline.
    expect(dot).toContain('nodes = ((1000,0,l),(1000,100,l),(900,100,l),(900,0,l));')
  })

  it('escapes quoted metadata and disambiguates repeated names and encodings', () => {
    const font = sample()
    font.fontName = 'Tést "A" \\ B\x01'
    font.meta = { properties: {}, copyright: '© Studio\n2026' }
    font.encodings = [65, 97, 65]
    font.glyphMeta = [{ name: 'Alt' }, { name: 'Alt.1' }, { name: 'Alt' }]
    const text = writeGlyphs(font)
    expect(text).toContain(String.raw`familyName = "Tést \"A\" \\ B";`)
    expect(text).toContain(String.raw`value = "© Studio\n2026";`)
    expect(text.match(/unicode = 65;/g)).toHaveLength(1)
    expect(text).toContain('glyphname = "Alt.2";')
  })

  it('uses the Spectrum mapping when the font has no explicit encodings', () => {
    const font = sample()
    font.detectedCharset = 'zx'
    font.startChar = 94
    font.encodings = null
    const text = writeGlyphs(font)
    expect(text).toContain('unicode = 8593;')
    expect(text).toContain('unicode = 163;')
  })
})
