import { describe, it, expect } from 'vitest'
import { loadFontFile } from '../fontLoad'
import { saveFontFile, type FontWriteData } from '../fontSave'
import { writeWindowsFnt } from './windowsFntWriter'
import { decodeName, encodeName, renameMeta } from './fontNames'
import { parseFon } from './fonParser'

const XLFD = '-misc-fixed-medium-r-normal--13-120-75-75-c-80-iso8859-1'

function font(overrides: Partial<FontWriteData> = {}): FontWriteData {
  return {
    fontData: new Uint8Array(3 * 8).fill(0x80), glyphWidth: 8, glyphHeight: 8, startChar: 65, glyphCount: 3,
    baseline: 7, meta: null, glyphMeta: null, fontName: 'Test', ...overrides,
  }
}

function save(ext: string, data: FontWriteData): ArrayBuffer {
  const saved = ext === '.fnt' ? writeWindowsFnt(data)
    : saveFontFile(ext, { ...data, encodings: null, detectedCharset: '', populated: null, spacingMode: 'monospace', useCalcMissing: false })
  const bytes = typeof saved === 'string' ? new TextEncoder().encode(saved) : saved
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

describe('a new name', () => {
  const meta = { fontName: XLFD, family: 'Fixed', properties: { FAMILY_NAME: 'Fixed' } }

  it.each(['.bdf', '.pcf'])('replaces the one a %s file had', ext => {
    const opened = loadFontFile('a' + ext, save(ext, font({ meta, fontName: 'Renamed' })))
    expect(opened.fontName).toBe('Renamed')
    expect(opened.meta?.properties.FAMILY_NAME).toBe('Renamed')
  })

  it('goes into the X11 name too', () => {
    expect(renameMeta(meta, 'My-Font')).toEqual({
      fontName: '-misc-My Font-medium-r-normal--13-120-75-75-c-80-iso8859-1',
      family: 'My-Font', properties: { FAMILY_NAME: 'My-Font' },
    })
  })

  it('leaves a FONT line that is not the family, and adds no property', () => {
    expect(renameMeta({ fontName: 'fixed13', family: 'Fixed', properties: {} }, 'New'))
      .toEqual({ fontName: 'fixed13', family: 'New', properties: {} })
    expect(renameMeta({ fontName: 'Fixed', family: 'Fixed', properties: { FONT: 'Fixed' } }, 'New'))
      .toEqual({ fontName: 'New', family: 'New', properties: { FONT: 'New' } })
  })
})

describe('names with accents', () => {
  const name = 'Café “Ÿ” €'

  it('survive the byte encoding of Windows and Palm OS', () => {
    expect([...encodeName('é€\u0301')]).toEqual([0xE9, 0x80, 0x3F])
    expect([...encodeName('e\u0301')]).toEqual([0xE9])
    expect(decodeName(Uint8Array.of(0xE9, 0x80, 0, 65))).toBe('é€')
  })

  it.each(['.fnt', '.pdb'])('come back from a %s file', ext => {
    expect(loadFontFile('a' + ext, save(ext, font({ fontName: name }))).fontName).toBe(name)
  })

  it('come back from a .fon library', () => {
    const buf = save('.fon', font({ fontName: name, meta: { properties: {}, copyright: '© Zoë' } }))
    expect(parseFon(buf).fonts[0].fnt.meta).toMatchObject({ family: name, copyright: '© Zoë' })
  })
})
