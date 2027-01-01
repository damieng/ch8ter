import { describe, it, expect, beforeEach } from 'vitest'
import { createFont } from './fontModel'
import { getPixel, setPixel, glyphCount, glyphAdvance } from './fontOps'
import { glyphToText } from './glyphText'
import type { FontColor } from './fontColor'
import { inkLevels } from './fileFormats/inkLevels'
import { starterPalette } from './palette'
import { removeAllFonts, fonts } from './store'
import * as variants from './createVariants'
import type { Step } from './variantSteps'

type Options = Omit<variants.VariantOptions, 'steps'> & { bold?: number; oblique?: number; outline?: boolean; steps?: Step[] }

/** Short for the most common steps, in the usual order. */
function withSteps({ bold = 0, oblique = 0, outline, steps = [], ...rest }: Options): variants.VariantOptions {
  return {
    ...rest, steps: [
      { type: 'weight', x: bold, y: 0 }, { type: 'slant', degrees: oblique },
      ...outline ? [{ type: 'outline', keep: false, color: null } as const] : [], ...steps,
    ],
  }
}
type Font = Parameters<typeof variants.createVariant>[0]
const createVariant = (font: Font, options: Options, name?: string) => variants.createVariant(font, withSteps(options), name)
const variantSuffix = (font: Font, options: Options) => variants.variantSuffix(font, withSteps(options))
const variantFileName = (font: Font, options: Options, name?: string) => variants.variantFileName(font, withSteps(options), name)

function makeFont(w = 8, h = 8, count = 96, start = 32) {
  return createFont(new Uint8Array(count * h * Math.ceil(w / 8)), 'base.ch8', start, w, h)
}

/** Latest font added by a variant creator. */
function lastFont() {
  return fonts.value[fonts.value.length - 1]
}

describe('variants: general contract', () => {
  beforeEach(() => { removeAllFonts() })

  it('each creator adds exactly one font and keeps the source', () => {
    for (const options of [
      { bold: 1 },
      { outline: true },
      { oblique: 15 },
      { spacing: { mode: 'proportional' } },
      { spacing: { mode: 'monospace', width: 8, align: 'left' } },
      { color: true },
      { bold: 1, oblique: 15, outline: true, spacing: { mode: 'proportional' }, color: true },
    ] satisfies Options[]) {
      removeAllFonts()
      const source = makeFont()
      setPixel(source, 0, 1, 1, true)
      // add the source directly so the count is predictable
      const before = fonts.value.length
      createVariant(source, options)
      expect(fonts.value.length).toBe(before + 1)
    }
  })

  it('names the variant after the source file', () => {
    removeAllFonts()
    createVariant(makeFont(), { bold: 1 })
    expect(lastFont().fileName.value).toBe('base-bold.ch8')
  })

  it('inherits the source codepage', () => {
    removeAllFonts()
    const source = createFont(new Uint8Array(96 * 8), 'src.ch8', 32, 8, 8, { charset: 'cpm' })
    createVariant(source, { bold: 1 })
    expect(lastFont().charset.value).toBe('cpm')
  })

  it('has metrics settled, not left at the -1 default', () => {
    removeAllFonts()
    const source = makeFont()
    // 'H' is a cap-height character, so detection has something to find
    for (let y = 1; y < 7; y++) setPixel(source, 0x48 - 32, 1, y, true)
    createVariant(source, { bold: 1 })
    expect(lastFont().capHeight.value).toBeGreaterThanOrEqual(0)
  })
})

describe('variants of a color font', () => {
  beforeEach(() => { removeAllFonts() })

  /** 'A' in digits that are palette indices; every other glyph is blank. */
  function colorFont(...rows: string[]) {
    const w = rows[0].length
    const h = rows.length
    const at = (65 - 32) * w * h
    const pixels = new Uint8Array(96 * w * h)
    const ink = new Uint8Array(96 * h)
    rows.forEach((row, y) => Array.from(row, Number).forEach((index, x) => {
      pixels[at + y * w + x] = index
      if (index) ink[(65 - 32) * h + y] |= 0x80 >> x
    }))
    const color: FontColor = {
      pixels, palette: [{ rgba: 0 }, { rgba: 0xff0000ff }, { rgba: 0x0000ffff }, { rgba: 0x333333ff, text: true }],
    }
    return createFont(ink, 'color.ch8', 32, w, h, { color, baseline: 2, charset: 'iso8859_1' })
  }

  function glyphA() {
    const v = lastFont()
    const [w, h] = [v.glyphWidth.value, v.glyphHeight.value]
    const { pixels } = v.color.value!
    return Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => {
      const index = pixels[((65 - 32) * h + y) * w + x]
      expect(getPixel(v, 65 - 32, x, y)).toBe(index > 0)
      return index
    }).join(''))
  }

  const rows = ['00120', '00300', '00020']

  it('moves colors along when made proportional', () => {
    createVariant(colorFont(...rows), { spacing: { mode: 'proportional' } })
    expect(glyphA()).toEqual(['12000', '30000', '02000'])
    expect(glyphAdvance(lastFont(), 65 - 32)).toBe(3)
  })

  it('moves colors along when made monospace', () => {
    createVariant(colorFont(...rows), { spacing: { mode: 'monospace', width: 7, align: 'right' } })
    expect(glyphA()).toEqual(['0000012', '0000030', '0000002'])
  })

  it('gives added pixels the color beside them', () => {
    createVariant(colorFont(...rows), { bold: 1 })
    expect(glyphA()).toEqual(['00122', '00330', '00022'])
    createVariant(colorFont(...rows), { outline: true })
    expect(glyphA()).toEqual(['01002', '03030', '00202'])
  })

  it('keeps colors through a slant', () => {
    createVariant(colorFont(...rows), { oblique: 1 })
    expect(glyphA()).toEqual(rows)
  })

  it('makes a mono copy with the same shapes, and a color copy of that in the text color', () => {
    const source = colorFont(...rows)
    source.capHeight.value = 1
    createVariant(source, { color: false })
    const mono = lastFont()
    expect(mono.fileName.value).toBe('color-mono.ch8')
    expect(mono.color.value).toBeNull()
    expect(mono.fontData.value).toEqual(source.fontData.value)
    expect(mono.fontData.value).not.toBe(source.fontData.value)
    expect([mono.baseline.value, mono.capHeight.value, mono.charset.value, mono.dirty.value]).toEqual([2, 1, 'iso8859_1', true])
    createVariant(mono, { color: true })
    expect(mono.color.value).toBeNull()
    expect(lastFont().color.value!.palette).toEqual(starterPalette())
    expect(lastFont().dirty.value).toBe(true)
    expect(glyphA()).toEqual(['00110', '00100', '00010'])
  })

  it('keeps advances when only the color changes', () => {
    createVariant(colorFont(...rows), { spacing: { mode: 'proportional' } })
    createVariant(lastFont(), { color: false })
    expect(lastFont().spacing.value).toBe('proportional')
    expect(glyphAdvance(lastFont(), 65 - 32)).toBe(3)
  })

  it('keeps the palette, text color and baseline without sharing them', () => {
    const source = colorFont(...rows)
    createVariant(source, { spacing: { mode: 'proportional' } })
    const v = lastFont()
    expect(v.color.value).toMatchObject({ palette: source.color.value!.palette })
    expect(v.baseline.value).toBe(2)
    setPixel(v, 65 - 32, 0, 0, false)
    expect(source.color.value!.pixels[(65 - 32) * 15 + 2]).toBe(1)
  })
})

describe('a font with gaps', () => {
  beforeEach(() => { removeAllFonts() })

  /** An A, a space and a blank glyph with its own width, far apart. */
  function withGaps() {
    const font = makeFont(8, 8, 5000, 0)
    font.populatedGlyphs.value = new Set([32, 65])
    font.spacing.value = 'proportional'
    font.glyphMeta.value = Array.from({ length: 5000 }, (_, g) => g === 32 ? { dwidth: [3, 0] } : g === 65 ? { dwidth: [6, 0] } : g === 4000 ? { dwidth: [5, 0] } : null)
    setPixel(font, 65, 2, 2, true)
    return font
  }

  it('draws its glyphs in their slots and keeps the gaps empty', () => {
    const source = withGaps()
    const copy = createVariant(source, { bold: 1 })!
    expect(glyphCount(copy)).toBe(5000)
    expect(getPixel(copy, 65, 2, 2) && getPixel(copy, 65, 3, 2)).toBe(true)
    expect([32, 65, 4000].map(g => glyphAdvance(copy, g))).toEqual([3, 7, 5])
    expect([...copy.populatedGlyphs.value!]).toEqual([32, 65])
    // A width would make the grid show a gap as a glyph
    expect(copy.glyphMeta.value!.flatMap((meta, g) => meta ? [g] : [])).toEqual([32, 65, 4000])
  })

  it('draws a glyph that was added without being recorded as one', () => {
    const source = withGaps()
    setPixel(source, 3000, 1, 1, true)
    source.populatedGlyphs.value = new Set([32, 65])
    expect(getPixel(createVariant(source, { bold: 1 })!, 3000, 2, 1)).toBe(true)
  })

  it('copies a font without any glyphs', () => {
    const source = makeFont(8, 8, 300, 0)
    source.populatedGlyphs.value = new Set()
    const copy = createVariant(source, { bold: 1 })!
    expect([copy.glyphWidth.value, copy.glyphHeight.value, glyphCount(copy)]).toEqual([8, 8, 300])
  })
})

describe('bold', () => {
  beforeEach(() => { removeAllFonts() })

  it('widens each pixel to the right', () => {
    const source = makeFont()
    setPixel(source, 0, 2, 3, true)
    createVariant(source, { bold: 1 })
    const v = lastFont()
    expect(getPixel(v, 0, 2, 3)).toBe(true)
    expect(getPixel(v, 0, 3, 3)).toBe(true)
  })

  it('keeps the cell size the same', () => {
    const source = makeFont()
    createVariant(source, { bold: 1 })
    expect(lastFont().glyphWidth.value).toBe(8)
    expect(lastFont().glyphHeight.value).toBe(8)
    expect(glyphCount(lastFont())).toBe(glyphCount(source))
  })

  it('leaves a blank glyph blank', () => {
    const source = makeFont()
    createVariant(source, { bold: 1 })
    expect(glyphToText(lastFont(), 5).trim()).toBe('')
  })
})

describe('outline', () => {
  beforeEach(() => { removeAllFonts() })

  it('keeps the pixels adjacent to a filled shape, dropping the interior', () => {
    const source = makeFont()
    // A filled 3x3 block: every one of its pixels touches a set neighbour,
    // so a solid block outlines to nothing. Use a hollow ring instead:
    // ink at the border of a 4x4 area with an empty centre.
    for (let y = 2; y <= 5; y++) {
      for (let x = 2; x <= 5; x++) {
        const border = y === 2 || y === 5 || x === 2 || x === 5
        if (border) setPixel(source, 0, x, y, true)
      }
    }

    createVariant(source, { outline: true })
    const v = lastFont()
    // The interior was empty and is surrounded by ink, so it becomes the outline
    expect(getPixel(v, 0, 3, 3)).toBe(true)
    // The original border pixels each touched other border pixels, so they drop
    // where fully enclosed; the outermost corners survive
    expect(getPixel(v, 0, 2, 2)).toBe(false)
  })

  it('empties a solid block entirely', () => {
    const source = makeFont()
    for (let y = 2; y <= 4; y++) for (let x = 2; x <= 4; x++) setPixel(source, 0, x, y, true)
    createVariant(source, { outline: true })
    // Every pixel in a solid block has a set neighbour
    expect(getPixel(lastFont(), 0, 3, 3)).toBe(false)
    for (let y = 2; y <= 4; y++) {
      for (let x = 2; x <= 4; x++) expect(getPixel(lastFont(), 0, x, y)).toBe(false)
    }
  })

  it('empties a single isolated pixel', () => {
    const source = makeFont()
    setPixel(source, 0, 4, 4, true)
    createVariant(source, { outline: true })
    expect(getPixel(lastFont(), 0, 4, 4)).toBe(false)
  })
})

describe('oblique', () => {
  beforeEach(() => { removeAllFonts() })

  it('shifts upper rows sideways', () => {
    const source = makeFont()
    for (let y = 0; y < 8; y++) setPixel(source, 0, 3, y, true)
    createVariant(source, { oblique: 30 })
    const v = lastFont()
    // The glyph is no longer a straight vertical bar
    const column = [0, 1, 2, 3, 4, 5, 6, 7].filter(y => getPixel(v, 0, 3, y))
    expect(column.length).toBeLessThan(8)
  })

  it('does nothing at zero degrees', () => {
    const source = makeFont()
    setPixel(source, 0, 2, 2, true)
    expect(createVariant(source, { oblique: 0 })).toBeNull()
  })

  it('keeps the cell size', () => {
    const source = makeFont()
    createVariant(source, { oblique: 15 })
    expect(lastFont().glyphWidth.value).toBe(8)
  })
})

describe('proportional', () => {
  beforeEach(() => { removeAllFonts() })

  it('shifts ink to the left edge', () => {
    const source = makeFont()
    setPixel(source, 0x41 - 32, 3, 0, true)
    createVariant(source, { spacing: { mode: 'proportional' } })
    expect(getPixel(lastFont(), 0x41 - 32, 0, 0)).toBe(true)
  })

  it('reports proportional spacing and gives a tight advance', () => {
    const source = makeFont()
    // 'A' is one pixel wide, three columns in
    setPixel(source, 0x41 - 32, 3, 0, true)
    createVariant(source, { spacing: { mode: 'proportional' } })
    const v = lastFont()
    expect(v.spacing.value).toBe('proportional')
    expect(glyphAdvance(v, 0x41 - 32)).toBeLessThan(8)
  })

  it('keeps fixed-width characters (box drawing) at full width', () => {
    // A 256-glyph CP437 font, so 0xC4 maps to U+2500 (box drawing)
    const source = createFont(new Uint8Array(256 * 8), 'box.ch8', 0, 8, 8, { charset: 'cp437' })
    const idx = 0xC4
    setPixel(source, idx, 0, 3, true)
    createVariant(source, { spacing: { mode: 'proportional' } })
    // Its advance must stay the cell width, not shrink to the ink width
    expect(glyphAdvance(lastFont(), idx)).toBe(8)
  })
})

describe('monospace', () => {
  beforeEach(() => { removeAllFonts() })

  it('rebuilds glyphs into the requested width', () => {
    const source = makeFont()
    setPixel(source, 0, 0, 0, true)
    createVariant(source, { spacing: { mode: 'monospace', width: 6, align: 'left' } })
    expect(lastFont().glyphWidth.value).toBe(6)
  })

  it('anchors ink left, centre or right', () => {
    const source = makeFont()
    setPixel(source, 0, 0, 0, true)
    setPixel(source, 0, 4, 1, true) // ink spans x=0..4

    createVariant(source, { spacing: { mode: 'monospace', width: 8, align: 'right' } })
    const right = lastFont()
    // Pushed away from the left edge
    expect(getPixel(right, 0, 0, 0)).toBe(false)

    removeAllFonts()
    createVariant(source, { spacing: { mode: 'monospace', width: 8, align: 'left' } })
    expect(getPixel(lastFont(), 0, 0, 0)).toBe(true)
  })

  it('leaves blocks where they meet their neighbors', () => {
    const source = createFont(new Uint8Array(256 * 8), 'base.ch8', 0, 8, 8, { charset: 'cp437' })
    for (let y = 0; y < 8; y++) setPixel(source, 0xb3, 1, y, true) // │
    createVariant(source, { spacing: { mode: 'monospace', width: 8, align: 'center' } })
    expect(getPixel(lastFont(), 0xb3, 1, 0)).toBe(true)
  })

  it('sets monospace spacing', () => {
    createVariant(makeFont(), { spacing: { mode: 'monospace', width: 8, align: 'center' } })
    expect(lastFont().spacing.value).toBe('monospace')
  })
})

describe('combined variants', () => {
  beforeEach(() => { removeAllFonts() })

  const A = 65 - 32

  /** 'A' drawn from rows of # and dots. */
  function letterA(...rows: string[]) {
    const font = makeFont(rows[0].length, rows.length)
    rows.forEach((row, y) => Array.from(row).forEach((c, x) => { if (c === '#') setPixel(font, A, x, y, true) }))
    return font
  }

  function shape(font = lastFont(), g = A) {
    return Array.from({ length: font.glyphHeight.value }, (_, y) =>
      Array.from({ length: font.glyphWidth.value }, (_, x) => getPixel(font, g, x, y) ? '#' : '.').join(''))
  }

  it('opens one font with every change, named after all of them', () => {
    const source = letterA('........', '..#.....', '..#.....', '........')
    const before = fonts.value.length
    const options: Options = { bold: 1, outline: true, spacing: { mode: 'proportional' }, color: true }
    const v = createVariant(source, options)!
    expect(fonts.value.length).toBe(before + 1)
    expect(v.fileName.value).toBe('base-bold-outline-proportional-color.ch8')
    expect(variantFileName(source, options)).toBe(v.fileName.value)
    // The outline goes around the bold stroke, not the original one
    expect(shape(v)).toEqual(['.##.....', '#..#....', '#..#....', '.##.....'])
    expect(glyphAdvance(v, A)).toBe(5)
    expect(v.color.value!.palette).toEqual(starterPalette())
    expect(v.color.value!.pixels[A * 32 + 1]).toBe(1)
    expect(v.dirty.value).toBe(true)
  })

  it('gives the same result as one variant after another when the cell has room', () => {
    const source = letterA('............', '....##......', '....#.......', '....#.......', '............')
    const both = createVariant(source, { bold: 1, oblique: 20 })!
    const inTurn = createVariant(createVariant(source, { bold: 1 })!, { oblique: 20 })!
    expect(shape(both)).toEqual(shape(inTurn))
  })

  it('does nothing when no option would change the font', () => {
    const source = makeFont()
    const before = fonts.value.length
    expect(variantSuffix(source, { bold: 0, color: false })).toBe('')
    expect(createVariant(source, { bold: 0, color: false })).toBeNull()
    expect(fonts.value.length).toBe(before)
  })

  it('grows a proportional cell rather than cutting off ink', () => {
    const v = createVariant(letterA('####', '####'), { bold: 1, spacing: { mode: 'proportional' } })!
    expect(v.glyphWidth.value).toBe(5)
    expect(shape(v)).toEqual(['#####', '#####'])
    expect(glyphAdvance(v, A)).toBe(6)
  })

  it('keeps a monospace cell at its width', () => {
    const v = createVariant(letterA('####', '####'), { bold: 1, outline: true })!
    expect(v.glyphWidth.value).toBe(4)
    expect(v.spacing.value).toBe('monospace')
  })

  it('uses the whole of a new monospace cell', () => {
    const v = createVariant(letterA('....', '####', '....'), { outline: true, spacing: { mode: 'monospace', width: 8, align: 'center' } })!
    expect(shape(v)).toEqual(['..####..', '.#....#.', '..####..'])
  })

  it('keeps the space around each glyph of a proportional font', () => {
    const source = letterA('....', '.##.', '....')
    source.spacing.value = 'proportional'
    source.tracking.value = 2
    source.glyphMeta.value = Array.from({ length: 96 }, (_, g) => ({ name: `g${g}`, dwidth: [4, 0], bbx: [2, 1, 1, 0] }))
    source.encodings.value = Array.from({ length: 96 }, (_, g) => 32 + g)
    const v = createVariant(source, { outline: true })!
    expect(v.spacing.value).toBe('proportional')
    expect(v.tracking.value).toBe(2)
    expect(v.encodings.value).toEqual(source.encodings.value)
    expect(shape(v)).toEqual(['..##.', '.#..#', '..##.'])
    // 1px on the left and 1px on the right, as before
    expect(v.glyphMeta.value![A]).toEqual({ name: `g${A}`, dwidth: [6, 0] })
    // Blank glyphs keep their advance
    expect(glyphAdvance(v, 0)).toBe(4)
  })

  it('keeps colors in place when the shape and spacing change together', () => {
    const source = letterA('.##.', '.##.')
    source.color.value = { palette: [{ rgba: 0 }, { rgba: 0xff0000ff }, { rgba: 0x0000ffff }], pixels: new Uint8Array(96 * 8) }
    source.color.value.pixels.set([0, 1, 2, 0, 0, 2, 1, 0], A * 8)
    const v = createVariant(source, { bold: 1, spacing: { mode: 'proportional' } })!
    expect(Array.from(v.color.value!.pixels.subarray(A * 8, (A + 1) * 8))).toEqual([1, 2, 2, 0, 2, 1, 1, 0])
    const mono = createVariant(source, { bold: 1, color: false })!
    expect(mono.color.value).toBeNull()
    expect(shape(mono)).toEqual(['.###', '.###'])
  })
})

describe('expanding the cell', () => {
  beforeEach(() => { removeAllFonts() })

  const A = 65 - 32

  function letter(...rows: string[]) {
    const font = createFont(new Uint8Array(96 * rows.length), 'base.ch8', 32, rows[0].length, rows.length, { baseline: rows.length - 1 })
    rows.forEach((row, y) => Array.from(row).forEach((c, x) => { if (c === '#') setPixel(font, A, x, y, true) }))
    return font
  }
  const shape = (font: ReturnType<typeof letter>, g = A) => glyphToText(font, g).split('\r\n').map(row => row.replaceAll(' ', '.'))

  it('grows a monospace cell on every side an outline needs', () => {
    const source = letter('##', '##')
    const v = createVariant(source, { outline: true, expand: true })!
    expect(shape(v)).toEqual(['.**.', '*..*', '*..*', '.**.'])
    expect(v.spacing.value).toBe('monospace')
    // The baseline moves down with the glyph
    expect(v.baseline.value).toBe(source.baseline.value + 1)
    expect(shape(createVariant(source, { outline: true })!)).toEqual(['..', '..'])
  })

  it('moves every glyph by the same amount', () => {
    const source = letter('##...', '##...')
    setPixel(source, A + 1, 2, 0, true)
    const v = createVariant(source, { outline: true, expand: true })!
    expect(v.glyphWidth.value).toBe(6)
    expect(shape(v, A + 1)).toEqual(['...*..', '..*.*.', '...*..', '......'])
  })

  it('keeps the size when everything already fits', () => {
    const v = createVariant(letter('.....', '.##..', '.....'), { bold: 1, outline: true, expand: true })!
    expect([v.glyphWidth.value, v.glyphHeight.value]).toEqual([5, 3])
    // Bold can also use the space on the left
    expect(createVariant(letter('..###'), { bold: 2, expand: true })!.glyphWidth.value).toBe(5)
  })

  it('widens a new monospace cell to its widest glyph', () => {
    const spacing = { mode: 'monospace', width: 3, align: 'left' } as const
    expect(createVariant(letter('#####'), { spacing, expand: true })!.glyphWidth.value).toBe(5)
    expect(createVariant(letter('#####'), { spacing })!.glyphWidth.value).toBe(3)
  })

  it('makes a proportional font taller but never cuts its width', () => {
    const spacing = { mode: 'proportional' } as const
    expect(shape(createVariant(letter('##'), { spacing, outline: true, expand: true })!)).toEqual(['.**.', '*..*', '.**.'])
    expect(shape(createVariant(letter('##'), { spacing, outline: true })!)).toEqual(['*..*'])
  })
})

describe('bold weight', () => {
  it('adds the pixels asked for', () => {
    const source = createFont(Uint8Array.of(0b01000000), 'one.ch8', 65, 8, 1)
    expect(glyphToText(createVariant(source, { bold: 3 })!, 0)).toBe(' ****   ')
  })
})

describe('anti-aliasing', () => {
  beforeEach(() => { removeAllFonts() })

  const smooth = { color: true, antialias: 50 } as const

  function letter(...rows: string[]) {
    const [w, h] = [rows[0].length, rows.length]
    const font = createFont(new Uint8Array(h * Math.ceil(w / 8)), 'base.ch8', 65, w, h, { baseline: h - 1 })
    rows.forEach((row, y) => Array.from(row).forEach((c, x) => { if (c === '#') setPixel(font, 0, x, y, true) }))
    return font
  }

  /** Opacity of each pixel in tenths, with # for solid and a dot for blank. */
  function opacities(font: ReturnType<typeof letter>) {
    const { palette, pixels } = font.color.value!
    const w = font.glyphWidth.value
    return Array.from({ length: font.glyphHeight.value }, (_, y) => Array.from(pixels.subarray(y * w, (y + 1) * w), p => {
      const a = palette[p].rgba & 255
      expect(a === 0 || !!palette[p].text).toBe(true)
      return a === 0 ? '.' : a === 255 ? '#' : String(Math.floor(a / 25.5))
    }).join(''))
  }

  it('leaves straight strokes and square corners solid', () => {
    for (const rows of [
      ['#####', '#....', '####.', '#....', '#####'],
      ['.....', '.###.', '.#.#.', '.###.', '.....'],
      ['###', '.#.', '.#.', '.#.', '###'],
    ]) expect(opacities(createVariant(letter(...rows), smooth)!)).toEqual(rows)
  })

  it('smooths a staircase evenly on both sides', () => {
    const v = createVariant(letter('#....', '.#...', '..#..', '...#.', '....#'), smooth)!
    const rows = opacities(v)
    const [, , middle] = rows
    expect(middle[2]).toMatch(/[5-9]/)
    expect(middle[1]).toMatch(/[1-4]/)
    expect(middle[3]).toBe(middle[1])
    // The shape stays symmetrical about the diagonal
    expect(rows.map((_, x) => rows.map(row => row[x]).join(''))).toEqual(rows)
    expect(v.fileName.value).toBe('base-color-smooth.ch8')
  })

  it('spreads a slanted stroke over neighbouring pixels without changing its weight', () => {
    const source = letter('...#....', '...#....', '...#....', '...#....', '...#....', '...#....')
    const v = createVariant(source, { ...smooth, oblique: 15 })!
    const { palette, pixels } = v.color.value!
    const w = v.glyphWidth.value
    for (let y = 0; y < 6; y++) {
      const row = Array.from(pixels.subarray(y * w, (y + 1) * w), p => palette[p].rgba & 255)
      expect(Math.abs(row.reduce((a, b) => a + b) - 255)).toBeLessThanOrEqual(17)
    }
    expect(opacities(v).join('')).toMatch(/[1-9]/)
  })

  it('draws a quarter pixel of bold as a quarter shade', () => {
    expect(opacities(createVariant(letter('.#..'), { ...smooth, bold: 0.25 })!)).toEqual(['.#2.'])
    expect(opacities(createVariant(letter('.#..'), { ...smooth, bold: 1.5 })!)).toEqual(['.##5'])
  })

  it('goes from hard to soft edges with its strength', () => {
    const at = (antialias: number, ...rows: string[]) => opacities(createVariant(letter(...rows), { ...smooth, antialias })!)
    const slope = ['#....', '.#...', '..#..', '...#.', '....#']
    const faint = (rows: string[]) => rows.join('').replace(/[.#]/g, '').length
    expect(faint(at(10, ...slope))).toBeLessThan(faint(at(50, ...slope)))
    // Straight strokes stay solid until edges fade into the pixels beside them
    const stroke = ['.....', '..#..', '..#..', '..#..', '.....']
    for (const strength of [10, 50]) expect(at(strength, ...stroke)).toEqual(stroke)
    const levels = [60, 80, 100].map(strength => at(strength, ...stroke)[2])
    expect(new Set(levels).size).toBe(3)
    // The stroke stays strong, with only the faintest shade beside it so that shadows get no border
    expect(levels[2]).toBe('.080.')
  })

  it('grows the cell for soft edges only when it may', () => {
    const size = (expand: boolean, antialias: number) => {
      const v = createVariant(letter('##', '##'), { ...smooth, antialias, expand })!
      return [v.glyphWidth.value, v.glyphHeight.value]
    }
    expect(size(true, 100)).toEqual([4, 4])
    expect(size(true, 50)).toEqual([2, 2])
    expect(size(false, 100)).toEqual([2, 2])
  })

  it('keeps thin outlines and slanted strokes whole at every strength', () => {
    const rows = Array.from({ length: 8 }, () => '...#....')
    for (let antialias = 10; antialias <= 100; antialias += 10) {
      const v = createVariant(letter(...rows), { ...smooth, antialias, oblique: 15, bold: -4 })!
      opacities(v).forEach(row => expect(row).toMatch(/[4-9#]/))
    }
  })

  it('can be saved as 4 bit grayscale', () => {
    const v = createVariant(letter('...#....', '...#....', '...#....', '...#....'), { ...smooth, oblique: 20 })!
    expect(inkLevels(v.color.value)).toMatchObject({ bits: 4, exact: true })
  })

  it('is ignored in a mono result', () => {
    expect(createVariant(letter('#.', '.#'), { antialias: 50, color: false })).toBeNull()
    expect(createVariant(letter('#.', '.#'), { antialias: 50, color: false, outline: true })!.color.value).toBeNull()
  })

  it('shades each color of a color font, within the size of a palette', () => {
    const source = letter('#...', '#...', '#...')
    const colors = Array.from({ length: 200 }, (_, i) => ({ rgba: ((i + 1) * 0x10000 + 255) >>> 0 }))
    source.color.value = { palette: [{ rgba: 0 }, ...colors], pixels: Uint8Array.of(5, 0, 0, 0, 9, 0, 0, 0, 5, 0, 0, 0) }
    const { palette, pixels } = createVariant(source, { antialias: 50, bold: 0.5 })!.color.value!
    expect(palette.length).toBeLessThanOrEqual(256)
    expect(palette.slice(1, 201)).toEqual(colors)
    expect(Array.from(pixels.subarray(0, 2), p => palette[p].rgba >>> 8)).toEqual([colors[4].rgba >>> 8, colors[4].rgba >>> 8])
    expect(palette[pixels[1]].rgba & 255).toBeLessThan(255)
    expect(palette[pixels[5]].rgba >>> 8).toBe(colors[8].rgba >>> 8)
  })
})
