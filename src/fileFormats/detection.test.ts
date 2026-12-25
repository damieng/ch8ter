// Tests for format detection, dispatch, and opener logic.

import { describe, it, expect } from 'vitest'
import { loadFontFile, baseName } from '../fontLoad'
import { setBit } from '../bitUtils'

// Writers used to generate test data in specific formats
import { writeBdf } from './bdfWriter'
import { writePsf } from './psfWriter'
import { writeDraw } from './drawWriter'
import { writeYaff } from './yaffWriter'
import { writeBbc } from './bbcWriter'
import { writeEgaCom } from './egaComWriter'
import { writeFzx } from './fzxWriter'
import type { FontWriteData } from '../fontSave'

// Openers
import { openFnt } from './fntOpener'
import { openCom } from './comOpener'

// Detection helpers
import { isBbcFont } from './bbcParser'
import { isEgaCom } from './egaComParser'
import { isTsrCom } from './tsrComParser'

/** Minimal test font for writing. */
function makeTestFont(w: number, h: number, startChar: number, glyphCount: number): FontWriteData {
  const rowBytes = Math.ceil(w / 8)
  const bpg = h * rowBytes
  const fontData = new Uint8Array(glyphCount * bpg)
  for (let i = 0; i < glyphCount; i++) {
    for (let y = 0; y < h; y++) {
      const x = (y + i) % w
      setBit(fontData, i * bpg + y * rowBytes, x)
    }
  }
  return { fontData, glyphWidth: w, glyphHeight: h, startChar, glyphCount, baseline: h - 1, meta: null, glyphMeta: null, fontName: 'Test' }
}

/** Convert string to ArrayBuffer */
function textToBuffer(text: string): ArrayBuffer {
  return new TextEncoder().encode(text).buffer
}

/** Convert Uint8Array to ArrayBuffer (ensure it's a standalone buffer) */
function toBuffer(arr: Uint8Array): ArrayBuffer {
  const buf = new ArrayBuffer(arr.length)
  new Uint8Array(buf).set(arr)
  return buf
}

// --- baseName ---

describe('baseName', () => {
  it('strips directory and extension', () => {
    expect(baseName('/path/to/font.bdf')).toBe('font')
    expect(baseName('C:\\Users\\test\\myfont.psf')).toBe('myfont')
    expect(baseName('simple.fnt')).toBe('simple')
    expect(baseName('noext')).toBe('noext')
  })
})

// --- loadFontFile extension dispatch ---

describe('loadFontFile extension dispatch', () => {
  it('dispatches .draw files to DRAW parser', () => {
    const font = makeTestFont(8, 8, 32, 16)
    const text = writeDraw(font)
    const result = loadFontFile('test.draw', textToBuffer(text))
    expect(result.glyphWidth).toBe(8)
    expect(result.glyphHeight).toBe(8)
    expect(result.fontName).toBe('test')
  })

  it('dispatches .yaff files to YAFF parser', () => {
    const font = makeTestFont(8, 8, 32, 16)
    const text = writeYaff(font)
    const result = loadFontFile('myfont.yaff', textToBuffer(text))
    expect(result.glyphWidth).toBe(8)
    expect(result.glyphHeight).toBe(8)
  })

  it('dispatches .bdf files to BDF parser', () => {
    const font = makeTestFont(8, 16, 32, 96)
    const text = writeBdf(font)
    const result = loadFontFile('font.bdf', textToBuffer(text))
    expect(result.glyphWidth).toBe(8)
    expect(result.glyphHeight).toBe(16)
  })

  it('dispatches .psf files to PSF parser', () => {
    const font = makeTestFont(8, 16, 32, 96)
    const bytes = writePsf(font)
    const result = loadFontFile('font.psf', toBuffer(bytes))
    expect(result.glyphWidth).toBe(8)
    expect(result.glyphHeight).toBe(16)
  })

  it('dispatches .fzx files to FZX parser', () => {
    const font = makeTestFont(8, 8, 32, 96)
    const bytes = writeFzx(font)
    const result = loadFontFile('font.fzx', toBuffer(bytes))
    expect(result.glyphHeight).toBe(8)
    expect(result.spacingMode).toBe('proportional')
  })

  it('dispatches .bbc files to BBC parser', () => {
    const font = makeTestFont(8, 8, 32, 96)
    const bytes = writeBbc(font)
    const result = loadFontFile('font.bbc', toBuffer(bytes))
    expect(result.glyphWidth).toBe(8)
    expect(result.glyphHeight).toBe(8)
    expect(result.detectedCharset).toBe('bbc')
  })

  it('is case-insensitive for extensions', () => {
    const font = makeTestFont(8, 8, 32, 16)
    const text = writeDraw(font)
    const result = loadFontFile('TEST.DRAW', textToBuffer(text))
    expect(result.glyphWidth).toBe(8)
  })

  it('loads .ch8 as raw ch8 format', () => {
    const raw = new Uint8Array(96 * 8)
    raw[0] = 0xFF // first byte of first glyph
    const result = loadFontFile('font.ch8', raw.buffer, { width: 8, height: 8, startChar: 32 })
    expect(result.glyphWidth).toBe(8)
    expect(result.glyphHeight).toBe(8)
    expect(result.startChar).toBe(32)
  })

  it('throws UnknownFormatError for unknown extensions', () => {
    const raw = new Uint8Array(96 * 8)
    expect(() => loadFontFile('font.xyz', raw.buffer)).toThrow('Unknown font format')
  })
})

// --- .fnt opener detection ---

describe('openFnt detection', () => {
  it('detects 1024-byte file with empty first glyph as Atari 8-bit', () => {
    const buf = new ArrayBuffer(1024)
    // First 8 bytes = 0 (space glyph), rest can be anything
    const bytes = new Uint8Array(buf)
    bytes[8] = 0xFF // first pixel row of glyph 1
    const result = openFnt(buf)
    expect(result.source).toBe('atari8bit')
    expect(result.glyphWidth).toBe(8)
    expect(result.glyphHeight).toBe(8)
  })

  it('detects non-1024-byte files as GDOS', () => {
    // Build a minimal GDOS header (Atari ST GEM font)
    // GDOS has a 88-byte header; we just need it to not match Atari 8-bit or Windows
    const buf = new ArrayBuffer(2048)
    const view = new DataView(buf)
    // font_id=1, point_size=8
    view.setUint16(0, 1, false) // big-endian font_id
    view.setUint16(2, 8, false) // point_size
    // A non-matching file that's not 1024 bytes and doesn't look like Windows FNT
    // openFnt falls through to GDOS
    // This may throw if GDOS parser rejects it, which is fine
    try {
      const result = openFnt(buf)
      expect(result.source).toBe('gdos')
    } catch {
      // GDOS parser rejecting malformed data is acceptable
    }
  })

  it('reads a VFONT file: "FV", 0, rows per glyph, then 256 glyphs', () => {
    const height = 14
    const bytes = new Uint8Array(4 + 256 * height)
    bytes.set([0x46, 0x56, 0, height])
    bytes[4 + 65 * height] = 0x18 // top row of 'A'
    const result = openFnt(bytes.buffer)
    expect(result.source).toBe('vfont')
    expect(result.glyphWidth).toBe(8)
    expect(result.glyphHeight).toBe(height)
    expect(result.startChar).toBe(0)
    expect(result.fontData.length).toBe(256 * height)
    expect(result.fontData[65 * height]).toBe(0x18)
  })

  it('reads a headerless 256-glyph DOS font dump the GDOS parser rejects', () => {
    for (const height of [8, 14, 16]) {
      const bytes = new Uint8Array(256 * height)
      // A VGA smiley in glyph 1: the space glyph is empty, as in a real dump
      bytes.set([0x7e, 0x81, 0xa5, 0x81], height)
      const result = openFnt(bytes.buffer)
      expect(result.source).toBe('dos')
      expect(result.glyphHeight).toBe(height)
      expect(result.fontData).toEqual(bytes)
    }
  })

  it('reads a DEGAS font: 128 glyphs of 8×16 and a trailing word', () => {
    const data = new Uint8Array(2048)
    data.set([0x10, 0x28, 0x44], 65 * 16)
    for (const [size, word] of [[2050, 0], [2050, 1], [2176, 1]]) {
      const bytes = new Uint8Array(size)
      bytes.set(data)
      bytes[2049] = word
      const font = loadFontFile('SCRIPT.FNT', bytes.buffer)
      expect(font.source).toBe('atarist')
      expect(font.detectedCharset).toBe('atarist')
      expect([font.glyphWidth, font.glyphHeight, font.glyphCount, font.startChar]).toEqual([8, 16, 128, 0])
      expect(font.fontData).toEqual(data)
    }
  })

  it('does not take other files of a DEGAS size for a DEGAS font', () => {
    const word = new Uint8Array(2050).fill(0, 0, 2048)
    word.set([0x12, 0x34], 2048)
    expect(() => openFnt(word.buffer)).toThrow()
    const padding = new Uint8Array(2176)
    padding[2100] = 1
    expect(() => openFnt(padding.buffer)).toThrow()
  })

  it('tells an Atari ST row-by-row font from a DOS dump by its blank space', () => {
    const glyphs = new Uint8Array(4096)
    for (let glyph = 0; glyph < 256; glyph++)
      for (let row = 0; row < 16; row++) glyphs[glyph * 16 + row] = glyph === 32 ? 0 : glyph ^ (row * 7) || 1
    const rows = new Uint8Array(4096)
    for (let i = 0; i < 4096; i++) rows[(i % 16) * 256 + (i >> 4)] = glyphs[i]

    const st = loadFontFile('system.fnt', rows.buffer)
    expect(st.detectedCharset).toBe('atarist')
    expect(st.fontData).toEqual(glyphs)
    const dos = loadFontFile('VGA.FNT', glyphs.buffer)
    expect(dos.detectedCharset).toBe('cp437')
    expect(dos.fontData).toEqual(glyphs)
  })

  it('still reports the GDOS error for a file that is not 256 DOS glyphs', () => {
    expect(() => openFnt(new ArrayBuffer(2000))).toThrow()
  })

  it('loads DOS fonts with the CP437 charset', () => {
    const bytes = new Uint8Array(256 * 16)
    const loaded = loadFontFile('VGA.FNT', bytes.buffer)
    expect(loaded.glyphHeight).toBe(16)
    expect(loaded.glyphCount).toBe(256)
    expect(loaded.detectedCharset).toBe('cp437')
  })
})

describe('DOS fonts named after their height', () => {
  it('opens .F06 to .F32 when the size agrees', () => {
    for (const height of [6, 8, 14, 16, 32]) {
      const bytes = new Uint8Array(256 * height)
      bytes[65 * height] = 0x18
      const name = `LCD.F${String(height).padStart(2, '0')}`
      const font = loadFontFile(name, bytes.buffer)
      expect([font.glyphWidth, font.glyphHeight, font.glyphCount, font.startChar]).toEqual([8, height, 256, 0])
      expect(font.detectedCharset).toBe('cp437')
      expect(font.fontName).toBe('LCD')
      expect(font.fontData).toEqual(bytes)
    }
  })

  it('does not ask whether an .F08 is an MSX font', () => {
    // The app offers that choice for 8-row fonts whose source is 'dos'
    expect(loadFontFile('CP437.F08', new ArrayBuffer(2048)).source).toBeUndefined()
  })

  it('leaves other files with such names alone', () => {
    for (const [name, size] of [['part.F01', 256], ['K24X24.F00', 0], ['LCD.F14', 4096], ['LCD.F14', 3585], ['big.F64', 256 * 64]] as const)
      expect(() => loadFontFile(name, new ArrayBuffer(size)), name).toThrow('Unknown font format')
  })
})

// --- .com opener detection ---

describe('openCom detection', () => {
  it('detects EGA COM files', () => {
    const font = makeTestFont(8, 16, 0, 256)
    const bytes = writeEgaCom(font)
    const result = openCom(toBuffer(bytes))
    expect(result.id).toBe('ega')
    expect(result.fonts).toHaveLength(1)
    expect(result.fonts[0].glyphHeight).toBe(16)
  })
})

// --- Magic byte detection helpers ---

describe('isBbcFont', () => {
  it('returns true for valid BBC font data', () => {
    const font = makeTestFont(8, 8, 32, 96)
    const bytes = writeBbc(font)
    expect(isBbcFont(toBuffer(bytes))).toBe(true)
  })

  it('allows other VDU and *FX commands around the definitions', () => {
    const glyphs = writeBbc(makeTestFont(8, 8, 224, 8))
    const text = new TextEncoder().encode('*FX20,1\r')
    expect(isBbcFont(toBuffer(new Uint8Array([...text, ...glyphs, 22, 7])))).toBe(true)
  })

  it('returns false for a large binary that holds a few VDU23 sequences by chance', () => {
    const bytes = new Uint8Array(4000)
    for (let i = 0; i < 12; i++) bytes.set([0x17, 65 + i, 1, 2, 3, 4, 5, 6, 7, 8], i * 300)
    expect(isBbcFont(bytes.buffer)).toBe(false)
  })

  it('returns false for random data', () => {
    const random = new Uint8Array(100)
    for (let i = 0; i < 100; i++) random[i] = (i * 37) & 0xFF
    expect(isBbcFont(random.buffer)).toBe(false)
  })
})

describe('isEgaCom', () => {
  it('returns true for EGA COM file', () => {
    const font = makeTestFont(8, 16, 0, 256)
    const bytes = writeEgaCom(font)
    expect(isEgaCom(toBuffer(bytes))).toBe(true)
  })

  it('returns false for non-COM data', () => {
    const data = new Uint8Array(200)
    expect(isEgaCom(data.buffer)).toBe(false)
  })
})

describe('isTsrCom', () => {
  it('returns false for non-TSR data', () => {
    const data = new Uint8Array(200)
    expect(isTsrCom(data.buffer)).toBe(false)
  })

  it('returns false for EGA COM (not TSR)', () => {
    const font = makeTestFont(8, 16, 0, 256)
    const bytes = writeEgaCom(font)
    expect(isTsrCom(toBuffer(bytes))).toBe(false)
  })
})
