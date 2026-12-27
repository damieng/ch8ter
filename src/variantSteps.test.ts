import { beforeEach, describe, expect, it } from 'vitest'
import { createVariant, renderVariant, variantFileName, variantSuffix, type VariantOptions } from './createVariants'
import { rgbaFromHex } from './fontColor'
import { createFont } from './fontModel'
import { setPixel } from './fontOps'
import { removeAllFonts } from './store'
import { type Step, activeSteps, describeStep, missingPart, usesColor } from './variantSteps'

const RED = '#ff0000', BLUE = '#0000ff', GREEN = '#00ff00'

/** A font with the picture as its letter A, in an 8×8 cell unless a size is given. */
function fontOf(picture: string[], w = 8, h = 8) {
  const font = createFont(new Uint8Array(96 * h * Math.ceil(w / 8)), 'base.ch8', 32, w, h)
  picture.forEach((row, y) => Array.from(row, (c, x) => { if (c !== '.') setPixel(font, 33, x, y, true) }))
  return font
}

const NAMES = new Map([[rgbaFromHex(RED), 'r'], [rgbaFromHex(BLUE), 'b'], [rgbaFromHex(GREEN), 'g']])

/** Draws the A: # for text color, a letter for each named color. Trailing blank rows are left out. */
function drawn(font: ReturnType<typeof fontOf>, options: VariantOptions) {
  const { glyphs: [{ px, w, h }], palette } = renderVariant(font, options, [33])
  const rows = Array.from({ length: h }, (_, y) => Array.from(px.subarray(y * w, (y + 1) * w), p =>
    !p ? '.' : !palette || palette[p].text ? '#' : NAMES.get(palette[p].rgba) ?? '?').join(''))
  while (rows.length && /^\.*$/.test(rows[rows.length - 1])) rows.pop()
  return rows
}

describe('weight', () => {
  it('adds across to the right and up from the baseline', () => {
    const font = fontOf(['....', '.#..', '.#..'], 4, 4)
    expect(drawn(font, { steps: [{ type: 'weight', x: 1, y: 0 }] })).toEqual(['....', '.##.', '.##.'])
    expect(drawn(font, { steps: [{ type: 'weight', x: 0, y: 1 }] })).toEqual(['.#..', '.#..', '.#..'])
  })

  it('thins strokes but never erases one', () => {
    const font = fontOf(['####', '#..#', '####', '####'], 4, 4)
    expect(drawn(font, { steps: [{ type: 'weight', x: -1, y: 0 }] })).toEqual(['###.', '#..#', '###.', '###.'])
    expect(drawn(fontOf(['####', '####', '....', '####'], 4, 4), { steps: [{ type: 'weight', x: 0, y: -4 }] }))
      .toEqual(['....', '####', '....', '####'])
  })
})

describe('outline and shadow', () => {
  it('keeps the letter inside a colored outline', () => {
    expect(drawn(fontOf(['....', '.#..'], 4, 4), { steps: [{ type: 'outline', keep: true, color: RED }] }))
      .toEqual(['.r..', 'r#r.', '.r..'])
  })

  it('puts a shadow behind, as a copy or solid up to the shape', () => {
    const font = fontOf(['#...'], 4, 4)
    const shadow = (solid: boolean): Step => ({ type: 'shadow', x: 2, y: 2, solid, color: BLUE })
    expect(drawn(font, { steps: [shadow(false)] })).toEqual(['#...', '....', '..b.'])
    expect(drawn(font, { steps: [shadow(true)] })).toEqual(['#...', '.b..', '..b.'])
  })

  it('draws in the order of the steps', () => {
    const font = fontOf(['.....', '.#...'], 5, 5)
    const outline: Step = { type: 'outline', keep: true, color: RED }
    const shadow: Step = { type: 'shadow', x: 1, y: 1, solid: false, color: BLUE }
    expect(drawn(font, { steps: [outline, shadow] })).toEqual(['.r...', 'r#r..', '.rbb.', '..b..'])
    expect(drawn(font, { steps: [shadow, outline] })).toEqual(['.r...', 'r#r..', '.rbr.', '..r..'])
  })

  it('expands the cell for everything the steps add', () => {
    const font = fontOf(['##', '##'], 2, 2)
    const { width, height, baseline } = renderVariant(font, {
      expand: true, steps: [{ type: 'outline', keep: true, color: RED }, { type: 'shadow', x: 2, y: 1, solid: true, color: BLUE }],
    }, [33])
    expect([width, height]).toEqual([6, 5])
    expect(baseline).toBe(font.baseline.value + 1)
  })
})

describe('gradient', () => {
  const steps = (part: 'letter' | 'outline', span: 'capitals' | 'glyph' = 'glyph'): Step[] => [
    { type: 'outline', keep: true, color: GREEN },
    { type: 'gradient', part, from: RED, to: BLUE, bands: 2, span },
  ]

  it('fills one part from top to bottom and leaves the others', () => {
    const font = fontOf(['....', '.#..', '.#..'], 4, 4)
    expect(drawn(font, { steps: steps('letter') })).toEqual(['.g..', 'grg.', 'gbg.', '.g..'])
    expect(drawn(font, { steps: steps('outline') })).toEqual(['.r..', 'r#r.', 'b#b.', '.b..'])
  })

  it('lines up between glyphs when spread over capitals', () => {
    const font = fontOf(['....', '....', '.#..', '.#..'], 4, 6)
    font.baseline.value = 4
    font.capHeight.value = 4
    expect(drawn(font, { steps: steps('letter', 'capitals') })).toEqual(['....', '.g..', 'gbg.', 'gbg.', '.g..'])
  })

  it('leaves a mono result alone', () => {
    const options: VariantOptions = { color: false, steps: [{ type: 'gradient', part: 'letter', from: RED, to: BLUE, bands: 2, span: 'glyph' }] }
    expect(variantSuffix(fontOf(['#']), options)).toBe('')
  })
})

describe('color and names', () => {
  beforeEach(() => { removeAllFonts() })

  it('turns color only when a step needs it', () => {
    const font = fontOf(['#'])
    expect(createVariant(font, { steps: [{ type: 'outline', keep: false, color: null }] })!.color.value).toBeNull()
    expect(createVariant(font, { steps: [{ type: 'outline', keep: false, color: RED }] })!.color.value).not.toBeNull()
    expect(createVariant(font, { color: false, steps: [{ type: 'outline', keep: false, color: RED }] })!.color.value).toBeNull()
  })

  it('names a variant after a recipe instead of its steps', () => {
    const font = fontOf(['#'])
    const options: VariantOptions = { steps: [{ type: 'weight', x: 1, y: 0 }, { type: 'outline', keep: false, color: null }] }
    expect(variantFileName(font, options)).toBe('base-bold-outline.ch8')
    expect(variantFileName(font, options, ' Arcade: Title! ')).toBe('base-arcade-title.ch8')
  })

  it('stays within the palette limit with many colors and shades', () => {
    const font = fontOf(['.#..', '#.#.', '###.', '#.#.'])
    const many: Step[] = Array.from({ length: 20 }, (_, i) => ({
      type: 'gradient', part: 'letter', from: `#${(i * 12).toString(16).padStart(2, '0')}0000`, to: '#ffffff', bands: 16, span: 'glyph',
    }))
    const { palette, glyphs } = renderVariant(font, { steps: many, antialias: true }, [33])
    expect(palette!.length).toBeLessThanOrEqual(256)
    expect(Math.max(...glyphs[0].px)).toBeLessThan(palette!.length)
  })
})

describe('step lists', () => {
  it('skips hidden steps and steps that do nothing', () => {
    expect(activeSteps([
      { type: 'weight', x: 0, y: 0 }, { type: 'slant', degrees: 0 },
      { type: 'shadow', x: 0, y: 0, solid: true, color: RED }, { type: 'outline', keep: true, color: RED, hidden: true },
    ])).toEqual([])
    expect(usesColor([{ type: 'outline', keep: true, color: RED, hidden: true }])).toBe(false)
  })

  it('says when a gradient has nothing to fill', () => {
    const fill = (part: 'letter' | 'outline' | 'shadow'): Step => ({ type: 'gradient', part, from: RED, to: BLUE, bands: 2, span: 'glyph' })
    const outline: Step = { type: 'outline', keep: false, color: null }
    expect(missingPart([fill('outline'), outline], 0)).toBe('outline')
    expect(missingPart([outline, fill('outline')], 1)).toBeNull()
    expect(missingPart([outline, fill('letter')], 1)).toBe('letter')
    expect(missingPart([{ ...outline, hidden: true }, fill('outline')], 1)).toBe('outline')
  })

  it('describes a step in a few words', () => {
    expect(describeStep({ type: 'weight', x: 1, y: -1 })).toBe('+1 × −1 px')
    expect(describeStep({ type: 'slant', degrees: 15 })).toBe('15°')
  })
})
