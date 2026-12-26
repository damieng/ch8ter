import { describe, expect, it } from 'vitest'
import { bpr, getBit, setBit } from './bitUtils'
import { execFillSpecial, specialGlyphs } from './fillSpecial'
import { type FontColor, paletteSets, sameColor } from './fontColor'
import { floodFill } from './glyphShapes'
import { glyphToText } from './glyphText'
import {
  execAddColor, execAddColors, execAddPalette, execDefaultPalette, execPaletteBackground, execRemovePalette, selectPalette,
  execMatchColors, execMergeColor, execMoveColor, execRecolor, execRemoveAllColor,
  execRemoveColor, execFollowText, missingColors, paletteRoom, starterPalette,
} from './palette'
import { type FontInstance, createFont, isDirty, markDirty, paintIndex, pixelColor, saveFont, setPixel } from './store'
import {
  beginPaintStroke, commitPaintStroke, execPasteGlyph, execTransformGlyph, redo, undo,
} from './undoHistory'
import { invertBytes, rotateCWBytes } from './glyphTransforms'

const RED = 0xff0000ff
const GREEN = 0x00ff00ff
const PINK = 0xee2020ff
const COLORS = [RED, GREEN, PINK]

/** Rows of digits, one per palette entry. Without `colors` the font is mono. */
function makeFont(rows: string[], colors: number[] | null = COLORS, ...text: number[]): FontInstance {
  const w = rows[0].length
  const data = new Uint8Array(rows.length * bpr(w))
  const pixels = Uint8Array.from(rows.join(''), Number)
  pixels.forEach((p, i) => { if (p) setBit(data, Math.floor(i / w) * bpr(w), i % w) })
  return createFont(data, 'f.ch8', 32, w, rows.length, {
    color: colors && { pixels, palette: [0, ...colors].map((rgba, i) => text.includes(i) ? { rgba, text: true } : { rgba }) },
  })
}

function look(font: FontInstance) {
  const w = font.glyphWidth.value
  return Array.from({ length: font.glyphHeight.value }, (_, y) =>
    Array.from({ length: w }, (_, x) => pixelColor(font, 0, x, y)).join(''))
}

const textOf = (font: FontInstance) => font.color.value!.palette.flatMap((c, i) => c.text ? [i] : [])
const colorsOf = (font: FontInstance) => font.color.value!.palette.slice(1).map(c => c.rgba)

function state(font: FontInstance) {
  const c = font.color.value
  return {
    ink: [...font.fontData.value], pick: font.paintColor.value,
    color: c && { pixels: [...c.pixels], palette: c.palette },
  }
}

const ROWS = ['1200', '0230', '0030']

describe('palette edits', () => {
  it('starts a new color font with the palette that Add color gives a mono one', () => {
    const font = makeFont(['0110'], null)
    execAddColor(font)
    expect(starterPalette()).toEqual(font.color.value!.palette)
  })

  const edits: Record<string, (f: FontInstance) => void> = {
    add: f => execAddColor(f),
    'add several': f => execAddColors(f, [{ rgba: 0x010203ff }, { rgba: 0x040506ff }]),
    recolor: f => execRecolor(f, 2, 0x0000ff80),
    'text color': f => execFollowText(f, 3, true),
    'move later': f => execMoveColor(f, 1, 3),
    'move earlier': f => execMoveColor(f, 3, 1),
    merge: f => execMergeColor(f, 1, 3),
    remove: f => execRemoveColor(f, 2),
    match: f => execMatchColors(f, ['#ff0000', '#00ff00']),
    'remove all': f => execRemoveAllColor(f),
  }

  it.each(Object.entries(edits))('%s keeps the shape, and undoes and redoes exactly', (_, edit) => {
    const font = makeFont(ROWS, COLORS, 1)
    font.paintColor.value = 2
    execTransformGlyph(font, 0, rotateCWBytes, 'Rotate')
    const before = state(font)
    const live = new Map(font.glyphRotationLive)
    edit(font)
    const after = state(font)
    expect(after).not.toEqual(before)
    expect(after.ink).toEqual(before.ink)
    after.color?.pixels.forEach((p, i) => {
      expect(p > 0).toBe(getBit(font.fontData.value, Math.floor(i / 4) * bpr(4), i % 4))
      expect(p).toBeLessThan(after.color!.palette.length)
    })
    expect(paintIndex(font)).toBe(after.color ? after.pick : 1)

    // Painting between the two must not leak into the saved states
    beginPaintStroke(font, 0)
    setPixel(font, 0, 0, 0, true, 1)
    setPixel(font, 0, 3, 2, true, 1)
    commitPaintStroke(font)
    const painted = state(font)
    undo(font)
    undo(font)
    expect(state(font)).toEqual(before)
    expect(font.glyphRotationLive).toEqual(live)
    redo(font)
    expect(state(font)).toEqual(after)
    redo(font)
    expect(state(font)).toEqual(painted)
  })

  it('makes a mono font color, with its ink still in the text color', () => {
    const font = makeFont(['1100', '0010'], null)
    expect(execAddColor(font)).toBe(true)
    expect(look(font)).toEqual(['1100', '0010'])
    expect(textOf(font)).toEqual([1])
    expect(font.color.value!.palette).toHaveLength(3)
    expect(font.paintColor.value).toBe(2)
    expect(isDirty(font)).toBe(true)
    execRemoveAllColor(font)
    expect(font.color.value).toBeNull()
    expect(isDirty(font)).toBe(false)
  })

  it('adds colors that differ, and stops when the palette is full', () => {
    const font = makeFont(ROWS)
    execAddColor(font)
    execAddColor(font)
    expect(new Set(colorsOf(font)).size).toBe(5)
    expect(paletteRoom(font.color.value)).toBe(250)
    expect(execAddColors(font, Array.from({ length: 251 }, (_, i) => ({ rgba: i })))).toBe(false)
    expect(execAddColors(font, Array.from({ length: 250 }, (_, i) => ({ rgba: i })))).toBe(true)
    expect(execAddColor(font)).toBe(false)
    expect(font.color.value!.palette).toHaveLength(256)
  })

  it('renumbers the pixels, text color and current color when a color moves', () => {
    const font = makeFont(ROWS, COLORS, 3)
    font.paintColor.value = 1
    execMoveColor(font, 1, 3)
    expect(colorsOf(font)).toEqual([GREEN, PINK, RED])
    expect(look(font)).toEqual(['3100', '0120', '0020'])
    expect(textOf(font)).toEqual([2])
    expect(font.paintColor.value).toBe(3)
  })

  it('lets several colors follow the text, each at its own opacity', () => {
    const font = makeFont(ROWS, [0xff000080, GREEN, 0x000000ff], 3)
    execFollowText(font, 1, true)
    execRecolor(font, 1, 0xff000040)
    expect(font.color.value!.palette[1]).toEqual({ rgba: 0xff000040, text: true })
    expect(textOf(font)).toEqual([1, 3])
    execFollowText(font, 3, false)
    expect(textOf(font)).toEqual([1])
    execFollowText(font, 0, true)
    expect(textOf(font)).toEqual([1])
  })

  it('gives the pixels of a removed text shade the nearest other shade, whatever stands in for it', () => {
    const font = makeFont(ROWS, [0xff000080, 0xff0000ff, 0x00000060], 1, 3)
    execRemoveColor(font, 1)
    expect(look(font)).toEqual(['2100', '0120', '0020'])
    expect(textOf(font)).toEqual([2])
  })

  it('leaves the transparent entry where it is', () => {
    const font = makeFont(ROWS)
    execMoveColor(font, 0, 2)
    execMoveColor(font, 2, 0)
    execMergeColor(font, 1, 0)
    execRemoveColor(font, 0)
    execRecolor(font, 0, RED)
    expect(undo(font)).toBe(false)
  })

  it('gives the pixels of a removed color the most similar one', () => {
    const font = makeFont(ROWS)
    execRemoveColor(font, 1)
    expect(colorsOf(font)).toEqual([GREEN, PINK])
    expect(look(font)).toEqual(['2100', '0120', '0020'])
    execRemoveColor(font, 1)
    execRemoveColor(font, 1)
    expect(colorsOf(font)).toEqual([PINK])
  })

  it('gives merged pixels the chosen color', () => {
    const font = makeFont(ROWS, COLORS, 1)
    execMergeColor(font, 1, 2)
    expect(look(font)).toEqual(['1100', '0120', '0020'])
    expect(textOf(font)).toEqual([])
  })

  it('matches colors to a machine, joining those that become the same', () => {
    const font = makeFont(ROWS, [0xff000080, GREEN, PINK, 0x123456ff], 4)
    execMatchColors(font, ['#000000', '#ff0000', '#00ff00'])
    expect(colorsOf(font)).toEqual([RED, GREEN, 0x123456ff])
    expect(look(font)).toEqual(['1200', '0210', '0010'])
    expect(textOf(font)).toEqual([3])
    const steps = font.undoHistory.list().length
    execMatchColors(font, ['#000000', '#ff0000', '#00ff00'])
    expect(font.undoHistory.list()).toHaveLength(steps)
  })

  it('lists machine colors the palette lacks once each', () => {
    const color = makeFont(ROWS, COLORS, 2).color.value!
    expect(missingColors(color, ['#ff0000', '#00ff00', '#000000', '#000000']).map(c => c.rgba)).toEqual([GREEN, 0xff])
  })

  it('undoes one visit to the color panel as one step', () => {
    const font = makeFont(ROWS)
    const visit = {}
    for (let i = 0; i < 20000; i++) execRecolor(font, 1, (i * 256 + 255) >>> 0, visit)
    execRecolor(font, 1, 0x999999ff, {})
    expect(font.undoHistory.list()).toHaveLength(2)
    undo(font)
    expect(colorsOf(font)[0]).toBe(19999 * 256 + 255)
    undo(font)
    expect(colorsOf(font)).toEqual(COLORS)
    redo(font)
    expect(colorsOf(font)[0]).toBe(19999 * 256 + 255)
  })
})

describe('several palettes', () => {
  const BLUE = 0x0000ffff, WHITE = 0xffffffff, GRAY = 0x808080ff
  const sets = (font: FontInstance) => paletteSets(font.color.value!).map(set => set.colors.slice(1).map(c => c.rgba))

  /** The first palette is RED, GREEN and PINK. The second starts with BLUE and is in use. */
  function twoPalettes() {
    const font = makeFont(ROWS)
    execAddPalette(font)
    execRecolor(font, 1, BLUE)
    return font
  }

  it('gives the same pixels other colors', () => {
    const font = twoPalettes()
    expect(sets(font)).toEqual([[RED, GREEN, PINK], [BLUE, GREEN, PINK]])
    expect(font.color.value!.at).toBe(1)
    expect(colorsOf(font)).toEqual([BLUE, GREEN, PINK])
    const { pixels } = font.color.value!
    selectPalette(font, 0)
    expect(colorsOf(font)).toEqual([RED, GREEN, PINK])
    expect(font.color.value!.pixels).toBe(pixels)
    expect(sets(font)).toEqual([[RED, GREEN, PINK], [BLUE, GREEN, PINK]])
  })

  it('adds, moves and removes colors in every palette', () => {
    const font = twoPalettes()
    execAddColors(font, [{ rgba: WHITE }])
    expect(sets(font)).toEqual([[RED, GREEN, PINK, WHITE], [BLUE, GREEN, PINK, WHITE]])
    execMoveColor(font, 1, 3)
    expect(sets(font)).toEqual([[GREEN, PINK, RED, WHITE], [GREEN, PINK, BLUE, WHITE]])
    execMergeColor(font, 1, 3)
    expect(sets(font)).toEqual([[PINK, RED, WHITE], [PINK, BLUE, WHITE]])
    expect(look(font)).toEqual(['2200', '0210', '0010'])
  })

  it('keeps colors apart that only match in one palette', () => {
    const font = twoPalettes()
    selectPalette(font, 0)
    execMatchColors(font, ['#ff0000', '#00ff00'])
    expect(sets(font)).toEqual([[RED, GREEN, RED], [BLUE, GREEN, PINK]])
  })

  it('shares what follows the text color, and gives back separate colors after', () => {
    const font = twoPalettes()
    execFollowText(font, 1, true)
    execRecolor(font, 1, 0x80)
    selectPalette(font, 0)
    expect(font.color.value!.palette[1]).toMatchObject({ rgba: 0x80, text: true })
    execRecolor(font, 1, 0x40)
    execFollowText(font, 1, false)
    execRecolor(font, 1, GRAY)
    expect(textOf(font)).toEqual([])
    selectPalette(font, 1)
    expect(textOf(font)).toEqual([])
  })

  const edits: Record<string, (f: FontInstance) => void> = {
    recolor: f => execRecolor(f, 2, GRAY), add: f => execAddColor(f), move: f => execMoveColor(f, 1, 3), merge: f => execMergeColor(f, 1, 2),
    match: f => execMatchColors(f, ['#ff0000']), 'text color': f => execFollowText(f, 2, true),
    'add palette': f => execAddPalette(f), 'remove palette': f => execRemovePalette(f), default: f => execDefaultPalette(f),
    background: f => execPaletteBackground(f, 'dark', true), 'remove all': f => execRemoveAllColor(f),
  }
  it.each(Object.entries(edits))('undoes and redoes %s, whichever palette is in use by then', (_, edit) => {
    const font = twoPalettes()
    const before = font.color.value
    edit(font)
    const after = font.color.value as FontColor | null
    expect(sameColor(before, after)).toBe(false)
    selectPalette(font, 0)
    undo(font)
    expect(sameColor(font.color.value, before)).toBe(true)
    expect(font.color.value!.at).toBe(1)
    selectPalette(font, 0)
    redo(font)
    expect(sameColor(font.color.value, after)).toBe(true)
    expect(font.color.value?.at).toBe(after?.at)
  })

  it('keeps every palette when glyphs change', () => {
    const font = twoPalettes()
    font.paintColor.value = 3
    setPixel(font, 0, 3, 0, true)
    execTransformGlyph(font, 0, rotateCWBytes, 'Rotate')
    expect(sets(font)).toEqual([[RED, GREEN, PINK], [BLUE, GREEN, PINK]])
  })

  it('is not an edit to look at another palette, but is one to change which is first', () => {
    const font = twoPalettes()
    saveFont(font)
    selectPalette(font, 0)
    markDirty(font)
    expect(isDirty(font)).toBe(false)
    selectPalette(font, 1)
    execDefaultPalette(font)
    expect(sets(font)).toEqual([[BLUE, GREEN, PINK], [RED, GREEN, PINK]])
    expect(isDirty(font)).toBe(true)
  })

  it('has one plain palette again after removing the others', () => {
    const font = twoPalettes()
    execPaletteBackground(font, 'dark', true)
    execRemovePalette(font)
    expect(font.color.value).toEqual({ pixels: font.color.value!.pixels, palette: makeFont(ROWS).color.value!.palette })
    execRemovePalette(font)
    expect(colorsOf(font)).toEqual([RED, GREEN, PINK])
  })
})

describe('filling with a color', () => {
  it('spreads through one color and stops at the next', () => {
    const font = makeFont(['1121', '1221', '0021'])
    floodFill(font, 0, 0, 0, 3)
    expect(look(font)).toEqual(['3321', '3221', '0021'])
    floodFill(font, 0, 2, 0, 0)
    expect(look(font)).toEqual(['3301', '3001', '0001'])
    expect([...font.color.value!.pixels].join('')).toBe('330130010001')
  })
})

describe('ink added by commands', () => {
  it('uses the current color, or the first when that is set to erase', () => {
    const font = makeFont(['1200', '0230'])
    font.paintColor.value = 3
    execTransformGlyph(font, 0, invertBytes, 'Invert')
    font.paintColor.value = 0
    expect(look(font)).toEqual(['0033', '3003'])
    execTransformGlyph(font, 0, invertBytes, 'Invert')
    expect(look(font)).toEqual(['1100', '0110'])
    undo(font)
    redo(font)
    expect(look(font)).toEqual(['1100', '0110'])
  })

  it('fills special glyphs in the current color, and redoes in the same one', () => {
    const font = createFont(new Uint8Array(96 * 8), 'f.ch8', 32, 8, 8, {
      charset: 'zx', color: { pixels: new Uint8Array(96 * 64), palette: [0, ...COLORS].map(rgba => ({ rgba })) },
    })
    font.paintColor.value = 2
    execFillSpecial(font, null)
    const { index } = specialGlyphs(font, 'zx').find(g => g.bitmap.some(b => b))!
    const used = () => new Set(font.color.value!.pixels.subarray(index * 64, (index + 1) * 64))
    expect(used()).toEqual(new Set([0, 2]))
    font.paintColor.value = 3
    undo(font)
    redo(font)
    expect(used()).toEqual(new Set([0, 2]))
  })
})

describe('copying glyphs in color', () => {
  it('leaves mono text as it was', () => {
    expect(glyphToText(makeFont(['101', '010'], null), 0)).toBe('* *\r\n * ')
  })

  it('lists the colors after the shape', () => {
    expect(glyphToText(makeFont(['102', '030'], COLORS, 2), 0))
      .toBe('1 *\r\n 2 \r\n\r\n1 #ff0000ff\r\n* #00ff00ff\r\n2 #ee2020ff')
    expect(glyphToText(makeFont(['00', '00']), 0)).toBe('  \r\n  ')
  })

  it('pastes the same colors into a palette in another order', () => {
    const text = glyphToText(makeFont(ROWS, COLORS, 2), 0)
    const font = makeFont(['0000', '0000', '0000'], [0x0000ffff, PINK, 0x123456ff, RED], 3)
    expect(execPasteGlyph(font, 0, text)).toBe(true)
    expect(look(font)).toEqual(['4300', '0320', '0020'])
    expect(font.color.value!.palette).toHaveLength(5)
    undo(font)
    expect(look(font)).toEqual(['0000', '0000', '0000'])
  })

  it('uses the nearest color when the palette lacks one', () => {
    const font = makeFont(['0000', '0000', '0000'], [0x0000ffff, 0xcc1010ff, 0x10aa10ff])
    execPasteGlyph(font, 0, glyphToText(makeFont(ROWS), 0))
    expect(look(font)).toEqual(['2300', '0320', '0020'])
  })

  it('moves shapes between mono and color fonts', () => {
    const mono = makeFont(['0000', '0000', '0000'], null)
    expect(execPasteGlyph(mono, 0, glyphToText(makeFont(ROWS), 0))).toBe(true)
    expect(mono.color.value).toBeNull()
    expect(look(mono)).toEqual(['1100', '0110', '0010'])

    const color = makeFont(['0000', '0000', '0000'])
    color.paintColor.value = 3
    execPasteGlyph(color, 0, glyphToText(mono, 0))
    expect(look(color)).toEqual(['3300', '0330', '0030'])
    color.paintColor.value = 0
    execPasteGlyph(color, 0, glyphToText(mono, 0))
    expect(look(color)).toEqual(['1100', '0110', '0010'])
  })

  it('carries shades of the text color', () => {
    const from = makeFont(ROWS, [0x00000055, 0x000000aa, 0x000000ff], 1, 2, 3)
    const text = glyphToText(from, 0)
    expect(text.split('\r\n').slice(4)).toEqual(['1 #00000055 text', '2 #000000aa text', '* #000000ff'])
    const to = makeFont(['0000', '0000', '0000'], [0x000000aa, 0x112233ff, 0x112233aa, 0x11223350], 2, 3, 4)
    expect(execPasteGlyph(to, 0, text)).toBe(true)
    expect(look(to)).toEqual(['4300', '0320', '0020'])
  })

  it('carries a full palette', () => {
    const w = 16
    const pixels = Uint8Array.from({ length: 256 }, (_, i) => i)
    const color = { pixels, palette: pixels.reduce<{ rgba: number }[]>((p, i) =>
      [...p, { rgba: i ? (i * 0x01030700 + 255) >>> 0 : 0 }], []) }
    const data = new Uint8Array(32).fill(255)
    data[0] = 127
    const from = createFont(data, 'a.ch8', 32, w, w, { color })
    const to = createFont(new Uint8Array(32), 'b.ch8', 32, w, w, { color })
    expect(execPasteGlyph(to, 0, glyphToText(from, 0))).toBe(true)
    expect([...to.color.value!.pixels]).toEqual([...pixels])
  })

  it.each([
    ['a color that is not listed', '12\r\n  \r\n\r\n1 #ff0000ff'],
    ['a broken list', '1 \r\n  \r\n\r\n1 red'],
    ['text straight after the shape', '1 \r\n  \r\n1 #ff0000ff'],
    ['another size', '1  \r\n   \r\n\r\n1 #ff0000ff'],
  ])('ignores %s', (_, text) => {
    const font = makeFont(['00', '00'])
    expect(execPasteGlyph(font, 0, text)).toBe(false)
    expect(undo(font)).toBe(false)
  })
})
