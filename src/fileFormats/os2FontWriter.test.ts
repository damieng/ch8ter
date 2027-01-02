import { describe, it, expect } from 'vitest'
import { containerFormats, saveContainerFile } from '../containerSave'
import { currentSaveFormat } from '../components/SaveMenu'
import { saveFontFile, type FontWriteData } from '../fontSave'
import { describeOpenedFile } from '../openFile'
import { setBit } from '../bitUtils'
import { parseFon } from './fonParser'
import { FONT, FONT_DIRECTORY, readNeResources } from './os2Library'
import { writeOs2Library } from './os2FontWriter'

/** Every glyph has its number in its top row, and ink in its last column. */
function font(changes: Partial<FontWriteData> = {}): FontWriteData {
  const { glyphWidth = 10, glyphHeight = 13, glyphCount = 96 } = changes
  const row = Math.ceil(glyphWidth / 8)
  const fontData = new Uint8Array(row * glyphHeight * glyphCount)
  for (let i = 0; i < glyphCount; i++) {
    fontData[i * row * glyphHeight] = i
    setBit(fontData, (i * glyphHeight + glyphHeight - 1) * row, glyphWidth - 1)
  }
  return {
    fontData, glyphWidth, glyphHeight, glyphCount, startChar: 32, baseline: 10, meta: null, glyphMeta: null,
    fontName: 'Test Font', detectedCharset: 'cp850', ...changes,
  }
}

const reopen = (file: Uint8Array) => parseFon(file.slice().buffer).fonts.map(f => f.fnt)
const metric = (file: Uint8Array, offset: number) => {
  const { data } = readNeResources(file, 0x40).find(r => r.type === FONT)!
  return new DataView(data.buffer, data.byteOffset).getInt16(20 + offset, true)
}

describe('writeOs2Library', () => {
  it('keeps the glyphs and details of a fixed font', () => {
    const source = font({ meta: { family: 'Family', pointSize: 9, xDpi: 120, yDpi: 96, weight: 'Bold', properties: {} } })
    const [fnt] = reopen(writeOs2Library([source]))
    expect(fnt.fontData).toEqual(source.fontData)
    expect(fnt).toMatchObject({ startChar: 32, glyphWidth: 10, glyphHeight: 13, baseline: 10 })
    expect(fnt.glyphMeta.every(g => g === null)).toBe(true)
    expect(fnt.meta).toMatchObject({
      family: 'Family', fontName: 'Test Font', pointSize: 9, xDpi: 120, yDpi: 96, weight: 'Bold', properties: { CODEPAGE: '850' },
    })
  })

  it('keeps widths, and glyphs that reach past theirs', () => {
    for (const reach of [0, 3]) {
      const source = font({ glyphCount: 2, glyphWidth: 12 })
      source.glyphMeta = [{ dwidth: [12, 0] }, { dwidth: [12 - reach, 0] }]
      const [fnt] = reopen(writeOs2Library([source]))
      expect(fnt.fontData).toEqual(source.fontData)
      expect(fnt.glyphMeta.map(g => g?.dwidth?.[0] ?? fnt.glyphWidth)).toEqual([12, 12 - reach])
    }
  })

  it('weighs the average width by how often letters are used', () => {
    const glyphMeta = Array.from({ length: 96 }, (_, i) => ({ dwidth: [i === 0 ? 20 : 10, 0] as [number, number] }))
    // The space is 166 in 1,000
    expect(metric(writeOs2Library([font({ glyphMeta })]), 92)).toBe(12)
  })

  it('lists every font in the directory, by the metrics it has itself', () => {
    const file = writeOs2Library([font(), font({ glyphHeight: 20, baseline: 16 })])
    const [directory, ...fonts] = readNeResources(file, 0x40)
    expect(directory.type).toBe(FONT_DIRECTORY)
    expect(Array.from(directory.data.subarray(0, 6))).toEqual([6, 0, 2, 0, 182, 0])
    fonts.forEach(({ id, data }, i) => {
      expect(directory.data[6 + i * 182]).toBe(id)
      expect(directory.data.subarray(8 + i * 182, 176 + i * 182)).toEqual(data.subarray(20, 188))
    })
  })

  it('splits a font over 64K, and holds more than 256 characters', () => {
    const source = font({ glyphCount: 700, glyphWidth: 40, glyphHeight: 40, startChar: 1, baseline: 32 })
    const file = writeOs2Library([source, font()])
    const [fnt, second] = reopen(file)
    expect(file.length).toBeGreaterThan(0x20000)
    expect(fnt.fontData).toEqual(source.fontData)
    expect(second.fontData).toEqual(font().fontData)
  })

  it('saves a charset that OS/2 lacks as symbols, and keeps the codepage a font had', () => {
    const page = (changes: Partial<FontWriteData>) => metric(writeOs2Library([font(changes)]), 74) & 0xffff
    const meta = { format: 'OS/2', properties: { CODEPAGE: '862' } }
    expect(page({ detectedCharset: 'cp437' })).toBe(437)
    expect(page({ detectedCharset: 'zx' })).toBe(65400)
    expect(page({ detectedCharset: 'zx', meta })).toBe(862)
    expect(page({ detectedCharset: 'cp852', meta })).toBe(852)
    expect(page({ detectedCharset: undefined })).toBe(850)
  })

  it('rejects what OS/2 has no room for', () => {
    expect(() => writeOs2Library([])).toThrow(/needs 1/)
    expect(() => writeOs2Library([font({ startChar: 0xfff0 })])).toThrow(/65535/)
  })
})

describe('saving as OS/2', () => {
  it('opens again through the usual route', () => {
    const file = saveFontFile('os2', { ...font(), populated: null } as unknown as Parameters<typeof saveFontFile>[1]) as Uint8Array
    const out = describeOpenedFile('test.fon', file.slice().buffer)
    expect(out).toMatchObject({ kind: 'container', descriptor: { format: 'OS/2 FON', fonts: [{ charsetKey: 'cp850', label: '10x13' }] } })
  })

  it('saves a whole collection in the format it came in', () => {
    const buffer = writeOs2Library([font({ startChar: 1, glyphCount: 383 }), font({ startChar: 1, glyphCount: 383, glyphHeight: 16 })]).slice().buffer
    const out = describeOpenedFile('sys.fon', buffer)
    if (out.kind !== 'container') throw new Error(out.kind)
    const container = { ...out.descriptor, id: 'c' }
    // Windows fonts stop at 256 characters
    expect(containerFormats(container)).toEqual(['os2'])
    expect(currentSaveFormat('sys.fon', 'cp850', container.format)).toBe('os2')
    expect(currentSaveFormat('sys.fon', 'win1252', 'Windows FON (NE)')).toBe('fon')
    expect(reopen(saveContainerFile('os2', container)).map(f => f.fontData)).toEqual(container.fonts.map(f => f.fontData))
  })
})
