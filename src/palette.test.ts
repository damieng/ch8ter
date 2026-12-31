import { describe, expect, it } from 'vitest'
import { bpr, getBit, setBit } from './bitUtils'
import { holdsEraser, holdsEyedropper, pickPaint } from './components/PaintColors'
import { execFillSpecial, specialGlyphs } from './fillSpecial'
import { snapColor } from './fontColor'
import { floodFill } from './glyphShapes'
import { glyphToText } from './glyphText'
import {
  colorsByUse, execUsePaint, execUseSwatches, noteColorUse, swapPaint,
  execAddColors, paletteColors, paletteRoom,
} from './palette'
import { type FontInstance, createFont, buttonPaint, pixelColor, setPixel } from './store'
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
    ink: [...font.fontData.value], pick: font.paint.left.value,
    color: c && { pixels: [...c.pixels], palette: c.palette },
  }
}

const ROWS = ['1200', '0230', '0030']

describe('palette edits', () => {
  const edits: Record<string, (f: FontInstance) => void> = {
    add: f => execAddColors(f, [{ rgba: 0x010203ff }], 'Add color', 'left'),
    'add several': f => execAddColors(f, [{ rgba: 0x010203ff }, { rgba: 0x040506ff }]),
    match: f => execUseSwatches(f, { name: 'Two', colors: ['#00ff00', '#ff0000'] }),
  }

  it.each(Object.entries(edits))('%s keeps the shape, and undoes and redoes exactly', (_, edit) => {
    const font = makeFont(ROWS, COLORS, 1)
    font.paint.left.value = 2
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
    expect(buttonPaint(font, 'left')).toBe(after.pick)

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

  it('leaves mono fonts mono', () => {
    const font = makeFont(['1100', '0010'], null)
    expect(execAddColors(font, [{ rgba: RED }])).toBe(false)
    execUseSwatches(font, { name: 'Two', colors: ['#00ff00', '#ff0000'] })
    execUseSwatches(font, null)
    expect(font.color.value).toBeNull()
    expect(undo(font)).toBe(false)
  })

  it('stops adding when the palette is full', () => {
    const font = makeFont(ROWS)
    const colors = (length: number) => Array.from({ length }, (_, i) => ({ rgba: i }))
    expect(paletteRoom(font.color.value!)).toBe(252)
    expect(execAddColors(font, colors(253))).toBe(false)
    expect(execAddColors(font, colors(252))).toBe(true)
    expect(execAddColors(font, colors(1))).toBe(false)
    expect(font.color.value!.palette).toHaveLength(256)
  })
})

describe('a color for each mouse button', () => {
  const PURPLE = 0x9333eaff

  it('starts with ink on the left and an eraser on the right, in mono fonts too', () => {
    for (const font of [makeFont(ROWS), makeFont(ROWS, null)])
      expect([buttonPaint(font, 'left'), buttonPaint(font, 'right')]).toEqual([1, 0])
    const mono = makeFont(ROWS, null)
    mono.paint.right.value = 2
    expect(buttonPaint(mono, 'right')).toBe(0)
  })

  it('swaps them', () => {
    const font = makeFont(ROWS)
    font.paint.left.value = { rgba: PURPLE }
    swapPaint(font)
    expect([buttonPaint(font, 'left'), buttonPaint(font, 'right')]).toEqual([0, { rgba: PURPLE }])
  })

  it('knows a color that the palette has already', () => {
    const font = makeFont(ROWS, COLORS, 3)
    font.paint.right.value = { rgba: GREEN }
    expect(buttonPaint(font, 'right')).toBe(2)
    font.paint.right.value = { rgba: PINK }
    expect(buttonPaint(font, 'right')).toEqual({ rgba: PINK })
  })

  it('picks the color of a pixel for either button, and an eraser from a transparent one', () => {
    const font = makeFont(ROWS)
    for (const button of ['left', 'right'] as const) {
      pickPaint(font, button, font, pixelColor(font, 0, 2, 1))
      expect(buttonPaint(font, button)).toBe(3)
      pickPaint(font, button, font, pixelColor(font, 0, 0, 1))
      expect(execUsePaint(font, button)).toEqual({ ink: 0, added: false })
    }
    expect(look(font)).toEqual(ROWS)
  })

  it('picks with Ctrl or Alt held, but not Ctrl+Shift, which erases', () => {
    const keys = { ctrlKey: false, shiftKey: false, altKey: false }
    expect(holdsEyedropper(keys, false)).toBe(false)
    expect(holdsEyedropper({ ...keys, shiftKey: true }, false)).toBe(false)
    expect(holdsEyedropper({ ...keys, ctrlKey: true }, false)).toBe(true)
    expect(holdsEyedropper({ ...keys, altKey: true }, false)).toBe(true)
    expect(holdsEyedropper({ ...keys, ctrlKey: true, shiftKey: true }, false)).toBe(false)
    expect(holdsEraser({ ...keys, metaKey: false, ctrlKey: true, shiftKey: true }, false)).toBe(true)
  })

  it('picks with Option on a Mac and erases with Command+Shift, leaving Ctrl as the right button', () => {
    const keys = { ctrlKey: false, metaKey: false, shiftKey: false, altKey: false }
    expect(holdsEyedropper({ ...keys, altKey: true }, true)).toBe(true)
    expect(holdsEyedropper({ ...keys, ctrlKey: true }, true)).toBe(false)
    const erasing = { ...keys, metaKey: true, shiftKey: true }
    expect(holdsEyedropper(erasing, true)).toBe(false)
    expect(holdsEraser(erasing, true)).toBe(true)
    expect(holdsEraser({ ...keys, ctrlKey: true, shiftKey: true }, true)).toBe(false)
  })

  it('adds a new color when it is painted, as part of the same undo step', () => {
    const font = makeFont(ROWS)
    font.paint.right.value = { rgba: PURPLE }
    expect(colorsOf(font)).toEqual([RED, GREEN, PINK])
    const { ink, added } = execUsePaint(font, 'right')
    expect([ink, added]).toEqual([4, true])
    beginPaintStroke(font, 0)
    setPixel(font, 0, 3, 0, true, ink)
    expect(commitPaintStroke(font)).toBe(true)
    font.undoHistory.join()
    expect(font.undoHistory.list().map(e => e.name)).toEqual(['Paint'])
    expect(execUsePaint(font, 'right')).toEqual({ ink: 4, added: false })
    undo(font)
    expect(look(font)).toEqual(ROWS)
    expect(colorsOf(font)).toEqual([RED, GREEN, PINK])
    expect(buttonPaint(font, 'right')).toEqual({ rgba: PURPLE })
    redo(font)
    expect(look(font)).toEqual(['1204', '0230', '0030'])
    expect(colorsOf(font)).toEqual([RED, GREEN, PINK, PURPLE])
    expect(buttonPaint(font, 'right')).toBe(4)
  })

  it('uses the nearest color of a full palette', () => {
    const font = makeFont(ROWS)
    execAddColors(font, Array.from({ length: 252 }, (_, i) => ({ rgba: i * 256 + 255 })))
    font.paint.left.value = { rgba: 0xfe0101ff }
    expect(execUsePaint(font, 'left')).toEqual({ ink: 1, added: false })
  })

  it('lists the latest colors first, and keeps track when the palette changes', () => {
    const font = makeFont(ROWS)
    expect(colorsByUse(font)).toEqual([1, 2, 3])
    noteColorUse(font, 2)
    noteColorUse(font, 3)
    noteColorUse(font, 0)
    expect(colorsByUse(font)).toEqual([3, 2, 1])
    // Both reds become one color
    execUseSwatches(font, { name: 'Two', colors: ['#00ff00', '#ff0000'] })
    expect(colorsByUse(font)).toEqual([1, 2])
    undo(font)
    expect(colorsByUse(font)).toEqual([3, 2, 1])
  })

  it('leaves the buttons alone when undoing an added color', () => {
    const font = makeFont(ROWS)
    execAddColors(font, [{ rgba: PURPLE }])
    font.paint.left.value = 3
    undo(font)
    expect(buttonPaint(font, 'left')).toBe(3)
  })
})

describe('the palette of a computer', () => {
  const tiny = { name: 'Tiny', colors: ['#000000', '#ff0000', '#00ff00', '#ffffff'] }

  it('changes the colors to the nearest it has, and offers the rest without adding them', () => {
    const font = makeFont(ROWS, [0xd01010ff, GREEN, PINK], 2)
    font.paint.left.value = 3
    execUseSwatches(font, tiny)
    expect(font.color.value!.swatches).toBe(tiny)
    expect(colorsOf(font)).toEqual([RED, GREEN])
    expect(look(font)).toEqual(['1200', '0210', '0010'])
    expect(textOf(font)).toEqual([2])
    expect(buttonPaint(font, 'left')).toBe(1)
    undo(font)
    expect(look(font)).toEqual(ROWS)
    expect(font.color.value!.swatches).toBeUndefined()
    redo(font)
    expect(font.color.value!.swatches).toBe(tiny)
  })

  it('snaps a mixed color to the nearest in it, or to the font\'s own', () => {
    const { value } = makeFont(ROWS, [0xc01010ff, GREEN, 0x00000080], 3).color
    expect(snapColor(value!, { rgba: 0xee0000ff })).toEqual({ rgba: 0xc01010ff })
    expect(snapColor({ ...value!, swatches: tiny }, { rgba: 0xee000090 })).toEqual({ rgba: RED })
    expect(snapColor(value!, { rgba: 0x000000ff })).not.toMatchObject({ text: true })
    expect(snapColor(makeFont(ROWS, [0xff], 1).color.value!, { rgba: RED })).toBeNull()
  })

  it('saves its colors, then any others the font has', () => {
    const color = { ...makeFont(ROWS, [RED, 0x12345680, 0xff], 3).color.value!, swatches: tiny }
    expect(paletteColors(color)).toEqual([...tiny.colors, '#123456'])
    expect(paletteColors({ ...color, swatches: undefined })).toEqual(['#ff0000', '#123456'])
  })

  it('stays when colors and glyphs change, until another is chosen', () => {
    const font = makeFont(ROWS, [RED, GREEN, 0xffffffff])
    execUseSwatches(font, tiny)
    expect(colorsOf(font)).toEqual([RED, GREEN, 0xffffffff])
    font.paint.left.value = { rgba: 0x000000ff }
    execUsePaint(font, 'left')
    execTransformGlyph(font, 0, rotateCWBytes, 'Rotate')
    expect(font.color.value!.swatches).toBe(tiny)
    const steps = font.undoHistory.list().length
    execUseSwatches(font, tiny)
    expect(font.undoHistory.list()).toHaveLength(steps)
    execUseSwatches(font, null)
    expect(font.color.value!.swatches).toBeUndefined()
    expect(colorsOf(font)).toEqual([RED, GREEN, 0xffffffff, 0x000000ff])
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
    font.paint.left.value = 3
    execTransformGlyph(font, 0, invertBytes, 'Invert')
    font.paint.left.value = 0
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
    font.paint.left.value = 2
    execFillSpecial(font, null)
    const { index } = specialGlyphs(font, 'zx').find(g => g.bitmap.some(b => b))!
    const used = () => new Set(font.color.value!.pixels.subarray(index * 64, (index + 1) * 64))
    expect(used()).toEqual(new Set([0, 2]))
    font.paint.left.value = 3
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
    color.paint.left.value = 3
    execPasteGlyph(color, 0, glyphToText(mono, 0))
    expect(look(color)).toEqual(['3300', '0330', '0030'])
    color.paint.left.value = 0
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
