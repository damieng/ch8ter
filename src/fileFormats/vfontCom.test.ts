import { describe, it, expect } from 'vitest'
import { isVfontCom, parseVfontCom } from './vfontComParser'
import { matchCom } from './comOpener'
import { describeOpenedFile } from '../openFile'
import { loadFontFile } from '../fontLoad'

const FONT_SIZE = 4096
const TABLE = 0x27
const FIRST_FONT = 0x37
const NAMES = ['plain', 'slanted', 'bold']

/** 256 glyphs of 8×16 with a blank space; `ink` tells fonts apart. */
const glyphs = (ink: number) => new Uint8Array(FONT_SIZE).fill(ink).fill(0, 32 * 16, 33 * 16)
const word = (n: number) => [n & 0xFF, n >> 8]
/** Address of a file offset once DOS has loaded the program. */
const at = (offset: number) => word(offset + 0x100)

/** A loader with `count` fonts and code that stores the first one's address through `store`. */
function loader(count = 1, store: 'direct' | 'bx' = 'direct'): ArrayBuffer {
  const names = FIRST_FONT + count * FONT_SIZE
  const code = names + count * 8
  const pointer = at(TABLE + 6)
  const program = [
    0x26, 0xC5, 0x36, 0xA8, 0x00,
    ...(store === 'direct' ? [0xC7, 0x06, ...pointer] : [0xBB, ...pointer, 0xC7, 0x07]), ...at(FIRST_FONT),
  ]
  for (let i = 1; i < count; i++) program.push(
    0xBF, ...at(FIRST_FONT), 0xBE, ...at(FIRST_FONT + i * FONT_SIZE), 0xB9, 0x00, 0x08, 0xF3, 0xA5,
    0xBF, ...at(names), 0xBE, ...at(names + i * 8), 0xB9, 0x08, 0x00, 0xF3, 0xA4)
  const file = new Uint8Array(code + program.length + 16)
  file.set([0xE9, ...word(code - 3)])
  file.set([16, 0, 0, 1, 0, 0, 0, 0, 0, 0, 25, 0, 1, 2, 3, 0xFF], TABLE)
  for (let i = 0; i < count; i++) {
    file.set(glyphs(i + 1), FIRST_FONT + i * FONT_SIZE)
    file.set(new TextEncoder().encode(NAMES[i].padEnd(8)), names + i * 8)
  }
  file.set(program, code)
  return file.buffer
}

describe('VFONT .com loaders', () => {
  it.each(['direct', 'bx'] as const)('follows the %s store of the font address', store => {
    const buf = loader(1, store)
    expect(isVfontCom(buf)).toBe(true)
    expect(parseVfontCom(buf)).toEqual([{ fontData: glyphs(1), startChar: 0, glyphWidth: 8, glyphHeight: 16 }])
  })

  it('finds the fonts and names that switches copy over the default', () => {
    const fonts = parseVfontCom(loader(3))
    expect(fonts.map(f => f.fontName)).toEqual(NAMES)
    expect(fonts.map(f => f.fontData)).toEqual([glyphs(1), glyphs(2), glyphs(3)])
  })

  it('opens each font under its own name', () => {
    expect(matchCom(loader(3)).map(m => m.id)).toEqual(['vfont'])
    const out = describeOpenedFile('VFONT.COM', loader(3))
    if (out.kind !== 'fonts') throw new Error(out.kind)
    expect(out.charsetKey).toBe('cp437')
    expect(out.descriptors.map(d => d.name)).toEqual(['VFONT.COM (plain)', 'VFONT.COM (slanted)', 'VFONT.COM (bold)'])
    expect(loadFontFile('VFONT.COM', loader(3))).toMatchObject({ source: 'vfont', fontName: 'plain' })
    expect(loadFontFile('COURDOS.COM', loader(1)).fontName).toBe('COURDOS')
  })

  it('needs the table, the code and a plausible font', () => {
    const change = (edit: (bytes: Uint8Array) => void) => {
      const buf = loader()
      edit(new Uint8Array(buf))
      return isVfontCom(buf)
    }
    const code = FIRST_FONT + FONT_SIZE + 8
    expect(change(() => {})).toBe(true)
    expect(change(b => { b[TABLE] = 14 })).toBe(false)
    expect(change(b => { b[code] = 0 })).toBe(false)
    expect(change(b => { b[code + 5] = 0 })).toBe(false)
    expect(change(b => { b[FIRST_FONT + 32 * 16] = 1 })).toBe(false)
    expect(change(b => { b.fill(0, FIRST_FONT + 65 * 16, FIRST_FONT + 66 * 16) })).toBe(false)
    expect(isVfontCom(loader().slice(0, 3000))).toBe(false)
    expect(isVfontCom(new ArrayBuffer(0))).toBe(false)
  })
})
