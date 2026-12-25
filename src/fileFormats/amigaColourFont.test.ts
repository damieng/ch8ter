import { describe, it, expect } from 'vitest'
import { loadFontFile } from '../fontLoad'
import { describeOpenedFile } from '../openFile'

const HEIGHT = 2
const MODULO = 2

/** An Amiga font of 'A' and 'B', 8 pixels wide, from one bitmap per plane. */
function amigaFont(planes: number[][], { name = '', colour = true } = {}): ArrayBuffer {
  const TF = 58
  const bitmaps = TF + 96
  const loc = bitmaps + planes.length * HEIGHT * MODULO
  const data = new Uint8Array(Math.ceil((loc + 12) / 4) * 4)
  const view = new DataView(data.buffer)
  view.setUint32(0, 0x70FF4E75)
  view.setUint16(18, 0x0F80)
  data.set(new TextEncoder().encode(name).slice(0, 32), 26)
  view.setUint16(TF + 20, HEIGHT)
  data[TF + 22] = colour ? 0x40 : 0
  view.setUint16(TF + 24, 8)
  view.setUint16(TF + 26, 1)
  data[TF + 32] = 65
  data[TF + 33] = 66
  view.setUint32(TF + 34, bitmaps)
  view.setUint16(TF + 38, MODULO)
  view.setUint32(TF + 40, loc)
  data[TF + 54] = planes.length
  planes.forEach((bytes, i) => {
    view.setUint32(TF + 64 + i * 4, bitmaps + i * HEIGHT * MODULO)
    data.set(bytes, bitmaps + i * HEIGHT * MODULO)
  })
  for (let i = 0; i < 3; i++) {
    view.setUint16(loc + i * 4, i < 2 ? i * 8 : 0)
    view.setUint16(loc + i * 4 + 2, i < 2 ? 8 : 0)
  }

  const words = data.length / 4
  const header = [0x3F3, 0, 1, 0, 0, words, 0x3E9, words]
  const file = new DataView(new ArrayBuffer(header.length * 4 + data.length + 4))
  header.forEach((value, i) => file.setUint32(i * 4, value))
  new Uint8Array(file.buffer).set(data, header.length * 4)
  file.setUint32(file.byteLength - 4, 0x3F2)
  return file.buffer
}

describe('Amiga colour fonts', () => {
  // Each plane holds bits of a pixel's colour, so neither has the whole glyph
  const planes = [[0xF0, 0x81, 0x00, 0x00], [0x0F, 0x18, 0xAA, 0x00]]

  it('takes any colour but the background as ink', () => {
    const font = loadFontFile('8', amigaFont(planes))
    expect([...font.fontData]).toEqual([0xFF, 0xAA, 0x99, 0x00])
    expect(font.startChar).toBe(65)
    expect(font.detectedCharset).toBe('amiga')
  })

  it('reads only the first bitmap of a plain font', () => {
    const font = loadFontFile('8', amigaFont(planes, { colour: false }))
    expect([...font.fontData]).toEqual([0xF0, 0x00, 0x81, 0x00])
  })

  it('skips planes that have no bitmap', () => {
    const buf = amigaFont(planes)
    new DataView(buf).setUint32(32 + 58 + 64 + 4, 0) // second plane
    expect([...loadFontFile('8', buf).fontData]).toEqual([0xF0, 0x00, 0x81, 0x00])
  })

  it('rejects a plane that lies outside the file', () => {
    const buf = amigaFont(planes)
    new DataView(buf).setUint32(32 + 58 + 64 + 4, 0xFFFF)
    expect(() => loadFontFile('8', buf)).toThrow('out of bounds')
  })

  it('recognises size and colour count names, including 64 colours', () => {
    for (const name of ['119.16C', '50.4C', '60.64C']) {
      const out = describeOpenedFile(name, amigaFont(planes))
      expect(out.kind, name).toBe('font')
      if (out.kind === 'font') expect(out.descriptor.result.detectedCharset).toBe('amiga')
    }
    // The same extension still means a C64 character set otherwise
    expect(loadFontFile('chars.64c', new ArrayBuffer(2050)).detectedCharset).toBe('c64')
  })

  it('falls back to the file name when the font name is empty or blank', () => {
    expect(loadFontFile('topaz 8', amigaFont(planes)).fontName).toBe('topaz 8')
    expect(loadFontFile('topaz 8', amigaFont(planes, { name: ' '.repeat(32) })).fontName).toBe('topaz 8')
    expect(loadFontFile('60.16C', amigaFont(planes, { name: 'bentblue'.padEnd(32) })).fontName).toBe('bentblue')
  })
})
