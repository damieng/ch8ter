import { describe, it, expect } from 'vitest'
import { isFontManiaCom, parseFontManiaCom } from './fontManiaComParser'
import { matchCom } from './comOpener'
import { describeOpenedFile } from '../openFile'
import { loadFontFile } from '../fontLoad'

function loader(height: number, offset = 0x102) {
  const file = new Uint8Array(offset + 256 * height)
  file.set([0xEB, 0x4D, (offset - 1) & 0xFF, (offset - 1) >> 8, 0x11, height, 0, 0x20])
  file.set(new TextEncoder().encode('FONT MANIA, VERSION 1.1'), 8)
  const font = file.subarray(offset)
  for (let i = 0; i < font.length; i++) font[i] = (i * 7) & 0xFF
  return { buf: file.buffer, font }
}

describe('Font Mania .com loaders', () => {
  it.each([8, 14, 16])('reads the %i-row font its header points at', height => {
    const { buf, font } = loader(height, 0x5A3)
    expect(isFontManiaCom(buf)).toBe(true)
    expect(parseFontManiaCom(buf)).toEqual({ fontData: font.slice(), startChar: 0, glyphWidth: 8, glyphHeight: height })
  })

  it('is the only .com format to claim the file', () => {
    const { buf, font } = loader(16)
    expect(matchCom(buf).map(m => m.id)).toEqual(['fontmania'])
    const out = describeOpenedFile('JULIE.COM', buf)
    if (out.kind !== 'fonts') throw new Error(out.kind)
    expect(out.charsetKey).toBe('cp437')
    expect(out.descriptors[0].result.meta?.format).toBe('Font Mania')
    expect(loadFontFile('JULIE.COM', buf)).toMatchObject({ source: 'fontmania', glyphCount: 256, fontData: font.slice() })
  })

  it('needs the signature in its place', () => {
    const { buf } = loader(16)
    new Uint8Array(buf)[8] = 0x47
    expect(isFontManiaCom(buf)).toBe(false)
    expect(isFontManiaCom(new ArrayBuffer(4))).toBe(false)
  })

  it('reports a damaged loader', () => {
    const { buf } = loader(16)
    expect(() => describeOpenedFileOrThrow(buf.slice(0, 1000))).toThrow('Font Mania: The font lies outside the file')
    new Uint8Array(buf)[5] = 0
    expect(() => describeOpenedFileOrThrow(buf)).toThrow('Font Mania: Unexpected glyph height: 0')
  })
})

function describeOpenedFileOrThrow(buf: ArrayBuffer) {
  const out = describeOpenedFile('font.com', buf)
  if (out.kind === 'error') throw new Error(out.message)
}
