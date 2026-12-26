import { beforeEach, describe, expect, it } from 'vitest'
import { bpr, getBit, setBit } from './bitUtils'
import { drawGlyphToCtx } from './drawGlyph'
import { execFillSpecial } from './fillSpecial'
import {
  type FontColor, cssColor, entryStyle, indexBits, packIndices, paletteStyles, rgbaFromHex, unpackIndices,
} from './fontColor'
import {
  centerHorizontalBytes, flipXBytes, flipYBytes, invertBytes, rotateCCWBytes, rotateCWBytes,
  shiftDown, shiftLeft, shiftRight, shiftUp,
} from './glyphTransforms'
import { fontFromStored, toStoredFonts, parseWorkspaceFile } from './persistence'
import {
  type FontInstance, createFont, exportWorkspace, fonts, fontToConversionData, importWorkspace,
  markDirty, removeAllFonts, addFont, resizeFont, saveFont, setPixel, switchCharset,
} from './store'
import {
  beginPaintStroke, commitPaintStroke, execClearGlyph, execClearSelection, execCopyRange, execDeleteSelection,
  execPasteGlyph, execTransformGlyph, execTransformSelection, redo, undo,
} from './undoHistory'
import { execAddPalette, execPaletteBackground, execRecolor, execRemovePalette } from './palette'

const palette = [{ rgba: 0 }, { rgba: 0x112233ff }, { rgba: 0xff0000ff }, { rgba: 0x00ff0080, name: 'glass' }]

const withText = (index?: number) => palette.map((c, i) => i === index ? { ...c, text: true } : c)

/** Rows of digits: 0 is blank, anything else is that palette entry. */
function colorFont(glyphs: string[][], start = 32, textColor?: number): FontInstance {
  const w = glyphs[0][0].length
  const h = glyphs[0].length
  const stride = bpr(w)
  const data = new Uint8Array(glyphs.length * h * stride)
  const digits = glyphs.flat().join('')
  const pixels = Uint8Array.from(digits, Number)
  pixels.forEach((p, i) => { if (p) setBit(data, Math.floor(i / w) * stride, i % w) })
  return createFont(data, 'c.ch8', start, w, h, { color: { pixels, palette: withText(textColor) }, charset: 'zx' })
}

function rows(font: FontInstance, glyph: number): string[] {
  const w = font.glyphWidth.value
  const h = font.glyphHeight.value
  return Array.from({ length: h }, (_, y) =>
    font.color.value!.pixels.slice((glyph * h + y) * w, (glyph * h + y + 1) * w).join(''))
}

function expectInStep(font: FontInstance) {
  const w = font.glyphWidth.value
  const data = font.fontData.value
  const { pixels, palette } = font.color.value!
  const stride = bpr(w)
  expect(pixels.length).toBe(data.length / stride * w)
  pixels.forEach((p, i) => {
    expect(p > 0).toBe(getBit(data, Math.floor(i / w) * stride, i % w))
    expect(p).toBeLessThan(palette.length)
  })
}

const A = ['1200', '0230', '0030']
const B = ['0000', '0220', '0000']
const BLANK = ['0000', '0000', '0000']

describe('color stays in step with the ink', () => {
  const transforms = {
    flipXBytes, flipYBytes, invertBytes, rotateCWBytes, rotateCCWBytes,
    shiftUp, shiftDown, shiftLeft, shiftRight, centerHorizontalBytes,
  }
  const paste = ['*  *', ' ** ', '    '].join('\n')
  const edits: Record<string, (f: FontInstance) => void> = {
    ...Object.fromEntries(Object.entries(transforms).flatMap(([name, t]) => [
      [name, (f: FontInstance) => execTransformGlyph(f, 0, t, name)],
      [`${name} on a selection`, (f: FontInstance) => execTransformSelection(f, t, name)],
    ])),
    clear: f => execClearGlyph(f, 0),
    'clear selection': execClearSelection,
    'delete selection': execDeleteSelection,
    paste: f => execPasteGlyph(f, 0, paste),
    'copy range': f => execCopyRange(f, 32, 32, 34, 'Copy'),
    'larger cell': f => resizeFont(f, 11, 5, 'center', 'bottom'),
    'smaller cell': f => resizeFont(f, 2, 2, 'right', 'top'),
    paint: f => {
      beginPaintStroke(f, 0)
      setPixel(f, 0, 0, 0, false)
      setPixel(f, 0, 3, 0, true)
      commitPaintStroke(f)
    },
  }

  it.each(Object.entries(edits))('%s', (_, edit) => {
    const f = colorFont([A, B, BLANK])
    f.selectedGlyphs.value = new Set([0, 1])
    const before = [0, 1, 2].map(g => rows(f, g))
    edit(f)
    expectInStep(f)
    const after = [0, 1, 2].map(g => rows(f, g))
    expect(after).not.toEqual(before)
    expect(f.dirty.value).toBe(true)

    undo(f)
    expectInStep(f)
    expect([0, 1, 2].map(g => rows(f, g))).toEqual(before)
    expect(f.dirty.value).toBe(false)

    redo(f)
    expect([0, 1, 2].map(g => rows(f, g))).toEqual(after)
  })

  it('moves each color with its pixels', () => {
    const f = colorFont([A])
    execTransformGlyph(f, 0, flipXBytes, 'Flip X')
    expect(rows(f, 0)).toEqual(['0021', '0320', '0300'])
  })

  it('centers the glyph as a whole, not color by color', () => {
    const f = colorFont([['120000', '003000']])
    execTransformGlyph(f, 0, centerHorizontalBytes, 'Center H')
    expect(rows(f, 0)).toEqual(['001200', '000030'])
  })

  it('gets every color back after four rotations that had to clip', () => {
    const f = colorFont([A])
    for (let i = 0; i < 4; i++) execTransformGlyph(f, 0, rotateCWBytes, 'Rotate CW')
    expect(rows(f, 0)).toEqual(A)
    undo(f)
    execTransformGlyph(f, 0, rotateCWBytes, 'Rotate CW')
    expect(rows(f, 0)).toEqual(A)
  })

  it('keeps the color of ink that is drawn over', () => {
    const f = colorFont([A])
    setPixel(f, 0, 1, 0, true)
    setPixel(f, 0, 2, 0, true)
    setPixel(f, 0, 3, 0, true, 3)
    expect(rows(f, 0)[0]).toBe('1213')
  })

  it('notices a change of color where the ink stays the same', () => {
    const f = colorFont([['12']])
    execTransformGlyph(f, 0, flipXBytes, 'Flip X')
    expect(rows(f, 0)).toEqual(['21'])
    expect(f.dirty.value).toBe(true)
    saveFont(f)
    expect(f.dirty.value).toBe(false)
  })

  it('does not let later edits change what undo restores after a resize', () => {
    const f = colorFont([A])
    resizeFont(f, 5, 3, 'left', 'top')
    setPixel(f, 0, 0, 0, false)
    undo(f)
    redo(f)
    expect(rows(f, 0)[0]).toBe('12000')
  })

  it('fills special characters', () => {
    const eight = Array(8).fill('00000000')
    const f = colorFont(Array(96).fill(eight))
    execFillSpecial(f, null)
    expect(f.color.value!.pixels.some(p => p === 1)).toBe(true)
    expectInStep(f)
  })

  it('follows characters to a new codepage', () => {
    const f = colorFont(Array.from({ length: 96 }, (_, i) => i === 0x60 - 32 ? A : i === 0x41 - 32 ? B : BLANK))
    switchCharset(f, 'amiga')
    expectInStep(f)
    expect(rows(f, 0xa3 - f.startChar.value)).toEqual(A) // £
    expect(rows(f, 0x41 - f.startChar.value)).toEqual(B)
  })

  it('settles data that disagrees when a font is made', () => {
    const f = createFont(new Uint8Array([0b11100000]), 'x', 32, 4, 1, {
      color: { pixels: Uint8Array.from([0, 9, 2, 2]), palette },
    })
    expect(rows(f, 0)).toEqual(['1120'])
  })

  it('leaves mono fonts mono', () => {
    const f = createFont(new Uint8Array([0x80]), 'x', 32, 4, 1)
    execTransformGlyph(f, 0, flipXBytes, 'Flip X')
    expect(f.color.value).toBeNull()
    expect(fontToConversionData(f).color).toBeUndefined()
  })
})

describe('storing color', () => {
  beforeEach(() => { localStorage.clear(); removeAllFonts() })

  it.each([1, 2, 4, 8] as const)('packs %i-bit indices', bits => {
    const pixels = Uint8Array.from({ length: 21 }, (_, i) => (i * 7) % (1 << bits))
    expect(unpackIndices(packIndices(pixels, bits), bits, 21)).toEqual(pixels)
  })

  it('uses the fewest bits that hold the palette', () => {
    expect([2, 3, 4, 5, 16, 17, 256].map(indexBits)).toEqual([1, 2, 2, 4, 4, 8, 8])
  })

  it('restores color and unsaved changes', () => {
    const f = colorFont([A, B], 32, 2)
    execTransformGlyph(f, 0, flipYBytes, 'Flip Y')
    const g = fontFromStored(JSON.parse(JSON.stringify(toStoredFonts([f])[0])))
    expect(g.color.value).toEqual(f.color.value)
    expect(g.dirty.value).toBe(true)
    execTransformGlyph(g, 0, flipYBytes, 'Flip Y')
    expect(g.dirty.value).toBe(false)
  })

  it('restores every palette, and what was saved before they changed', () => {
    const f = colorFont([A])
    execAddPalette(f)
    execRecolor(f, 1, 0x0000ffff)
    execPaletteBackground(f, 'dark', true)
    const stored = JSON.parse(JSON.stringify(toStoredFonts([f])[0]))
    const g = fontFromStored(stored)
    expect(g.color.value).toEqual(f.color.value)
    expect(g.dirty.value).toBe(true)
    execRemovePalette(g)
    expect(g.dirty.value).toBe(false)
    // Builds that don't know about the others show the one in use
    expect(stored.color.palette[1].rgba).toBe(0x0000ffff)
    stored.color.at = 7
    expect(fontFromStored(stored).color.value).toEqual({ pixels: f.color.value!.pixels, palette: f.color.value!.palette })
  })

  it('opens fonts stored when only one color could follow the text, and it was always solid', () => {
    const stored = JSON.parse(JSON.stringify(toStoredFonts([colorFont([A])])[0]))
    stored.color.textColor = 3
    expect(fontFromStored(stored).color.value!.palette).toEqual([...palette.slice(0, 3), { rgba: 0x00ff00ff, name: 'glass', text: true }])
  })

  it('notices that a color now follows the text', () => {
    const f = colorFont([A])
    f.color.value = { ...f.color.value!, palette: withText(1) }
    markDirty(f)
    expect(f.dirty.value).toBe(true)
  })

  it('compares with the size the font was saved at', () => {
    const f = colorFont([A, B])
    resizeFont(f, 9, 4, 'left', 'top')
    const g = fontFromStored(JSON.parse(JSON.stringify(toStoredFonts([f])[0])))
    expect(g.savedColor.value).toEqual(f.savedColor.value)
    expect(g.color.value).toEqual(f.color.value)
  })

  it('remembers that color itself is the unsaved change', () => {
    const f = colorFont([A])
    f.savedColor.value = null
    markDirty(f)
    const g = fontFromStored(JSON.parse(JSON.stringify(toStoredFonts([f])[0])))
    expect(g.savedColor.value).toBeNull()
    markDirty(g)
    expect(g.dirty.value).toBe(true)
  })

  it('goes through a workspace file that older builds can still read', () => {
    addFont(colorFont([A, B]))
    const json = exportWorkspace()
    expect(parseWorkspaceFile(json).version).toBe(1)
    importWorkspace(json)
    expect(rows(fonts.value[0], 0)).toEqual(A)
  })

  it('autosaves an edit that only changes color', () => {
    const f = colorFont([['12']])
    addFont(f)
    const before = localStorage.getItem('ch8ter-fonts')
    execTransformGlyph(f, 0, flipXBytes, 'Flip X')
    expect(localStorage.getItem('ch8ter-fonts')).not.toBe(before)
  })

  it.each([
    ['no palette', { pixels: '' }],
    ['only the transparent entry', { pixels: '', palette: [{ rgba: 0 }] }],
  ])('opens a file with %s as mono', (_, color) => {
    const stored = { ...toStoredFonts([colorFont([A])])[0], color: color as never }
    expect(fontFromStored(stored).color.value).toBeNull()
  })
})

describe('drawing color', () => {
  function draw(color: FontColor | null, foreground = '#123456') {
    const fills: string[] = []
    const alphas: number[] = []
    const ctx = { fillStyle: foreground, globalAlpha: 0.5, fillRect() { fills.push(this.fillStyle); alphas.push(this.globalAlpha) } }
    const f = colorFont([BLANK, ['1230', '3210', '0001']])
    drawGlyphToCtx(ctx as unknown as CanvasRenderingContext2D, f.fontData.value, 3, 4, 3, 1, 0, 0, 1, 1,
      color && { ...f.color.value!, ...color, pixels: f.color.value!.pixels })
    expect(ctx.globalAlpha).toBe(0.5)
    return { fills, after: ctx.fillStyle, alphas }
  }
  const color = { pixels: new Uint8Array(), palette }

  it('uses the palette and puts the foreground back', () => {
    expect(draw(color)).toMatchObject({
      fills: ['#112233ff', '#ff0000ff', '#00ff0080', '#00ff0080', '#ff0000ff', '#112233ff', '#112233ff'],
      after: '#123456',
    })
  })

  it('draws the text color entry in the foreground', () => {
    const solid = draw({ ...color, palette: withText(1) })
    expect(solid.fills).toEqual(['#123456', '#ff0000ff', '#00ff0080', '#00ff0080', '#ff0000ff', '#123456', '#123456'])
    expect(solid.alphas).toEqual(Array(7).fill(0.5))
  })

  it('draws shades of the text color at their own opacity, on top of the canvas\'s', () => {
    const { fills, alphas } = draw({ ...color, palette: withText(3) })
    expect(fills.slice(1, 5)).toEqual(['#ff0000ff', '#123456', '#123456', '#ff0000ff'])
    const half = 0.5 * 128 / 255
    expect(alphas).toEqual([0.5, 0.5, half, half, 0.5, 0.5, 0.5])
  })

  it('draws mono glyphs in the foreground', () => {
    expect(draw(null).fills).toEqual(Array(7).fill('#123456'))
  })

  it('converts between CSS and stored colors', () => {
    expect(cssColor(rgbaFromHex('#ff8001'))).toBe('#ff8001ff')
    expect(cssColor(0x00000080)).toBe('#00000080')
    expect(paletteStyles({ ...color, palette: withText(2) })).toEqual(['#00000000', '#112233ff', null, '#00ff0080'])
    expect(withText(3).map(c => entryStyle(c, '#1e293b'))).toEqual(['#00000000', '#112233ff', '#ff0000ff', '#1e293b80'])
  })
})
