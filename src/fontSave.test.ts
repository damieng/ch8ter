import { describe, it, expect } from 'vitest'
import { CODE_RANGES, keepsGlyphs, saveFontFile, savesEverything, TEXT_FORMATS, type FontWriteData } from './fontSave'
import { loadFontFile } from './fontLoad'
import { describeOpenedFile } from './openFile'
import { createFont } from './fontModel'
import { bpr } from './bitUtils'
import { setPixel } from './fontOps'
import { fontToConversionData } from './fontOps'

/** A small 8x8 font with a few inked glyphs and complete metadata. */
function sampleFont(): FontWriteData {
  const f = createFont(new Uint8Array(96 * 8), 'roundtrip.ch8', 32, 8, 8)
  for (const ch of ['A', 'B', 'a', '0']) {
    const idx = ch.charCodeAt(0) - 32
    for (let y = 1; y < 7; y++) setPixel(f, idx, 1, y, true)
  }
  const d = fontToConversionData(f)
  return {
    fontData: d.fontData,
    glyphWidth: 8,
    glyphHeight: 8,
    startChar: 32,
    glyphCount: 96,
    baseline: 7,
    meta: { properties: {}, family: 'Round Trip' },
    glyphMeta: null,
    fontName: 'RoundTrip',
  }
}

function toBuffer(bytes: Uint8Array | string): ArrayBuffer {
  const u8 = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes
  return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer
}

describe('saveFontFile: dispatch', () => {
  it('accepts the extension with or without a leading dot', () => {
    const data = sampleFont()
    expect(saveFontFile('ch8', data as never)).toBeInstanceOf(Uint8Array)
    expect(saveFontFile('.ch8', data as never)).toBeInstanceOf(Uint8Array)
  })

  it('is case-insensitive about the extension', () => {
    const data = sampleFont()
    expect(saveFontFile('BDF', data as never)).toBeTypeOf('string')
    expect(saveFontFile('.Bdf', data as never)).toBeTypeOf('string')
  })

  it('rejects an unknown format and names it', () => {
    expect(() => saveFontFile('xyz', sampleFont() as never)).toThrow(/Unsupported output format/)
    expect(() => saveFontFile('xyz', sampleFont() as never)).toThrow(/xyz/)
  })

  it('returns text for the text formats and bytes for the rest', () => {
    const data = sampleFont()
    for (const ext of TEXT_FORMATS) {
      expect(typeof saveFontFile(ext, data as never), ext).toBe('string')
    }
    for (const ext of ['ch8', 'psf', 'fzx', 'cpi', 'fon', 'geos', '64c', 'tap']) {
      expect(saveFontFile(ext, data as never), ext).toBeInstanceOf(Uint8Array)
    }
  })

  it('covers the formats shared by Save As and the CLI', () => {
    // If a writer is added without a case here, this list makes it obvious
    const supported = [
      'ch8', 'bdf', 'psf', 'yaff', 'draw', 'fzx', 'fnt', 'windows', 'pcf', 'pdb', 'prc',
      'amiga', 'atari8', 'ega', 'bbc', 'com', 'cpi', 'fon', 'geos', '64c', 'tap', 'psf1',
      'ssd', 'dsk', 'mgt', 'cpcdsk', 'bas', 'ufo', 'glyphs', 'fok',
    ]
    for (const ext of supported) {
      expect(() => saveFontFile(ext, sampleFont() as never), ext).not.toThrow()
    }
  })
})

describe('saveFontFile: formats with fixed character codes', () => {
  /** One solid 8x8 glyph for the character code, in a font starting at another. */
  const solid = (code: number, startChar: number): FontWriteData => {
    const fontData = new Uint8Array(96 * 8)
    fontData.fill(0xFF, (code - startChar) * 8, (code - startChar + 1) * 8)
    return { ...sampleFont(), fontData, startChar, detectedCharset: 'iso8859_1' }
  }

  it.each([['ega', 'a.com'], ['com', 'a.com'], ['tap', 'a.tap'], ['psf1', 'a.psf'], ['bbc', 'a.bbc'], ['atari8', 'a.fnt']])(
    'puts each character at its own code in %s when the font does not start at 0', (format, file) => {
      const back = loadFontFile(file, toBuffer(saveFontFile(format, solid(65, 32) as never)))
      const inked = Array.from({ length: back.glyphCount }, (_, i) => i).filter(i => back.fontData[i * 8] === 0xFF)
      expect(inked.map(i => i + back.startChar)).toEqual([65])
    })

  it.each(['ega', 'com', 'tap', 'mgt', 'dsk', 'psf1', 'bbc', 'ssd', 'bas', 'cpcdsk', 'atari8', 'fzx', 'geos', 'fok'])(
    'refuses to write a blank %s file for a font whose characters it cannot hold', format => {
      expect(() => saveFontFile(format, solid(0x410, 0x400) as never)).toThrow(/^No .+ characters in range \d+-\d+$/)
    })

  it.each(['64c', 'c64rom', 'msx', 'msxbsave'])('refuses a font with no characters %s has', format => {
    expect(() => saveFontFile(format, solid(0x410, 0x400) as never)).toThrow('This font has no characters in the')
  })

  it('refuses a font whose only characters in range are blank', () => {
    expect(() => saveFontFile('atari8', solid(200, 110) as never)).toThrow('No Atari 8-bit characters in range 0-127')
    expect(() => saveFontFile('atari8', { ...solid(65, 32), fontData: new Uint8Array(96 * 8) } as never)).not.toThrow()
  })

  it('writes a C64 ROM for a font with characters in only one bank', () => {
    const lowercase = { ...solid(0x61, 0x61), glyphCount: 26, fontData: new Uint8Array(26 * 8).fill(0xFF) }
    const rom = saveFontFile('c64rom', lowercase as never) as Uint8Array
    expect(rom.subarray(0, 1024).some(Boolean)).toBe(false)
    expect(rom.subarray(2048, 3072).some(Boolean)).toBe(true)
  })
})

describe('saveFontFile: round-trips through the loader', () => {
  // Formats loadFontFile handles as a single font. .cpi/.fon are containers and
  // go through describeOpenedFile instead, covered further down.
  const singleFont: [string, string][] = [
    ['ch8', 'out.ch8'], ['bdf', 'out.bdf'], ['psf', 'out.psf'], ['yaff', 'out.yaff'],
    ['draw', 'out.draw'], ['fzx', 'out.fzx'], ['pcf', 'out.pcf'], ['pdb', 'out.pdb'],
    ['prc', 'out.prc'],
    ['bbc', 'out.bbc'], ['64c', 'out.64c'], ['tap', 'out.tap'], ['ega', 'out.com'],
  ]

  // These formats always describe a full 256-character set, so they reload at
  // character code 0 regardless of where the source font started.
  const fullCharset = new Set(['64c', 'tap', 'ega'])

  for (const [ext, filename] of singleFont) {
    it(`reloads a ${ext} it just wrote with the same cell size`, () => {
      const written = saveFontFile(ext, sampleFont() as never)
      const result = loadFontFile(filename, toBuffer(written))
      expect(result.glyphWidth, `${ext} width`).toBe(8)
      expect(result.glyphHeight, `${ext} height`).toBe(8)
      // Full-charset formats reset the start code; others keep the source's
      expect(result.startChar, `${ext} startChar`).toBe(fullCharset.has(ext) ? 0 : 32)
    })
  }

  it('reloads a CPI as a container with the same cell size', () => {
    const written = saveFontFile('cpi', sampleFont() as never) as Uint8Array
    const out = describeOpenedFile('out.cpi', toBuffer(written))
    expect(out.kind).toBe('container')
    if (out.kind !== 'container') return
    expect(out.descriptor.fonts[0].width).toBe(8)
    expect(out.descriptor.fonts[0].height).toBe(8)
  })

  it('reloads a FON as a container with the same cell size', () => {
    const written = saveFontFile('fon', sampleFont() as never) as Uint8Array
    const out = describeOpenedFile('out.fon', toBuffer(written))
    expect(out.kind).toBe('container')
    if (out.kind !== 'container') return
    expect(out.descriptor.fonts[0].width).toBe(8)
    expect(out.descriptor.fonts[0].height).toBe(8)
  })

  it('reloads a GEOS CVT as a container', () => {
    const data = { ...sampleFont(), glyphMeta: Array.from({ length: 96 }, () => ({ dwidth: [8, 0] })) }
    const written = saveFontFile('geos', data as never) as Uint8Array
    const out = describeOpenedFile('out.cvt', toBuffer(written))
    expect(out.kind).toBe('container')
  })

  it('preserves the pixels of a glyph through ch8', () => {
    const written = saveFontFile('ch8', sampleFont() as never) as Uint8Array
    const back = loadFontFile('out.ch8', toBuffer(written))
    // Glyph 'A' has ink at column 1, rows 1..6
    const idx = 0x41 - 32
    const bpg = 8 * 1
    const glyph = back.fontData.subarray(idx * bpg, (idx + 1) * bpg)
    expect(glyph[0]).toBe(0)
    expect(glyph[1]).toBe(0x40) // column 1 set
    expect(glyph[6]).toBe(0x40)
    expect(glyph[7]).toBe(0)
  })

  it('preserves the family name through BDF', () => {
    const written = saveFontFile('bdf', sampleFont() as never) as string
    expect(written).toContain('FAMILY_NAME')
    const back = loadFontFile('out.bdf', toBuffer(written))
    expect(back.meta?.family).toContain('Round')
  })

  it('writes a CPI that records the codepage it was given', () => {
    const data = { ...sampleFont(), detectedCharset: 'cp850' }
    const written = saveFontFile('cpi', data as never) as Uint8Array
    const out = describeOpenedFile('out.cpi', toBuffer(written))
    expect(out.kind).toBe('container')
    if (out.kind !== 'container') return
    // The codepage written into the header is read back per entry
    expect(out.descriptor.fonts[0].codepage).toBe(850)
  })
})

describe('saveFontFile: format-specific output', () => {
  it.each([[6, 8], [8, 7], [9, 8], [8, 16], [12, 16]])('round-trips %ix%i BIN and rejects CH8', (width, height) => {
    const bytes = Uint8Array.from({ length: 3 * bpr(width) * height }, (_, i) => i + 1)
    const data = fontToConversionData(createFont(bytes, 'font.bin', 0, width, height))
    expect(() => saveFontFile('ch8', data)).toThrow(/8x8/)
    const buf = toBuffer(saveFontFile('bin', data))
    expect(new Uint8Array(buf)).toEqual(bytes)
    expect(describeOpenedFile('font.bin', buf).kind).toBe('raw')
    const loaded = loadFontFile('font.bin', buf, { width, height })
    expect(loaded.glyphCount).toBe(3)
    expect(loaded.startChar).toBe(0)
    expect(loaded.fontData).toEqual(bytes)
  })

  it('writes ch8 as a plain copy of the glyph data', () => {
    const data = sampleFont()
    const out = saveFontFile('ch8', data as never) as Uint8Array
    expect([...out]).toEqual([...data.fontData])
  })

  it('produces a text BDF with the expected section markers', () => {
    const bdf = saveFontFile('bdf', sampleFont() as never) as string
    expect(bdf).toContain('STARTFONT')
    expect(bdf).toContain('ENDFONT')
    expect(bdf).toContain('STARTCHAR')
    expect(bdf).toContain('BITMAP')
  })

  it('produces an Amiga archive containing the font directory and hunk', () => {
    const lha = saveFontFile('amiga', sampleFont() as never) as Uint8Array
    // Stored LHA entries start with the level-0 header size byte, then "-lh0-"
    const asText = new TextDecoder('latin1').decode(lha)
    expect(asText).toContain('-lh0-')
    expect(asText).toContain('Fonts/')
  })

  it('writes nothing surprising into the glyph data for PSF1', () => {
    const out = saveFontFile('psf1', sampleFont() as never) as Uint8Array
    expect(out.length).toBeGreaterThan(4)
    // PSF1 magic is 0x36 0x04
    expect(out[0]).toBe(0x36)
    expect(out[1]).toBe(0x04)
  })
})

describe('keepsGlyphs', () => {
  /** An 8x8 font with a different solid glyph for each of these codes. */
  const font = (codes: number[], charset = 'iso8859_1'): FontWriteData => {
    const startChar = Math.min(...codes)
    const glyphCount = Math.max(...codes) - startChar + 1
    const fontData = new Uint8Array(glyphCount * 8)
    codes.forEach((code, i) => fontData.fill(0x11 + i, (code - startChar) * 8, (code - startChar + 1) * 8))
    return { ...sampleFont(), fontData, startChar, glyphCount, detectedCharset: charset }
  }

  // The writers refuse a font with nothing in range, which shows where their range ends
  it.each(Object.entries(CODE_RANGES))('knows the character codes that %s can hold', (format, [first, last]) => {
    for (const code of [first, last]) {
      expect(() => saveFontFile(format, font([code]) as never)).not.toThrow()
      expect(keepsGlyphs(format, font([code]))).toBe(true)
    }
    for (const code of [first - 1, last + 1].filter(c => c >= 0)) {
      expect(() => saveFontFile(format, font([code]) as never)).toThrow('characters in range')
      expect(keepsGlyphs(format, font([65, code]))).toBe(false)
    }
  })

  it('ignores blank glyphs that have no place', () => {
    const latin = { ...font([65]), startChar: 65, glyphCount: 200, fontData: new Uint8Array(200 * 8) }
    latin.fontData.fill(0xFF, 0, 8)
    expect(keepsGlyphs('atari8', latin)).toBe(true)
  })

  it('leaves formats that hold any character alone', () => {
    for (const format of ['bdf', 'yaff', 'bin', 'ttf', 'bmfont']) expect(keepsGlyphs(format, font([65, 0x410]))).toBe(true)
  })

  it('goes by character for C64 and MSX files', () => {
    const eAcute = 0xE9, a = 0x61, A = 0x41
    expect(keepsGlyphs('msx', font([A, eAcute]))).toBe(true)
    expect(keepsGlyphs('msx', font([A, 0x410]))).toBe(false)
    expect(keepsGlyphs('msxbsave', font([A, 0x410]))).toBe(false)
    expect(keepsGlyphs('64c', font([A, a]))).toBe(true)
    expect(keepsGlyphs('64c', font([A, eAcute]))).toBe(false)
    expect(keepsGlyphs('c64upper', font([A, a]))).toBe(false)
    // Lowercase is in the other bank
    expect(keepsGlyphs('c64rom', font([A, a]))).toBe(true)
    expect(keepsGlyphs('c64rom', font([A, eAcute]))).toBe(false)
  })

  it('counts a C64 reverse glyph as lost only when it is not the plain inverse', () => {
    const bank = font([1, 129], 'c64')
    expect(keepsGlyphs('c64mixed', bank)).toBe(true)
    expect(keepsGlyphs('msx', bank)).toBe(false)
    for (let y = 0; y < 8; y++) bank.fontData[128 * 8 + y] = 255 - bank.fontData[y]
    expect(keepsGlyphs('msx', bank)).toBe(true)
  })
})

describe('savesEverything', () => {
  const palette = [{ rgba: 0 }, { rgba: 0xFF0000FF }, { rgba: 0x00FF00FF }]
  it('needs both the color and the glyphs', () => {
    const mono = sampleFont()
    const color = { ...mono, color: { palette, pixels: new Uint8Array(96 * 64) } }
    expect(savesEverything('atari8', mono)).toBe(true)
    expect(savesEverything('atari8', { ...mono, startChar: 100 })).toBe(false)
    expect(savesEverything('atari8', color)).toBe(false)
    expect(savesEverything('ttf', color)).toBe(true)
  })
})
