import { describe, it, expect } from 'vitest'
import { isFclCom, parseFclCom } from './fclComParser'
import { matchCom } from './comOpener'
import { describeOpenedFile } from '../openFile'
import { loadFontFile } from '../fontLoad'
import { cpToUnicode } from '../charsets'

const END = [0xFF, 0xFF]
const word = (n: number) => [n & 0xFF, n >> 8]
const font = (id: number, codepage: number, height: number) => [id, 1, ...word(codepage), ...word(height)]
const glyph = (code: number, rows: number[]) => [code, 0, ...rows.flatMap(row => [row >> 8, row & 0xFF])]

function loader(...records: number[][]): ArrayBuffer {
  const file = new Uint8Array(0x261 + records.flat().length)
  file.set([0xE9, 0xFB, 0x01])
  file.set(new TextEncoder().encode('GK94'), 3)
  file.set(new TextEncoder().encode('FCL font loader V1.03          $'), 0x240)
  file.set(records.flat(), 0x261)
  return file.buffer
}

const eight = (row: number) => Array<number>(8).fill(row)
const two = loader(
  font(4, 0x850, 8), glyph(65, eight(0x8100)), glyph(66, eight(0xFFFF)),
  font(8, 0x437, 11), glyph(200, Array(11).fill(0xFFFF)),
  font(4, 0x850, 8), glyph(67, eight(0x1800)),
  END,
)

describe('HP palmtop FCL loaders', () => {
  it('collects the glyphs of each font, even when it is split', () => {
    expect(isFclCom(two)).toBe(true)
    const [small, large] = parseFclCom(two)
    expect(small).toMatchObject({ glyphWidth: 8, glyphHeight: 8, baseline: 7, startChar: 0, detectedCharset: 'cp850' })
    expect([...small.populated]).toEqual([65, 66, 67])
    expect(small.fontData).toHaveLength(256 * 8)
    expect([...small.fontData.subarray(65 * 8, 68 * 8)]).toEqual([...eight(0x81), ...eight(0xFF), ...eight(0x18)])
    expect(large).toMatchObject({ glyphWidth: 10, glyphHeight: 11, baseline: 9, detectedCharset: 'cp437' })
    // Bits past the tenth pixel are dropped
    expect([...large.fontData.subarray(200 * 22, 200 * 22 + 4)]).toEqual([0xFF, 0xC0, 0xFF, 0xC0])
  })

  it('reads the 6×8 and 16×12 cells', () => {
    const fonts = parseFclCom(loader(
      font(1, 0, 8), glyph(1, eight(0xFFFF)), font(2, 0x865, 12), glyph(255, Array(12).fill(0x8001)), END))
    expect(fonts.map(f => [f.glyphWidth, f.glyphHeight, f.detectedCharset])).toEqual([[6, 8, 'cp437'], [16, 12, 'cp865']])
    expect(fonts[0].fontData[8]).toBe(0xFC)
    expect([...fonts[1].fontData.subarray(-2)]).toEqual([0x80, 0x01])
  })

  it('opens Central European fonts with the CP852 charset', () => {
    const [font852] = parseFclCom(loader(font(4, 0x852, 8), glyph(0x9F, eight(0xFF00)), END))
    expect(font852.detectedCharset).toBe('cp852')
    expect(cpToUnicode(0x9F, font852.detectedCharset)).toBe('č')
  })

  it('opens through the .com router with each font keeping its codepage and gaps', () => {
    expect(matchCom(two).map(m => m.id)).toEqual(['fcl'])
    const out = describeOpenedFile('CYD.COM', two)
    if (out.kind !== 'fonts') throw new Error(out.kind)
    expect(out.descriptors.map(d => [d.name, d.result.detectedCharset, d.result.populated?.size, d.result.baseline]))
      .toEqual([['CYD.COM (8×8)', 'cp850', 3, 7], ['CYD.COM (10×11)', 'cp437', 1, 9]])
    expect(loadFontFile('CYD.COM', two)).toMatchObject({ source: 'fcl', fontName: 'CYD', detectedCharset: 'cp850', baseline: 7 })
  })

  it('leaves out fonts with no glyphs', () => {
    expect(parseFclCom(loader(font(8, 0, 11), font(4, 0, 8), glyph(65, eight(0)), END))).toHaveLength(1)
    expect(() => matchCom(loader(END))).toThrow('HP Palmtop FCL: No fonts found')
  })

  it('reports damaged records', () => {
    const read = (...records: number[][]) => () => parseFclCom(loader(...records))
    expect(read(font(4, 0, 8), glyph(65, eight(1)))).toThrow('truncated')
    expect(read(font(4, 0, 8), [65, 0, 1, 2])).toThrow('truncated')
    expect(read(glyph(65, eight(1)), END)).toThrow('before the first font')
    expect(read(font(3, 0, 8), END)).toThrow('Unknown palmtop font: 3')
    expect(read(font(4, 0, 9), END)).toThrow('Unknown palmtop font: 4')
    expect(read(font(4, 0x1252, 8), END)).toThrow('Unknown codepage: 1252')
    expect(read([0, 7], END)).toThrow('Unknown font record: 7')
  })

  it('ignores other programs', () => {
    const bytes = new Uint8Array(two.slice(0))
    bytes[0x240] = 0
    expect(isFclCom(bytes.buffer)).toBe(false)
    expect(isFclCom(new ArrayBuffer(0))).toBe(false)
  })
})
