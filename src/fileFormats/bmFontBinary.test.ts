import { describe, it, expect } from 'vitest'
import { buildFontFromPage, isBmFont, isBmFontPage, readBmFont } from './bmFontParser'
import { parseTga } from './tgaParser'
import { describeOpenedFile } from '../openFile'

const u16 = (n: number) => [n & 0xFF, (n >> 8) & 0xFF]
const u32 = (n: number) => [...u16(n), ...u16(n >>> 16)]
const text = (s: string) => [...s].map(c => c.charCodeAt(0)).concat(0)

/** A descriptor for 'A' and 'B' on one page, as each version of BMFont writes it. */
function binaryDescriptor(version: number): Uint8Array {
  const block = (type: number, data: number[]) => [type, ...u32(data.length + (version < 3 ? 4 : 0)), ...data]
  const id = version < 3 ? u16 : u32
  const char = (code: number, x: number, width: number, xoffset: number) =>
    [...id(code), ...u16(x), ...u16(0), ...u16(width), ...u16(5), ...u16(xoffset), ...u16(2), ...u16(6), 0, 15]
  return Uint8Array.from([
    0x42, 0x4D, 0x46, version,
    ...block(1, [...u16(26), 0xC2, 0, ...u16(100), 4, 0, 0, 0, 0, 1, 1, ...(version > 1 ? [0] : []), ...text('Verdana')]),
    ...block(2, [...u16(8), ...u16(7), ...u16(32), ...u16(16), ...u16(1), 0, ...(version > 2 ? [0, 4, 4, 4] : version > 1 ? [0] : [])]),
    ...block(3, text('test_00.tga')),
    ...block(4, [...char(65, 0, 3, 1), ...char(66, 16, 4, -1)]),
    ...block(5, [...id(65), ...id(66), ...u16(-1)]),
  ])
}

const buffer = (bytes: Uint8Array) => bytes.buffer as ArrayBuffer

describe('binary BMFont descriptors', () => {
  it.each([1, 2, 3])('reads version %i', version => {
    const buf = buffer(binaryDescriptor(version))
    expect(isBmFont(buf)).toBe(true)
    const desc = readBmFont(buf)
    expect(desc).toMatchObject({ face: 'Verdana', size: 26, lineHeight: 8, base: 7, scaleW: 32, scaleH: 16 })
    expect(desc.pages).toEqual([{ id: 0, file: 'test_00.tga' }])
    expect(desc.chars).toEqual([
      { id: 65, x: 0, y: 0, width: 3, height: 5, xoffset: 1, yoffset: 2, xadvance: 6, page: 0, chnl: 15 },
      { id: 66, x: 16, y: 0, width: 4, height: 5, xoffset: -1, yoffset: 2, xadvance: 6, page: 0, chnl: 15 },
    ])
  })

  it('names several pages in order', () => {
    const bytes = [0x42, 0x4D, 0x46, 3, 3, ...u32(12), ...text('p_0.a'), ...text('p_1.a')]
    const chars = [4, ...u32(20), ...u32(65), ...Array(14).fill(0), 1, 15]
    expect(readBmFont(buffer(Uint8Array.from([...bytes, ...chars]))).pages)
      .toEqual([{ id: 0, file: 'p_0.a' }, { id: 1, file: 'p_1.a' }])
  })

  it('reports truncated and empty descriptors', () => {
    const bytes = binaryDescriptor(3)
    expect(() => readBmFont(buffer(bytes.slice(0, bytes.length - 1)))).toThrow('truncated')
    expect(() => readBmFont(buffer(Uint8Array.from([0x42, 0x4D, 0x46, 3, 5, 0, 0, 0, 0])))).toThrow('no page entries')
    // Sizes that point backwards must not loop
    expect(() => readBmFont(buffer(Uint8Array.from([0x42, 0x4D, 0x46, 1, 1, 0, 0, 0, 0])))).toThrow('truncated')
  })

  it('does not claim unknown versions or other files', () => {
    const bytes = binaryDescriptor(3)
    bytes[3] = 4
    expect(isBmFont(buffer(bytes))).toBe(false)
    expect(isBmFont(new ArrayBuffer(4))).toBe(false)
  })

  it('asks for the texture pages when opened alone', () => {
    const out = describeOpenedFile('Verdana26.fnt', buffer(binaryDescriptor(1)))
    expect(out).toMatchObject({ kind: 'error', title: 'BMFont descriptor' })
  })
})

describe('TGA textures', () => {
  const header = (type: number, w: number, h: number, depth: number, descriptor: number, id = 0) =>
    [id, 0, type, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...u16(w), ...u16(h), depth, descriptor]
  const red = (image: { data: Uint8ClampedArray }) => Array.from(image.data).filter((_, i) => i % 4 === 0)

  it('reads greyscale pixels in either row order, after an image id', () => {
    const topDown = parseTga(Uint8Array.from([...header(3, 2, 2, 8, 0x20, 3), 9, 9, 9, 1, 2, 3, 4]))
    expect([topDown.width, topDown.height]).toEqual([2, 2])
    expect(red(topDown)).toEqual([1, 2, 3, 4])
    expect(red(parseTga(Uint8Array.from([...header(3, 2, 2, 8, 0), 1, 2, 3, 4])))).toEqual([3, 4, 1, 2])
    expect(red(parseTga(Uint8Array.from([...header(3, 2, 2, 8, 0x30), 1, 2, 3, 4])))).toEqual([2, 1, 4, 3])
  })

  it('reads colour pixels as RGB, with alpha when there is one', () => {
    const rgb = parseTga(Uint8Array.from([...header(2, 1, 1, 24, 0x20), 30, 20, 10]))
    expect(Array.from(rgb.data)).toEqual([10, 20, 30, 255])
    const rgba = parseTga(Uint8Array.from([...header(2, 1, 1, 32, 0x28), 30, 20, 10, 40]))
    expect(Array.from(rgba.data)).toEqual([10, 20, 30, 40])
  })

  it('expands run-length packets', () => {
    const image = parseTga(Uint8Array.from([...header(11, 3, 2, 8, 0x20), 0x83, 7, 0x01, 8, 9]))
    expect(red(image)).toEqual([7, 7, 7, 7, 8, 9])
  })

  it('rejects damaged and unsupported images', () => {
    expect(() => parseTga(new Uint8Array(4))).toThrow('too small')
    expect(() => parseTga(Uint8Array.from([...header(3, 2, 2, 8, 0), 1, 2, 3]))).toThrow('truncated')
    expect(() => parseTga(Uint8Array.from([...header(11, 2, 2, 8, 0), 0x03, 1, 2]))).toThrow('truncated')
    expect(() => parseTga(Uint8Array.from(header(3, 65535, 65535, 8, 0)))).toThrow('truncated')
    expect(() => parseTga(Uint8Array.from([...header(1, 1, 1, 8, 0), 1]))).toThrow('Unsupported TGA')
  })

  it('serves as a font page', () => {
    // 32×16 page with a solid 3×5 block where 'A' is
    const pixels = Array.from({ length: 32 * 16 }, (_, i) => (i % 32 < 3 && i < 5 * 32 ? 255 : 0))
    const page = parseTga(Uint8Array.from([...header(3, 32, 16, 8, 0x20), ...pixels]))
    const font = buildFontFromPage(readBmFont(buffer(binaryDescriptor(1))), 0, page)
    expect(font.startChar).toBe(65)
    expect(Array.from(font.fontData.subarray(0, 7))).toEqual([0, 0, 0x70, 0x70, 0x70, 0x70, 0x70])
    expect(isBmFontPage('Verdana26_00.TGA')).toBe(true)
    expect(isBmFontPage('font.fnt')).toBe(false)
  })
})
