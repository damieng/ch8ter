import { describe, expect, it } from 'vitest'
import { containerFormats, saveContainerFile } from '../containerSave'
import { type FontColor, type PaletteColor, TRANSPARENT, rgbaFromHex } from '../fontColor'
import { loadFontFile } from '../fontLoad'
import { type FontWriteData, saveFontFile } from '../fontSave'
import { describeOpenedFile } from '../openFile'
import { openContainerFont } from '../panes/ContainerPane'
import { execUsePaint, execUseSwatches } from '../palette'
import { fontToConversionData, setPixel } from '../store'
import { SYSTEM_PALETTES } from '../systemPalettes'
import { fokPalettes, parseFok, writeFok } from './fok'

const buffer = (bytes: Uint8Array) => bytes.slice().buffer as ArrayBuffer
const A = 65 * 64

/** A file as FoaK writes it. "A" starts with pixels in colors 1, 2 and 15. */
function fok(palettes: [string, Record<number, number>][], mask = 0x8006): Uint8Array {
  const out = new Uint8Array(37 + 4096 + (palettes.length + 1) * 40)
  const view = new DataView(out.buffer)
  const text = (at: number, value: string) => out.set(new TextEncoder().encode(value), at)
  text(0, 'FOK\x01\0FoaK002B')
  text(13, 'Short\0er old name')
  out[34] = palettes.length
  view.setUint16(35, mask, true)
  out.set([0x12, 0x0f], 37 + A / 2)
  palettes.forEach(([name, colors], i) => {
    text(4133 + i * 40, name)
    for (const [n, value] of Object.entries(colors)) view.setUint16(4141 + i * 40 + Number(n) * 2, value, true)
  })
  view.setUint16(4143 + palettes.length * 40, 1, true)
  return out
}

const RED = 0o700, GREEN = 0o070, BLUE = 0o007, WHITE = 0o777
const TWO: [string, Record<number, number>][] = [
  ['Default', { 1: RED, 2: GREEN, 15: WHITE }],
  ['MonoPhat', { 1: 0o444, 2: BLUE, 15: 0o123 }],
]

/** One glyph for "A" with a pixel in each of the numbers given. */
function colorFont(numbers: number[], palette: PaletteColor[]): FontWriteData {
  const fontData = new Uint8Array(8)
  const pixels = new Uint8Array(64)
  numbers.forEach((n, i) => { pixels[i] = n; fontData[i >> 3] |= 0x80 >> (i & 7) })
  return {
    fontData, color: { pixels, palette }, glyphWidth: 8, glyphHeight: 8, startChar: 65, glyphCount: 1,
    baseline: 7, meta: null, glyphMeta: null, fontName: 'Test',
  }
}

const openBoth = () => {
  const out = describeOpenedFile('Demo.FOK', buffer(fok(TWO)))
  if (out.kind !== 'container') throw new Error(JSON.stringify(out))
  return { id: 'demo', ...out.descriptor }
}

describe('reading FOK files', () => {
  it('reads the pixels, the names and the 9-bit colors', () => {
    const [first, second, ...rest] = parseFok(buffer(fok(TWO)))
    expect(rest).toEqual([])
    expect([first.fontName, first.label, second.label]).toEqual(['Short', 'Default', 'MonoPhat'])
    expect(first.fontData).toHaveLength(128 * 8)
    expect(first.fontData[65 * 8]).toBe(0b11010000)
    expect([...first.color.pixels.subarray(A, A + 4)]).toEqual([1, 2, 0, 15])
    const colors = first.color.palette.map(c => c.rgba)
    expect([colors[0], colors[1], colors[2], colors[3], colors[15]]).toEqual([0, 0xff0000ff, 0x00ff00ff, 0x000000ff, 0xffffffff])
    expect(second.color.palette[1].rgba).toBe(0x929292ff)
    expect(second.color.palette[15].rgba).toBe(0x24496dff)
  })

  it('leaves out black entries after the last color', () => {
    const file = fok([['One', { 1: RED, 2: GREEN }]])
    file[37 + A / 2 + 1] = 0
    expect(parseFok(buffer(file))[0].color.palette).toHaveLength(3)
  })

  it('opens several palettes as a container and one as a font', () => {
    const { fonts, format } = openBoth()
    expect(format).toBe('FoaK')
    expect(fonts.map(f => [f.label, f.charsetKey, f.numChars])).toEqual([['Default', 'zx', 128], ['MonoPhat', 'zx', 128]])
    const one = describeOpenedFile('one.fok', buffer(fok(TWO.slice(0, 1))))
    expect(one).toMatchObject({ kind: 'font', descriptor: { result: { fontName: 'Short', detectedCharset: 'zx', startChar: 0 } } })
  })

  it('keeps character 0 as it is', () => {
    const file = fok(TWO)
    file.fill(0x5d, 37, 37 + 32)
    const [font] = parseFok(buffer(file))
    expect(font.fontData.subarray(0, 8)).toEqual(new Uint8Array(8).fill(255))
    expect(writeFok({ ...font, glyphMeta: null }).subarray(37, 37 + 32)).toEqual(file.subarray(37, 37 + 32))
  })

  it('accepts any FoaK00 program and no others', () => {
    const from = (id: string) => {
      const file = fok(TWO)
      file.set(new TextEncoder().encode(id.padEnd(8, '\0')), 5)
      return () => parseFok(buffer(file))
    }
    for (const id of ['FoaK001a', 'FoaK002B', 'Ch8ter']) expect(from(id)).not.toThrow()
    for (const id of ['FoaK010a', 'FoaK00', 'Other']) expect(from(id)).toThrow(`written by "${id}"`)
  })

  it('refuses other files with a message', () => {
    const file = fok(TWO)
    expect(() => parseFok(new ArrayBuffer(0))).toThrow('Not a FOK file')
    expect(() => parseFok(buffer(file.subarray(0, 4000)))).toThrow('cut short')
    expect(() => parseFok(buffer(file.subarray(0, 4200)))).toThrow('cut short')
    file[3] = 2
    expect(() => parseFok(buffer(file))).toThrow('version 2')
    file[3] = 1
    file[34] = 0
    expect(() => parseFok(buffer(file))).toThrow('no palettes')
  })
})

describe('writing FOK files', () => {
  it.each([0x8006, 0x0002])('gives back a whole file with the mask %i, apart from the program and old text', mask => {
    const file = fok(TWO, mask)
    const fonts = parseFok(buffer(file))
    const out = writeFok({ ...fonts[0], glyphMeta: null, fokPalettes: fokPalettes(fonts) })
    file.set(new TextEncoder().encode('Ch8ter\0\0Short'), 5)
    file.fill(0, 18, 33)
    expect(out).toEqual(file)
  })

  it('places characters by code, and draws a mono font in white', () => {
    const { color: _, ...mono } = colorFont([1], [])
    const [font] = parseFok(buffer(writeFok(mono)))
    expect(font.fontData[65 * 8]).toBe(0x80)
    expect(font.color.palette.map(c => c.rgba)).toEqual([0, 0xffffffff])
    expect(font.label).toBe('Default')
  })

  it('keeps every color of the Next palette exactly', () => {
    const { colors } = SYSTEM_PALETTES.find(s => s.name === 'ZX Spectrum Next')!
    for (let i = 0; i < colors.length; i += 15) {
      const palette = [TRANSPARENT, ...colors.slice(i, i + 15).map(c => ({ rgba: rgbaFromHex(c) }))]
      const [font] = parseFok(buffer(writeFok(colorFont(palette.slice(1).map((_, n) => n + 1), palette))))
      expect(font.color.palette).toEqual(palette)
    }
  })

  it('saves shades of the text color as grays', () => {
    const palette = [TRANSPARENT, { rgba: 0x1e293bff, text: true }, { rgba: 0x1e293b92, text: true }]
    expect(parseFok(buffer(writeFok(colorFont([1, 2], palette))))[0].color.palette.map(c => c.rgba)).toEqual([0, 0xffffffff, 0x929292ff])
  })

  it('moves numbers above 15 to unused ones, and refuses more than 15 colors', () => {
    const palette = [TRANSPARENT, ...Array.from({ length: 20 }, () => ({ rgba: 0xff0000ff }))]
    palette[20] = { rgba: 0x0000ffff }
    palette[4] = { rgba: 0x000000ff }
    const [font] = parseFok(buffer(writeFok(colorFont([1, 20, 15], palette))))
    expect([...font.color.pixels.subarray(A, A + 3)]).toEqual([1, 4, 15])
    expect(font.color.palette[4].rgba).toBe(0x0000ffff)
    expect(() => writeFok(colorFont(Array.from({ length: 16 }, (_, i) => i + 1), palette))).toThrow('uses 16')
  })

  it('needs 8×8 glyphs and characters that the file can hold', () => {
    const font = colorFont([1], [TRANSPARENT, { rgba: 255 }])
    expect(() => writeFok({ ...font, glyphHeight: 16 })).toThrow('8×8')
    expect(() => writeFok({ ...font, startChar: 200 })).toThrow('No FoaK characters in range 0-127')
  })
})

describe('the other palettes of a FOK file', () => {
  /** Save the font as the app does, and read every palette back as numbers for colors 1, 2, 3 and 15. */
  function save(container: ReturnType<typeof openBoth>, font: ReturnType<typeof openContainerFont>) {
    const bytes = saveFontFile('fok', { ...fontToConversionData(font), fokPalettes: fokPalettes(container.fonts) }) as Uint8Array
    return parseFok(buffer(bytes)).map(f => [f.label, ...[1, 2, 3, 15].map(i => f.color.palette[i]?.rgba)])
  }
  const DEFAULT = ['Default', 0xff0000ff, 0x00ff00ff, 0x000000ff, 0xffffffff]
  const PHAT = ['MonoPhat', 0x929292ff, 0x0000ffff, 0x000000ff, 0x24496dff]

  it('are kept when either is saved', () => {
    const container = openBoth()
    for (const entry of container.fonts) {
      const font = openContainerFont(container, entry)
      expect(font.fileName.value).toBe(`Demo - ${entry.label}.fok`)
      setPixel(font, 66, 0, 0, true)
      expect(save(container, font)).toEqual([DEFAULT, PHAT])
    }
  })

  it('gain a color that is drawn with', () => {
    const container = openBoth()
    const font = openContainerFont(container, container.fonts[1])
    font.paint.left.value = { rgba: 0xffff00ff }
    setPixel(font, 66, 0, 0, true, execUsePaint(font, 'left').ink)
    expect(save(container, font)).toEqual([DEFAULT, PHAT].map(row => row.map((v, i) => i === 3 ? 0xffff00ff : v)))
  })

  it('are left out once the font has changed to another palette', () => {
    const container = openBoth()
    const font = openContainerFont(container, container.fonts[0])
    execUseSwatches(font, { name: 'Two', colors: ['#ffffff', '#000000'] })
    expect(save(container, font).map(row => row[0])).toEqual(['Default'])
  })

  it('are kept when the font is drawn from the Next palette, though it repeats colors', () => {
    const container = openBoth()
    const font = openContainerFont(container, container.fonts[0])
    const { palette } = font.color.value!
    const next = SYSTEM_PALETTES.find(s => s.name === 'ZX Spectrum Next')!
    execUseSwatches(font, next)
    expect(font.color.value).toMatchObject({ palette, swatches: next })
    expect(save(container, font)).toEqual([DEFAULT, PHAT])
  })

  it('are all in the container download, and survive conversion without the app', () => {
    const container = openBoth()
    expect(containerFormats(container)).toContain('fok')
    const names = (bytes: Uint8Array) => parseFok(buffer(bytes)).map(f => f.label)
    expect(names(saveContainerFile('fok', container))).toEqual(['Default', 'MonoPhat'])
    expect(names(saveFontFile('fok', loadFontFile('demo.fok', buffer(fok(TWO)))) as Uint8Array)).toEqual(['Default', 'MonoPhat'])
    expect(containerFormats({ ...container, format: 'ZX Spectrum TAP' })).not.toContain('fok')
  })

  it('share no pixels with the open font', () => {
    const container = openBoth()
    const before = (container.fonts[0].color as FontColor).pixels.slice()
    setPixel(openContainerFont(container, container.fonts[0]), 65, 7, 7, true)
    expect(container.fonts[1].color!.pixels).toEqual(before)
    expect(container.fonts[1].fontData[65 * 8 + 7]).toBe(0)
  })
})
