import { describe, expect, it } from 'vitest'
import { charCodeFromKey, charLabel, cpToUnicode, glyphCodeForChar, type Charset } from '../charsets'
import { currentSaveFormat } from '../components/SaveMenu'
import { saveContainerFile } from '../containerSave'
import { loadFontFile, type FontConversionData } from '../fontLoad'
import { saveFontFile } from '../fontSave'
import { describeOpenedFile } from '../openFile'
import { createFont, fontToConversionData } from '../store'
import { MSX_BSAVE, screenOutputBase } from './screenFontParser'

function sample() {
  const bytes = new Uint8Array(96 * 8)
  for (let i = 0; i < 96; i++) bytes[i * 8] = i + 32
  return loadFontFile('sample.ch8', bytes.buffer)
}

function write(format: string, font: FontConversionData) {
  return Uint8Array.from(saveFontFile(format, font) as Uint8Array)
}

describe('C64 screen codes', () => {
  it('distinguishes both banks in labels, keyboard navigation and preview', () => {
    expect(cpToUnicode(1, 'c64')).toBe('a')
    expect(cpToUnicode(65, 'c64')).toBe('A')
    expect(cpToUnicode(1, 'c64upper')).toBe('A')
    expect(cpToUnicode(65, 'c64upper')).toBe('♠')
    expect(charCodeFromKey('a', 'c64upper')).toBe(1)
    expect(glyphCodeForChar('z', 'c64upper')).toBe(26)
    expect(charCodeFromKey('£', 'c64upper')).toBe(28)
    expect(glyphCodeForChar('↑', 'c64')).toBe(30)
  })

  it('maps a Spectrum font into both banks without templates', () => {
    const bytes = write('c64rom', sample())
    expect(bytes.length).toBe(4096)
    expect(bytes[0]).toBe(64)
    expect(bytes[8]).toBe(65)
    expect(bytes[28 * 8]).toBe(96)
    expect(bytes[30 * 8]).toBe(94)
    expect(bytes[65 * 8]).toBe(0)
    expect(bytes[2048 + 8]).toBe(97)
    expect(bytes[2048 + 65 * 8]).toBe(65)
    for (const base of [0, 2048]) {
      const normal = bytes.slice(base, base + 1024)
      expect(bytes.slice(base + 1024, base + 2048)).toEqual(normal.map(b => 255 - b))
    }
  })

  it.each([false, true])('opens and saves both banks in their original order (mixed first %s)', mixedFirst => {
    const bytes = write('c64rom', sample())
    if (mixedFirst) {
      const first = bytes.slice(0, 2048)
      bytes.copyWithin(0, 2048)
      bytes.set(first, 2048)
    }
    const result = describeOpenedFile('untitled.bin', bytes.buffer)
    if (result.kind !== 'container') throw new Error(result.kind)
    const keys = result.descriptor.fonts.map(f => f.charsetKey)
    expect(keys).toEqual(mixedFirst ? ['c64', 'c64upper'] : ['c64upper', 'c64'])
    const container = { ...result.descriptor, id: 'rom' }
    expect(saveContainerFile('c64rom', container)).toEqual(bytes)
    expect(loadFontFile('untitled.bin', bytes.buffer).detectedCharset).toBe('c64upper')

    const offset = mixedFirst ? 0 : 2048
    const upperBank = loadFontFile('untitled.bin', bytes.buffer)
    const mixedBank = loadFontFile('untitled.bin', bytes.buffer, { c64Bank: 'mixed' })
    upperBank.fontData[8] = 95
    mixedBank.fontData[8] = 96
    const edited = saveContainerFile('c64rom', container, [upperBank, mixedBank])
    expect(edited[2048 - offset + 8]).toBe(95)
    expect(edited[offset + 8]).toBe(96)
    expect(saveContainerFile('c64rom', container)).toEqual(bytes)

    bytes[offset + 1024] = 11 // hand-edited reverse character
    const mixed = loadFontFile('untitled.bin', bytes.buffer, { c64Bank: 'mixed' })
    expect(mixed.detectedCharset).toBe('c64')
    expect(write('c64rom', mixed)).toEqual(bytes)
    mixed.fontData[0] = 87
    mixed.fontData[8] = 93
    const expected = bytes.slice()
    expected[offset] = 87
    expected[offset + 8] = 93
    expected[offset + 1032] = 255 - 93
    expect(write('c64rom', mixed)).toEqual(expected)
  })

  it.each(['c64mixed', 'c64upper'])('round-trips %s with a load address and custom reverse glyphs', key => {
    const file = screenOutputBase('example', key) + '.64c'
    const bytes = write(key, sample())
    expect(bytes.length).toBe(2050)
    bytes[1] = 0x38
    bytes[1030] = 123
    const font = loadFontFile(file, bytes.buffer)
    expect(font.detectedCharset).toBe(key === 'c64mixed' ? 'c64' : 'c64upper')
    expect(write('64c', font)).toEqual(bytes)
  })

  it('opens a 4 KB .64c as a character ROM', () => {
    const rom = write('c64rom', sample())
    const result = describeOpenedFile('CORRECT.64C', rom.buffer as ArrayBuffer)
    if (result.kind !== 'container') throw new Error(result.kind)
    expect(result.descriptor.fonts.map(f => f.charsetKey)).toEqual(['c64upper', 'c64'])
    expect(saveContainerFile('c64rom', { ...result.descriptor, id: 'x' })).toEqual(rom)
    expect(loadFontFile('CORRECT.64C', rom.buffer as ArrayBuffer, { c64Bank: 'mixed' }).detectedCharset).toBe('c64')
  })

  it('leaves unrelated raw bitmaps alone and supports explicit ROMs without inverses', () => {
    const buf = new ArrayBuffer(4096)
    expect(describeOpenedFile('dump.bin', buf).kind).toBe('raw')
    expect(describeOpenedFile('dump-c64.bin', buf).kind).toBe('container')
    expect(describeOpenedFile('dump.rom', buf).kind).toBe('container')
    expect(loadFontFile('dump.bin', buf, { inputFormat: 'c64rom' }).glyphCount).toBe(256)
    expect(loadFontFile('dump-c64.bin', buf, { inputFormat: 'bin' }).glyphCount).toBe(512)
  })
})

describe('MSX International', () => {
  it('uses complete Unicode characters for graphics in both directions', () => {
    expect(cpToUnicode(0x11, 'msx')).toBe('┴')
    expect(cpToUnicode(0x7f, 'msx')).toBe('▵')
    expect(charLabel(0xc3, 'msx')).toBe('🮂')
    expect(charCodeFromKey('🮂', 'msx')).toBe(0xc3)
    expect(glyphCodeForChar('ω', 'msx')).toBe(0xda)
    expect(glyphCodeForChar('£', 'msx')).toBe(0x9c)
  })

  it('remaps Spectrum symbols and leaves missing slots empty', () => {
    const bytes = write('msx', sample())
    expect(bytes.length).toBe(2048)
    expect(bytes[65 * 8]).toBe(65)
    expect(bytes[96 * 8]).toBe(0)
    expect(bytes[0x9c * 8]).toBe(96)
    expect(bytes[0xc3 * 8]).toBe(0)
  })

  it('preserves every MSX slot including duplicate graphics while keeping the DOS fallback', () => {
    const bytes = new Uint8Array(2048)
    for (let i = 0; i < 256; i++) bytes[8 * i + 3] = i
    for (const file of ['example.msx', screenOutputBase('example', 'msx') + '.fnt', 'MSX.BIN']) {
      const result = describeOpenedFile(file, bytes.buffer)
      if (result.kind !== 'font') throw new Error(result.kind)
      expect(result.descriptor.result.detectedCharset).toBe('msx')
      expect(write('msx', result.descriptor.result)).toEqual(bytes)
    }
    expect(loadFontFile('example.fnt', bytes.buffer).source).toBe('dos')
    expect(loadFontFile('example.fnt', bytes.buffer, { inputFormat: 'msx' }).detectedCharset).toBe('msx')
  })
})

describe('MSX fonts saved with BSAVE', () => {
  const font = new Uint8Array(2048).map((_, i) => (i * 7) & 0xFF)
  // Start $9200, end $99FF, run $9200, then the font and the rest of the sector
  const bsave = (end = 0x99FF, size = 2176) => {
    const file = new Uint8Array(size).fill(0xE5)
    file.set([0xFE, 0x00, 0x92, end & 0xFF, end >> 8, 0x00, 0x92])
    file.set(font.subarray(0, size - 7), 7)
    return file.buffer
  }

  it('drops the header and whatever follows the font', () => {
    for (const [name, buf] of [['BERET.ALF', bsave()], ['beret.alf', bsave(0x99FF, 2055)], ['beret.msx', bsave()]] as const) {
      const result = loadFontFile(name, buf)
      expect(result.detectedCharset).toBe('msx')
      expect(result.glyphCount).toBe(256)
      expect(result.fontData).toEqual(font)
    }
  })

  it('still reads a font without a header, even one that starts with FE', () => {
    const plain = font.slice()
    plain[0] = 0xFE
    expect(loadFontFile('plain.alf', plain.buffer).fontData).toEqual(plain)
  })

  it('saves the header back with the addresses it had', () => {
    const file = new Uint8Array(bsave(0x99FF, 2055))
    file.set([0x34, 0x12], 5) // run address
    const loaded = loadFontFile('beret.alf', file.buffer)
    expect(loaded.meta).toEqual({ format: MSX_BSAVE, properties: { BSAVE_START: '37376', BSAVE_RUN: '4660' } })
    expect(write('msxbsave', loaded)).toEqual(file)
    expect(write('msx', loaded)).toEqual(font)
  })

  it('keeps the header through the editor, and drops only the sector padding', () => {
    const opened = describeOpenedFile('beret.alf', bsave())
    if (opened.kind !== 'font') throw new Error(opened.kind)
    const { fontData, startChar, glyphWidth, glyphHeight, meta, detectedCharset } = opened.descriptor.result
    const inEditor = createFont(fontData, 'beret.alf', startChar, glyphWidth, glyphHeight, { meta: meta ?? undefined, charset: detectedCharset as Charset })
    expect(currentSaveFormat('beret.alf', 'msx', inEditor.meta.value?.format)).toBe('msxbsave')
    expect(write('msxbsave', fontToConversionData(inEditor))).toEqual(new Uint8Array(bsave()).slice(0, 2055))
  })

  it('adds the Graphos III addresses to a font that had no header', () => {
    const saved = write('msxbsave', loadFontFile('plain.msx', font.slice().buffer))
    expect([...saved.subarray(0, 7)]).toEqual([0xFE, 0x00, 0x92, 0xFF, 0x99, 0x00, 0x92])
    expect(saved.subarray(7)).toEqual(font)
    expect(loadFontFile('plain.alf', saved.buffer).fontData).toEqual(font)
  })

  it('reports edited addresses that do not fit', () => {
    const save = (properties: Record<string, string>) => () =>
      write('msxbsave', { ...loadFontFile('x.alf', bsave()), meta: { properties } })
    expect(save({ BSAVE_START: '63488' })()).toHaveLength(2055)
    expect(save({ BSAVE_START: '63489' })).toThrow('BSAVE_START must be an address from 0 to 63488')
    expect(save({ BSAVE_START: 'abc' })).toThrow('BSAVE_START')
    expect(save({ BSAVE_RUN: '65536' })).toThrow('BSAVE_RUN')
  })

  it('rejects headers for another size and truncated files', () => {
    expect(() => loadFontFile('x.alf', bsave(0x95FF))).toThrow('2048 bytes')
    expect(() => loadFontFile('x.alf', bsave(0x99FF, 2054))).toThrow('2048 bytes')
    expect(() => loadFontFile('x.alf', new ArrayBuffer(3))).toThrow('2048 bytes')
  })
})

it('rejects incorrect sizes for platform files and exports', () => {
  for (const name of ['bad.msx', 'bad.64c', 'bad.rom'])
    expect(describeOpenedFile(name, new ArrayBuffer(13)).kind).toBe('error')
  for (const format of ['c64rom', 'c64upper', 'c64mixed', 'msx', 'msxbsave'])
    expect(() => write(format, { ...sample(), glyphHeight: 16 })).toThrow('8x8')
})
