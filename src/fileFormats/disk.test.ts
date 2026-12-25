import { describe, expect, it } from 'vitest'
import { loadFontFile } from '../fontLoad'
import { saveFontFile } from '../fontSave'
import { describeOpenedFile } from '../openFile'
import { writeBbc } from './bbcWriter'
import { writeCpcBasic } from './cpcBasicWriter'
import { writeDsk, writeMgt, writeSsd } from './diskWriter'

const ascii = new TextEncoder()
const sample = loadFontFile('Pixel Art.ch8', Uint8Array.from({ length: 96 * 8 }, (_, i) => i * 37).buffer)
const full = loadFontFile('Full.ch8', new Uint8Array(2048).fill(255).buffer, { startChar: 0 })

function buffer(bytes: Uint8Array) {
  return bytes.slice().buffer
}

describe('disk image integration', () => {
  it.each([
    ['ssd', 'bbc', 'fonts.SSD', 204800, 'PIXELAR'],
    ['dsk', 'zx', 'fonts.DSK', 194816, 'PIXELART'],
    ['mgt', 'zx', 'fonts.MGT', 819200, 'PIXELART'],
    ['cpcdsk', 'cpc', 'fonts.DSK', 194816, 'PIXELART'],
  ] as const)('round-trips %s through both loaders', (key, charset, fileName, size, name) => {
    const bytes = saveFontFile(key, sample) as Uint8Array
    expect(bytes.length).toBe(size)
    const font = loadFontFile(fileName, buffer(bytes))
    expect(font).toMatchObject({ fontName: name, detectedCharset: charset, glyphWidth: 8, glyphHeight: 8 })
    expect(font.startChar).toBe(charset === 'zx' ? 0 : 32)
    expect(font.fontData.slice((32 - font.startChar) * 8)).toEqual(sample.fontData)
    const result = describeOpenedFile(fileName, buffer(bytes))
    if (result.kind !== 'container') throw new Error('Expected a font container')
    expect(result.descriptor.fonts).toHaveLength(1)
    expect(result.descriptor.fonts[0]).toMatchObject({ label: name, charsetKey: charset })
    expect(result.descriptor.fonts[0].fontData).toEqual(font.fontData)
    expect(describeOpenedFile(fileName, bytes.slice(0, 200).buffer).kind).toBe('error')
  })

  it.each(['ssd', 'dsk', 'mgt', 'cpcdsk', 'bas'])('rejects incompatible dimensions for %s', key => {
    expect(() => saveFontFile(key, { ...sample, glyphWidth: 9 })).toThrow(/8x8/)
  })

  it('writes a DFS catalogue with a VDU 23 stream and follows relocated files', () => {
    const disk = writeSsd(sample)
    expect([...disk.slice(261, 264)]).toEqual([8, 3, 32])
    expect(disk[15]).toBe(36)
    const bytes = writeBbc(sample)
    expect(disk.slice(512, 512 + bytes.length)).toEqual(bytes)
    disk.set(bytes, 600 * 256)
    disk[270] |= 2
    disk[271] = 600 % 256
    disk.fill(0, 512, 512 + bytes.length)
    expect(loadFontFile('test.ssd', buffer(disk)).fontData).toEqual(sample.fontData)
  })

  it('shows all DFS fonts in the UI and selects the largest for conversion', () => {
    const disk = writeSsd({ ...sample, glyphCount: 1 })
    disk[261] = 16
    disk.set(ascii.encode('SECOND $'), 16)
    disk.set([0, 0, 0, 0, 0xc0, 3, 0, 3], 272)
    disk.set(writeBbc(sample), 768)
    const result = describeOpenedFile('two.ssd', buffer(disk))
    if (result.kind !== 'container') throw new Error('Expected a font container')
    expect(result.descriptor.fonts.map(f => f.numChars)).toEqual([1, 96])
    expect(loadFontFile('two.ssd', buffer(disk)).fontName).toBe('SECOND')
    expect(loadFontFile('two.ssd', buffer(disk), { diskFont: 1 }).glyphCount).toBe(1)
    expect(() => loadFontFile('two.ssd', buffer(disk), { diskFont: 3 })).toThrow(/1-2/)
  })

  it('reads extended DSK tracks in sector ID order and checks +3DOS checksums', () => {
    const disk = writeDsk(full, 'plus3')
    disk.set(ascii.encode('EXTENDED CPC DSK File\r\nDisk-Info\r\n'))
    disk.fill(0, 50, 52)
    disk.fill(19, 52, 92)
    for (let t = 0; t < 40; t++) {
      const offset = 256 + t * 4864
      for (let i = 0; i < 9; i++) disk[offset + 31 + i * 8] = 2
    }
    const track = 256 + 4864
    const directory = track + 256
    const file = directory + 2048
    expect(new TextDecoder().decode(disk.slice(file, file + 8))).toBe('PLUS3DOS')
    expect([...disk.slice(directory + 16, directory + 19)]).toEqual([2, 3, 4])
    const first = disk.slice(directory, directory + 512)
    disk.copyWithin(directory, file, file + 512)
    disk.set(first, file)
    disk[track + 26] = 5
    disk[track + 26 + 32] = 1
    expect(loadFontFile('full.dsk', buffer(disk)).fontData).toEqual(full.fontData)
    disk[directory + 127] ^= 1
    expect(() => loadFontFile('bad.dsk', buffer(disk))).toThrow(/No supported fonts/)
  })

  /** An extended image of a CPC disk, listing `extraTracks` more tracks of size zero. */
  function extendedDsk(extraTracks: number) {
    const disk = writeDsk(full, 'cpc')
    disk.set(ascii.encode('EXTENDED CPC DSK File\r\nDisk-Info\r\n'))
    disk[48] = 40 + extraTracks
    disk.fill(0, 50, 52)
    disk.fill(19, 52, 92)
    for (let t = 0; t < 40; t++) {
      for (let i = 0; i < 9; i++) disk[256 + t * 4864 + 31 + i * 8] = 2
    }
    return disk
  }

  it('reads an extended DSK that lists unformatted tracks', () => {
    expect(loadFontFile('full.dsk', buffer(extendedDsk(3))).fontData).toEqual(full.fontData)
  })

  it('does not make up data for a file stored on an unformatted track', () => {
    // The font's blocks run from track 0 into track 1. Drop track 1 and close the gap.
    const disk = extendedDsk(0)
    disk[52 + 1] = 0
    disk.copyWithin(256 + 4864, 256 + 2 * 4864)
    expect(() => loadFontFile('full.dsk', buffer(disk))).toThrow(/No supported fonts/)
    // Track 0 identifies the disk, so it cannot be missing
    const blank = extendedDsk(0)
    blank[52] = 0
    expect(() => loadFontFile('blank.dsk', buffer(blank))).toThrow(/track 0/)
  })

  it('reads a fragmented MGT chain across sides and rejects a loop', () => {
    const disk = writeMgt(full)
    expect([...disk.slice(11, 16)]).toEqual([0, 5, 4, 1, 31])
    const first = 4 * 2 * 10 * 512
    expect(disk.slice(first, first + 9)).toEqual(disk.slice(211, 220))
    const second = 10 * 512
    disk.copyWithin(second, first + 512, first + 1024)
    disk.fill(0, first + 512, first + 1024)
    disk.set([128, 1], first + 510)
    expect(loadFontFile('test.mgt', buffer(disk)).fontData).toEqual(full.fontData)
    disk.set([4, 1], second + 510)
    expect(() => loadFontFile('bad.mgt', buffer(disk))).toThrow(/No supported fonts/)
  })
})

describe('Locomotive BASIC', () => {
  it('saves a full SYMBOL program that crosses multiple CPC disk tracks', () => {
    const source = writeCpcBasic(full)
    expect(source).toMatch(/^10 SYMBOL AFTER 0\r\n20 SYMBOL 0,255,/)
    expect(loadFontFile('full.bas', ascii.encode(source).buffer).fontData).toEqual(full.fontData)
    const disk = writeDsk(full, 'cpc')
    expect(disk[256 + 26]).toBe(0xc1)
    expect(loadFontFile('full.dsk', buffer(disk)).fontData).toEqual(full.fontData)
  })

  it('reads sparse definitions, multiple statements and hex and binary constants', () => {
    const source = "10 REM SYMBOL 4,1:SYMBOL 5,2\r\n20 SYMBOL AFTER 32:SYMBOL 65,&FF,&X1:SYMBOL 67,3 ' comment"
    const font = loadFontFile('example.BAS', ascii.encode(source).buffer)
    expect(font).toMatchObject({ startChar: 65, glyphCount: 3, detectedCharset: 'cpc' })
    expect(font.populated).toEqual(new Set([0, 2]))
    expect([...font.fontData.slice(0, 3)]).toEqual([255, 1, 0])
    expect(font.fontData[16]).toBe(3)
    expect(() => loadFontFile('other.bas', ascii.encode('10 PRINT "SYMBOL 65,1"').buffer)).toThrow(/SYMBOL/)
  })

  it('reads a tokenized SYMBOL statement behind an AMSDOS header', () => {
    const bytes = new Uint8Array(128 + 14)
    bytes[64] = 14
    bytes[67] = 14
    bytes.set([12, 0, 10, 0, 0xcf, 32, 25, 65, 44, 25, 128, 0, 0, 0], 128)
    const font = loadFontFile('token.bas', bytes.buffer)
    expect(font.startChar).toBe(65)
    expect(font.fontData[0]).toBe(128)
  })
})
