import { describe, expect, it } from 'vitest'
import { getBit, setBit } from '../bitUtils'
import type { FontColor } from '../fontColor'
import { type FontConversionData, UnknownFormatError, loadFontFile } from '../fontLoad'
import { keepsColor, saveFontFile } from '../fontSave'
import { describeOpenedFile } from '../openFile'
import { type TileFont, type TileLayout, detectTiles, readTiles } from './tiles'

const hex = (text: string) => Uint8Array.from(text.match(/[0-9a-f]{2}/gi)!, h => parseInt(h, 16))
const buffer = (bytes: Uint8Array) => bytes.slice().buffer as ArrayBuffer

/** Values by row, checked against the ink. */
function look(font: Pick<TileFont, 'fontData' | 'color' | 'glyphWidth' | 'glyphHeight'>, glyph = 0) {
  const { glyphWidth: w, glyphHeight: h, color, fontData } = font
  const stride = Math.ceil(w / 8)
  return Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => {
    const ink = getBit(fontData, (glyph * h + y) * stride, x)
    const value = color ? color.pixels[(glyph * h + y) * w + x] : ink ? 3 : 0
    expect(ink).toBe(value > 0)
    return value || '.'
  }).join(''))
}

// The worked examples in Pan Docs and the NESdev wiki
const GAME_BOY = hex('3C 7E 42 42 42 42 42 42 7E 5E 7E 0A 7C 56 38 7C')
const GAME_BOY_LOOK = ['.233332.', '.3....3.', '.3....3.', '.3....3.', '.313333.', '.111313.', '.313132.', '.23332..']
const NES = hex('41 C2 44 48 10 20 40 80 01 02 04 08 16 21 42 87')
const NES_LOOK = ['.1.....3', '11....3.', '.1...3..', '.1..3...', '...3.22.', '..3....2', '.3....2.', '3....222']

function font(rows: string[], palette: FontColor['palette'] | null, w = 8, h = 8): FontConversionData {
  const pixels = Uint8Array.from(rows.join(''), c => c === '.' ? 0 : Number(c))
  const stride = Math.ceil(w / 8)
  const fontData = new Uint8Array(rows.length * stride)
  pixels.forEach((p, i) => { if (p) setBit(fontData, Math.floor(i / w) * stride, i % w) })
  return {
    fontData, color: palette ? { pixels, palette } : undefined, glyphWidth: w, glyphHeight: h, startChar: 65,
    glyphCount: rows.length / h, baseline: h - 1, meta: null, encodings: null, glyphMeta: null, populated: null, fontName: 'T',
    spacingMode: 'monospace', detectedCharset: 'iso8859_1', useCalcMissing: false,
  }
}
const colors = (n: number) => [{ rgba: 0 }, ...Array.from({ length: n }, (_, i) => ({ rgba: (i * 0x10203000 + 255) >>> 0 }))]

describe('reading tiles', () => {
  it('reads the documented Game Boy and NES examples', () => {
    expect(look(readTiles(GAME_BOY, 'gb'))).toEqual(GAME_BOY_LOOK)
    expect(look(readTiles(NES, 'nes'))).toEqual(NES_LOOK)
  })

  it('makes the values shades of the text color', () => {
    expect(readTiles(GAME_BOY, 'gb').color!.palette).toEqual(
      [{ rgba: 0 }, { rgba: 85, text: true }, { rgba: 170, text: true }, { rgba: 255, text: true }])
  })

  it('opens plain ink as mono, but keeps ink that is all in another value', () => {
    const plain = readTiles(hex('FF'.repeat(16)), 'gb')
    expect(plain.color).toBeUndefined()
    expect([...plain.fontData]).toEqual(Array(8).fill(255))
    const low = readTiles(hex('FF'.repeat(8) + '00'.repeat(8)), 'nes')
    expect(look(low)[0]).toBe('11111111')
  })

  it('builds larger glyphs from tiles along rows or down columns', () => {
    // Tile n is solid in value 3 on row n only
    const data = new Uint8Array(4 * 16)
    for (let n = 0; n < 4; n++) data.fill(255, n * 16 + n * 2, n * 16 + n * 2 + 2)
    const inked = (byColumn: boolean) => {
      const f = readTiles(data, 'gb', { wide: 2, high: 2, byColumn })
      expect([f.glyphWidth, f.glyphHeight, f.glyphCount]).toEqual([16, 16, 1])
      return look(f).flatMap((row, y) => row.includes('3') ? [`${y}${row[0] === '3' ? 'left' : 'right'}`] : [])
    }
    expect(inked(false)).toEqual(['0left', '1right', '10left', '11right'])
    expect(inked(true)).toEqual(['0left', '2right', '9left', '11right'])
  })

  it('inverts values and ignores an unfinished tile', () => {
    const f = readTiles(Uint8Array.of(...GAME_BOY, 1, 2, 3), 'gb', { wide: 1, high: 1 }, true)
    expect(f.glyphCount).toBe(1)
    expect(look(f)[0]).toBe('31....13')
  })
})

describe('writing tiles', () => {
  it.each([['gb', '.2bpp', GAME_BOY], ['nes', '.chr', NES]] as const)('gives back the bytes of a %s file', (key, ext, tile) => {
    for (const data of [tile, hex('00'.repeat(16) + 'FF'.repeat(16)), Uint8Array.from({ length: 160 }, (_, i) => i * 73)]) {
      const opened = loadFontFile('font' + ext, buffer(data))
      expect([...saveFontFile(key, opened) as Uint8Array]).toEqual([...data])
      if (opened.color) expect(keepsColor(key, opened.color)).toBe(true)
    }
  })

  it('writes mono ink in the last value', () => {
    expect([...saveFontFile('nes', font(['3.......', ...Array(7).fill('........')], null)) as Uint8Array]
      .map((b, i) => b ? [i, b] : null).filter(Boolean)).toEqual([[0, 0x80], [8, 0x80]])
  })

  it.each(['gb', 'nes'] as TileLayout[])('pads cells to whole %s tiles', key => {
    const rows = Array.from({ length: 20 }, (_, y) => '123.'.repeat(3).slice(y % 4, y % 4 + 9))
    const bytes = saveFontFile(key, font(rows, colors(3), 9, 10)) as Uint8Array
    expect(bytes).toHaveLength(2 * 4 * 16)
    const back = readTiles(bytes, key, { wide: 2, high: 2 })
    for (const g of [0, 1]) expect(look(back, g).map(r => r.slice(0, 9))).toEqual([...rows.slice(g * 10, g * 10 + 10), ...Array(6).fill('.........')])
  })

  it('keeps palette numbers when they fit, and closes the gaps when they do not', () => {
    const save = (row: string) => look(readTiles(saveFontFile('gb', font([row, ...Array(7).fill('........')], colors(9))) as Uint8Array, 'gb'))[0]
    expect(save('1.3.....')).toBe('1.3.....')
    expect(save('2.4.9...')).toBe('1.2.3...')
    expect(() => save('1234....')).toThrow('Game Boy Tiles hold 3 colors besides the background, and this font uses 4.')
  })

  it('counts colors as kept only when opening the file gives the same ones', () => {
    const color = (row: string, palette: FontColor['palette']) => font([row], palette, 8, 1).color!
    const ramp = [{ rgba: 0 }, ...[85, 170, 255].map(rgba => ({ rgba, text: true }))]
    expect(keepsColor('gb', color('123.....', ramp))).toBe(true)
    expect(keepsColor('nes', color('123.....', colors(3)))).toBe(false)
    expect(keepsColor('nes', color('1.......', [ramp[0], ramp[2]]))).toBe(false)
  })
})

function nesRom({ program = 1, chr = 1, flags = 0, flags7 = 0, sizes = 0 } = {}) {
  const trainer = flags & 4 ? 512 : 0
  const data = new Uint8Array(16 + trainer + program * 16384 + chr * 8192)
  data.set([0x4e, 0x45, 0x53, 0x1a, program, chr, flags, flags7, 0, sizes])
  if (chr) data.set(NES, 16 + trainer + program * 16384)
  return data
}

describe('finding tiles', () => {
  it('goes by the name', () => {
    expect(detectTiles('A.2BPP', new Uint8Array(96 * 16))).toEqual({ layout: 'gb', skip: 0, tiles: 96 })
    expect(detectTiles('a.chr', new Uint8Array(8192))).toEqual({ layout: 'nes', skip: 0, tiles: 512 })
    expect(detectTiles('a.gbc', new Uint8Array(32768))).toMatchObject({ layout: 'gb', tiles: 96 })
    expect(detectTiles('a.bin', new Uint8Array(4096))).toBeNull()
  })

  it('leaves Borland stroked fonts alone', () => {
    const bgi = hex('504B0808424749' + '00'.repeat(100))
    expect(detectTiles('goth.chr', bgi)).toBeNull()
    expect(() => loadFontFile('goth.chr', buffer(bgi))).toThrow(UnknownFormatError)
  })

  it('finds the tiles of a NES ROM', () => {
    expect(detectTiles('a.nes', nesRom())).toEqual({ layout: 'nes', skip: 16400, tiles: 256 })
    expect(detectTiles('a.nes', nesRom({ flags: 4, program: 2 }))!.skip).toBe(16 + 512 + 32768)
    // Tiles kept in the program, which has to be searched
    expect(detectTiles('a.nes', nesRom({ chr: 0 }))!.skip).toBe(16)
    expect(detectTiles('a.nes', new Uint8Array(100))).toBeNull()
    expect(look(loadFontFile('a.nes', buffer(nesRom())))).toEqual(NES_LOOK)
  })

  it('only trusts the larger sizes of a NES 2.0 header', () => {
    expect(detectTiles('a.nes', nesRom({ sizes: 0x11 }))!.skip).toBe(16400)
    // 257 program banks are more than this file has
    expect(detectTiles('a.nes', nesRom({ flags7: 8, sizes: 0x01 }))!.skip).toBe(16)
  })

  it('starts a small font at the space, whatever its glyph size', () => {
    const start = (tiles: number, height = 8) => loadFontFile('a.2bpp', new ArrayBuffer(tiles * 16), { width: 8, height }).startChar
    expect([start(96), start(97), start(192, 16), start(256)]).toEqual([32, 0, 32, 0])
  })

  it('asks for the glyph size in the app', () => {
    for (const name of ['a.2bpp', 'a.chr', 'a.gb']) expect(describeOpenedFile(name, new ArrayBuffer(4096)).kind).toBe('raw')
  })

  it('takes a size and format from the command line', () => {
    const data = Uint8Array.of(...GAME_BOY, ...GAME_BOY)
    const tall = loadFontFile('a.2bpp', buffer(data), { width: 8, height: 16, startChar: 48 })
    expect([tall.glyphHeight, tall.glyphCount, tall.startChar, tall.meta?.format]).toEqual([16, 1, 48, 'Game Boy Tiles'])
    expect(look(loadFontFile('a.chr', buffer(data), { inputFormat: 'gb' }))).toEqual(GAME_BOY_LOOK)
    expect(look(loadFontFile('a.gb', buffer(data), { inputFormat: 'gb' }))).toEqual(GAME_BOY_LOOK)
    expect(() => loadFontFile('a.gb', buffer(data))).toThrow(UnknownFormatError)
    expect(loadFontFile('a.chr', buffer(data), { inputFormat: 'bin' }).glyphCount).toBe(4)
    expect(() => loadFontFile('a.2bpp', new ArrayBuffer(8))).toThrow('too small')
  })
})
