import { beforeEach, describe, expect, it } from 'vitest'
import { combineFonts } from './combineFonts'
import type { FontColor } from './fontColor'
import { fontToConversionData, getPixel, glyphAdvance } from './fontOps'
import { colorLabel, splitFont, usedColors } from './splitFont'
import { type FontInstance, createFont, fonts, removeAllFonts } from './store'

const PALETTE = [{ rgba: 0 }, { rgba: 0xff0000ff }, { rgba: 0x00000060 }, { rgba: 0x00ff00ff }, { rgba: 0x333333ff, text: true }]

/** Glyphs from 'A' on, in digits that are palette indices. Green (3) is never used. */
function colorFont(...glyphs: string[][]) {
  const pixels = Uint8Array.from(glyphs.flat().join(''), Number)
  const ink = Uint8Array.from(glyphs.flat(), row => parseInt(row.replace(/[^0]/g, '1').padEnd(8, '0'), 2))
  const color: FontColor = { pixels, palette: PALETTE }
  const font = createFont(ink, 'game.ch8', 65, 4, 3, {
    color, baseline: 2, charset: 'iso8859_1', spacing: 'proportional', tracking: 1,
    glyphMeta: glyphs.map((_, i) => ({ dwidth: [i + 2, 0] })),
  })
  font.xHeight.value = 2
  font.descender.value = 1
  fonts.value = [font]
  return font
}

const rows = (font: FontInstance, g: number) => Array.from({ length: 3 }, (_, y) =>
  Array.from({ length: 4 }, (_, x) => {
    const index = font.color.value!.pixels[(g * 3 + y) * 4 + x]
    expect(getPixel(font, g, x, y)).toBe(index > 0)
    return index
  }).join(''))

const A = ['1102', '1020', '4400']
const B = ['0000', '1111', '0000']

describe('splitFont', () => {
  beforeEach(() => { removeAllFonts() })

  it('lists the colors in use with their glyph counts', () => {
    const font = colorFont(A, B)
    expect(usedColors(font)).toEqual([{ index: 1, glyphs: 2 }, { index: 2, glyphs: 1 }, { index: 4, glyphs: 1 }])
    expect([1, 2, 4].map(i => colorLabel(font.color.value!, i))).toEqual(['#FF0000', '#000000 at 38%', 'Text color'])
    expect(usedColors(createFont())).toEqual([])
  })

  it('opens a one-color font for each chosen color and leaves the original open', () => {
    const font = colorFont(A, B)
    const before = [...font.color.value!.pixels]
    const [red, shadow] = splitFont(font, [1, 2])
    expect(fonts.value.map(f => f.fileName.value)).toEqual(['game.ch8', 'game-ff0000.ch8', 'game-00000060.ch8'])
    expect([rows(red, 0), rows(red, 1)]).toEqual([['1100', '1000', '0000'], B])
    expect([rows(shadow, 0), rows(shadow, 1)]).toEqual([['0001', '0010', '0000'], ['0000', '0000', '0000']])
    expect(red.color.value).toMatchObject({ palette: [PALETTE[0], PALETTE[1]] })
    expect([...font.color.value!.pixels]).toEqual(before)
  })

  it('keeps text color following the text', () => {
    const [text] = splitFont(colorFont(A), [4])
    expect(text.fileName.value).toBe('game-text.ch8')
    expect(text.color.value!.palette[1]).toEqual(PALETTE[4])
    const font = colorFont(A)
    font.color.value = { ...font.color.value!, palette: PALETTE.map((c, i) => i === 2 ? { ...c, text: true } : c) }
    expect(colorLabel(font.color.value, 2)).toBe('Text color at 38%')
    expect(splitFont(font, [2])[0].fileName.value).toBe('game-text60.ch8')
  })

  it('keeps the metrics of the whole font and asks before closing', () => {
    const [shadow] = splitFont(colorFont(A, B), [2])
    expect([shadow.baseline.value, shadow.xHeight.value, shadow.descender.value, shadow.tracking.value]).toEqual([2, 2, 1, 1])
    expect([glyphAdvance(shadow, 0), glyphAdvance(shadow, 1)]).toEqual([2, 3])
    expect(shadow.spacing.value).toBe('proportional')
    expect(shadow.dirty.value).toBe(true)
  })

  it('gives mono formats the shape of that color alone', () => {
    const [red] = splitFont(colorFont(A, B), [1])
    expect([...fontToConversionData(red).fontData]).toEqual([0xc0, 0x80, 0, 0, 0xf0, 0])
  })

  it('stacks back into the original', () => {
    const font = colorFont(A, B)
    const parts = splitFont(font, [1, 2, 4])
    const layers = parts.map(f => ({ font: f, rgba: 0, followsText: false, dx: 0, dy: 0 }))
    const { fontData, color, startChar, width, height } = combineFonts(font, layers, 'base')
    expect([width, height]).toEqual([4, 3])
    const at = 65 - startChar
    expect([...fontData.slice(at * 3, (at + 2) * 3)]).toEqual([...font.fontData.value])
    const rgba = (c: FontColor, from: number) => [...c.pixels.slice(from, from + 24)].map(p => c.palette[p].rgba)
    expect(rgba(color, at * 12)).toEqual(rgba(font.color.value!, 0))
  })
})
