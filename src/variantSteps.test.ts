import { beforeEach, describe, expect, it } from 'vitest'
import { createVariant, renderVariant, variantFileName, variantSuffix, type VariantOptions } from './createVariants'
import { cssColor, hexOpacity, rgbaFromHex, withOpacity } from './fontColor'
import { createFont } from './fontModel'
import { setPixel } from './fontOps'
import { removeAllFonts } from './store'
import { type DripStep, type InnerStep, type ShadowStyle, type ShineStep, type Step, activeSteps, describeStep, missingPart, newStep, usesColor } from './variantSteps'

const RED = '#ff0000', BLUE = '#0000ff', GREEN = '#00ff00'
const RED_BLUE = [{ color: RED, at: 0 }, { color: BLUE, at: 100 }]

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
    const shadow = (style: ShadowStyle): Step => ({ type: 'shadow', x: 2, y: 2, style, color: BLUE })
    expect(drawn(font, { steps: [shadow('copy')] })).toEqual(['#...', '....', '..b.'])
    expect(drawn(font, { steps: [shadow('solid')] })).toEqual(['#...', '.b..', '..b.'])
  })

  it('draws in the order of the steps', () => {
    const font = fontOf(['.....', '.#...'], 5, 5)
    const outline: Step = { type: 'outline', keep: true, color: RED }
    const shadow: Step = { type: 'shadow', x: 1, y: 1, style: 'copy', color: BLUE }
    expect(drawn(font, { steps: [outline, shadow] })).toEqual(['.r...', 'r#r..', '.rbb.', '..b..'])
    expect(drawn(font, { steps: [shadow, outline] })).toEqual(['.r...', 'r#r..', '.rbr.', '..r..'])
  })

  it('lets a block shadow fall straight across and straight down too', () => {
    // The letter on the cover of Arcade Game Typography
    const cover = ['..###b..', '.##b##b.', '##bbb##b', '##b..##b', '#######b', '##bbb##b', '##b..##b', 'bbb..bbb']
    const font = fontOf(cover.map(row => row.replace(/b/g, '.')))
    const shadow = (x: number, y: number): Step => ({ type: 'shadow', x, y, style: 'block', color: BLUE })
    expect(drawn(font, { steps: [shadow(1, 1)] })).toEqual(cover)

    const dot = fontOf(['....', '....', '..#.', '....'], 4, 4)
    expect(drawn(dot, { steps: [shadow(-2, -1)] })).toEqual(['....', 'bbb.', 'bb#.'])
    expect(drawn(dot, { steps: [shadow(0, -2)] })).toEqual(['..b.', '..b.', '..#.'])
  })

  it('expands the cell for everything the steps add', () => {
    const font = fontOf(['##', '##'], 2, 2)
    const { width, height, baseline } = renderVariant(font, {
      expand: true, steps: [{ type: 'outline', keep: true, color: RED }, { type: 'shadow', x: 2, y: 1, style: 'solid', color: BLUE }],
    }, [33])
    expect([width, height]).toEqual([6, 5])
    expect(baseline).toBe(font.baseline.value + 1)
  })
})

describe('gradient', () => {
  it('dithers between bands by whole pixels, also with smooth edges or a step that adds a margin', () => {
    const font = fontOf(Array.from({ length: 8 }, () => '########'))
    const step: Step = { type: 'gradient', part: 'letter', stops: RED_BLUE, bands: 2, angle: 180, span: 'glyph', dither: 2 }
    const rows = ['rrrrrrrr', 'rrrrrrrr', 'rrrrrrrr', 'brbrbrbr', 'rbrbrbrb', 'bbbbbbbb', 'bbbbbbbb', 'bbbbbbbb']
    expect(drawn(font, { steps: [step] })).toEqual(rows)
    expect(drawn(font, { steps: [step], antialias: 50 })).toEqual(rows)
    expect(drawn(font, { steps: [step, { type: 'shadow', x: 3, y: 1, style: 'copy', color: GREEN }] })).toEqual(rows)
  })

  it('dithers whichever row the letters start on', () => {
    const step: Step = { type: 'gradient', part: 'letter', stops: RED_BLUE, bands: 2, angle: 180, span: 'glyph', dither: 2 }
    const blank = '....'
    const letter = Array.from({ length: 6 }, () => '####')
    const isMixed = (row: string) => row.includes('r') && row.includes('b')
    for (const bands of [2, 3]) {
      for (const antialias of [0, 50]) {
        for (const above of [0, 1]) {
          const font = fontOf([...Array(above).fill(blank), ...letter], 4, 8)
          const stops = bands === 2 ? RED_BLUE : [{ color: RED, at: 0 }, { color: BLUE, at: 50 }, { color: RED, at: 100 }]
          expect(drawn(font, { steps: [{ ...step, bands, stops }], antialias }).filter(isMixed).length).toBeGreaterThan(1)
        }
      }
    }
  })

  it('dithers a narrow letter in step with a wide one', () => {
    const step: Step = { type: 'gradient', part: 'letter', stops: RED_BLUE, bands: 2, angle: 180, span: 'capitals', dither: 2 }
    const lines = (row: string) => {
      const font = fontOf(Array.from({ length: 6 }, () => row), 4, 8)
      font.baseline.value = 6
      font.capHeight.value = 6
      return drawn(font, { steps: [step] }).map(r => r[1])
    }
    expect(lines('.#..')).toEqual(lines('####'))
  })

  const steps = (part: 'letter' | 'outline', span: 'capitals' | 'glyph' = 'glyph'): Step[] => [
    { type: 'outline', keep: true, color: GREEN },
    { type: 'gradient', part, stops: RED_BLUE, bands: 2, angle: 180, span },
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

  it('runs in any direction over the width of each glyph', () => {
    const font = fontOf(['.###', '.###', '.###'], 5, 4)
    const fill = (angle: number, bands: number): VariantOptions =>
      ({ steps: [{ type: 'gradient', part: 'letter', stops: RED_BLUE, bands, angle, span: 'glyph' }] })
    expect(drawn(font, fill(90, 2))).toEqual(['.rbb.', '.rbb.', '.rbb.'])
    expect(drawn(font, fill(270, 3))).toEqual(['.b?r.', '.b?r.', '.b?r.'])
    expect(drawn(font, fill(135, 3))).toEqual(['.r??.', '.??b.', '.?bb.'])
    expect(drawn(font, fill(0, 3))).toEqual(['.bbb.', '.???.', '.rrr.'])
  })

  it('leaves a mono result alone', () => {
    const options: VariantOptions = { color: false, steps: [{ type: 'gradient', part: 'letter', stops: RED_BLUE, bands: 2, angle: 180, span: 'glyph' }] }
    expect(variantSuffix(fontOf(['#']), options)).toBe('')
  })
})

describe('color fill', () => {
  const fill = (part: 'letter' | 'outline' | 'shadow', color = BLUE): Step => ({ type: 'fill', part, color })

  it('colors one part and leaves the others', () => {
    const font = fontOf(['....', '.#..'], 4, 4)
    const steps: Step[] = [{ type: 'outline', keep: true, color: RED }, { type: 'shadow', x: 0, y: 1, style: 'copy', color: GREEN }]
    const at = (part: 'letter' | 'outline' | 'shadow') => drawn(font, { steps: [...steps, fill(part)] })
    expect(at('letter')).toEqual(['.r..', 'rbr.', 'grg.', '.g..'])
    expect(at('outline')).toEqual(['.b..', 'b#b.', 'gbg.', '.g..'])
    expect(at('shadow')).toEqual(['.r..', 'r#r.', 'brb.', '.b..'])
  })

  it('replaces the colors of a color font, and does nothing to a mono result', () => {
    const font = fontOf(['##'], 2, 1)
    const colored = createVariant(font, { steps: [{ type: 'gradient', part: 'letter', stops: RED_BLUE, bands: 2, angle: 90, span: 'glyph' }] })!
    expect(drawn(colored, {})).toEqual(['rb'])
    expect(drawn(colored, { steps: [fill('letter', GREEN)] })).toEqual(['gg'])
    expect(variantSuffix(font, { steps: [fill('letter')] })).toBe('fill')
    expect(variantSuffix(font, { color: false, steps: [fill('letter')] })).toBe('')
  })

  it('says what it does, and when there is nothing to fill', () => {
    expect(describeStep(fill('outline', '#0000ff80'))).toBe('Outline, #0000ff, 50% opacity')
    expect(missingPart([fill('shadow')], 0)).toBe('shadow')
  })
})

describe('drip', () => {
  const drip = (more: Partial<DripStep> = {}): Step => ({ ...newStep('drip') as DripStep, ...more })
  const font = fontOf(['########', '#......#', '########'])
  const below = (options: VariantOptions, from = font) => drawn(from, options).slice(3)

  it('hangs from the lowest ink, up to the longest length, and keeps holes open', () => {
    for (const pattern of [1, 2, 3, 4, 5]) {
      const rows = drawn(font, { steps: [drip({ pattern, length: 4, amount: 100 })] })
      expect(rows.slice(0, 3)).toEqual(['########', '#......#', '########'])
      expect(rows).toHaveLength(7)
      // Nothing hangs in the air, and drips stay apart
      rows.slice(3).forEach((row, y) => Array.from(row, (c, x) => { if (c !== '.') expect(rows[y + 2][x]).not.toBe('.') }))
      expect(rows[3]).not.toMatch(/##/)
    }
  })

  it('is the same every time, but not for every pattern', () => {
    const all = [1, 2, 3, 4, 5].map(pattern => below({ steps: [drip({ pattern })] }).join('/'))
    expect(new Set(all).size).toBeGreaterThan(1)
    expect(below({ steps: [drip({ pattern: 3 })] }).join('/')).toBe(all[2])
  })

  it('has at least one drip on every shape, and more with a larger amount', () => {
    const count = (amount: number) => below({ steps: [drip({ amount })] })[0].match(/#/g)!.length
    expect(count(10)).toBe(1)
    expect(count(100)).toBeGreaterThan(count(10))
    expect(drawn(fontOf(['...#']), { steps: [drip({ amount: 10, length: 2 })] })).toEqual(['...#....', '...#....', '...#....'])
  })

  it('has the color it hangs from, or its own', () => {
    const fill: Step = { type: 'fill', part: 'letter', color: BLUE }
    expect(below({ steps: [fill, drip()] }).join('')).toMatch(/^[.b]+$/)
    expect(below({ steps: [fill, drip({ color: RED })] }).join('')).toMatch(/^[.r]+$/)
    // As a part of the letter, so that later steps cover it
    expect(below({ steps: [drip({ color: RED }), fill] }).join('')).toMatch(/^[.b]+$/)
  })

  it('makes the cell taller only as necessary', () => {
    const full = fontOf(['....', '....', '....', '.#..'], 4, 4)
    expect(renderVariant(full, { expand: true, steps: [drip({ length: 3 })] }, [33]).height).toBe(7)
    expect(renderVariant(full, { expand: false, steps: [drip({ length: 3 })] }, [33]).height).toBe(4)
  })

  it('is described and named', () => {
    expect(describeStep(drip())).toBe('Up to 3 px, 40%')
    expect(variantSuffix(font, { steps: [drip()] })).toBe('drip')
  })
})

describe('shine', () => {
  const shine = (more: Partial<ShineStep> = {}): Step => ({ type: 'shine', x: -1, y: -1, inset: 0, size: 1, glow: 0, color: RED, ...more })

  it('lights each corner that faces the light, and only those', () => {
    const font = fontOf(['##..##', '##..##', '######', '##..##', '##..##'])
    expect(drawn(font, { steps: [shine()] }).map(row => row.slice(0, 6))).toEqual(['r#..r#', '##..##', '######', '##..##', '##..##'])
    expect(drawn(font, { steps: [shine({ x: 1, y: 1 })] }).map(row => row.slice(0, 6))).toEqual(['##..##', '##..##', '######', '##..##', '#r..#r'])
  })

  it('sees the steps of a curve or a diagonal as one corner', () => {
    expect(drawn(fontOf(['..####..', '.######.', '###..###', '##....##', '##....##', '###..###', '.######.', '..####..']), { steps: [shine()] })[1]).toBe('.r#####.')
    const spots = (picture: string[]) => drawn(fontOf(picture), { steps: [shine()] }).join('').match(/r/g)?.length
    expect(spots(['..####..', '.######.', '###..###', '##....##', '##....##', '###..###', '.######.', '..####..'])).toBe(1)
    expect(spots(['....#', '...#.', '..#..', '.#...', '#....'])).toBe(1)
  })

  it('goes in from the corner, but never out of the stroke', () => {
    const box = fontOf(['####', '####', '####', '####'], 4, 4)
    expect(drawn(box, { steps: [shine({ inset: 1 })] })).toEqual(['####', '#r##', '####', '####'])
    expect(drawn(box, { steps: [shine({ inset: 1, size: 2 })] })).toEqual(['####', '#rr#', '#rr#', '####'])
    expect(drawn(fontOf(['#...', '#...'], 4, 4), { steps: [shine({ inset: 3 })] })).toEqual(['r...', '#...'])
  })

  it('glows weaker beside the spot, inside the letter', () => {
    const font = fontOf(['####', '####', '####', '####'], 4, 4)
    const steps = (inset: number): Step[] => [{ type: 'fill', part: 'letter', color: '#000000' }, shine({ inset, glow: 40 })]
    const colors = (inset: number) => {
      const { glyphs: [{ px }], palette } = renderVariant(font, { steps: steps(inset) }, [33])
      return Array.from(px, p => ({ '#000000': '.', '#ff0000': 'r', '#660000': 'g' })[cssColor(palette![p].rgba).slice(0, 7)] ?? '?').join('').match(/.{4}/g)
    }
    expect(colors(1)).toEqual(['.g..', 'grg.', '.g..', '....'])
    expect(colors(0)).toEqual(['rg..', 'g...', '....', '....'])
  })

  it('stays on whole pixels with smooth edges', () => {
    const font = fontOf(['######', '######', '######', '######'])
    expect(drawn(font, { antialias: 50, steps: [shine({ inset: 1 })] })).toEqual(drawn(font, { steps: [shine({ inset: 1 })] }))
  })

  it('is described and named', () => {
    expect(describeStep(shine({ inset: 1, glow: 40 }))).toBe('Top left, 1 px in, 40% glow')
    expect(variantSuffix(fontOf(['##']), { steps: [shine()] })).toBe('shine')
    expect(missingPart([{ type: 'outline', keep: false, color: RED }, shine()], 1)).toBe('letter')
  })
})

describe('inner highlight and shadow', () => {
  const box = ['#####', '#####', '#####', '#####']
  const red: Step = { type: 'gradient', part: 'letter', stops: [{ color: RED, at: 0 }, { color: RED, at: 100 }], bands: 2, angle: 180, span: 'glyph' }
  const inner = (more: Partial<InnerStep> = {}): Step => ({ type: 'highlight', round: false, size: 1, x: -1, y: -1, color: BLUE, ...more })
  const draw = (steps: Step[], antialias = 0) => drawn(fontOf(box, 5, 4), { steps: [red, ...steps], antialias })

  it('colors the edges on one side, as deep as the offset', () => {
    expect(draw([inner()])).toEqual(['bbbbb', 'brrrr', 'brrrr', 'brrrr'])
    expect(draw([inner({ x: 1, y: 1 })])).toEqual(['rrrrb', 'rrrrb', 'rrrrb', 'bbbbb'])
    expect(draw([inner({ x: 0, y: 2 })])).toEqual(['rrrrr', 'rrrrr', 'bbbbb', 'bbbbb'])
    expect(draw([inner({ x: 0, y: 0 })])).toEqual(['rrrrr', 'rrrrr', 'rrrrr', 'rrrrr'])
  })

  it('goes all the way round, also at full strength of smoothing', () => {
    const ring = ['bbbbb', 'brrrb', 'brrrb', 'bbbbb']
    expect(draw([inner({ round: true })])).toEqual(ring)
    expect(draw([inner({ round: true })], 50)).toEqual(ring)
  })

  it('follows the letter inside its outline', () => {
    const outline: Step = { type: 'outline', keep: true, color: GREEN }
    expect(drawn(fontOf(['.....', '.###.', '.###.', '.###.'], 5, 5), { steps: [red, outline, inner({ round: true })] }))
      .toEqual(['.ggg.', 'gbbbg', 'gbrbg', 'gbbbg', '.ggg.'])
  })

  it('mixes with the color below and keeps its opacity', () => {
    const at = (steps: Step[]) => {
      const { glyphs: [{ px }], palette } = renderVariant(fontOf(['#'], 1, 1), { steps }, [33])
      return cssColor(palette![px[0]].rgba)
    }
    const white = inner({ round: true, color: '#ffffff80' })
    expect(at([red, white])).toBe('#ff8080ff')
    expect(at([{ ...red, stops: [{ color: '#ff000080', at: 0 }, { color: '#ff000080', at: 100 }] } as Step, white])).toBe('#ff808080')
    // Text can have any color, so it counts as black
    expect(at([white])).toBe('#808080ff')
  })

  it('leaves a mono result alone, and says what it does', () => {
    const font = fontOf(['#'])
    expect(variantSuffix(font, { color: false, steps: [inner()] })).toBe('')
    expect(variantSuffix(font, { steps: [inner(), inner({ type: 'shade' })] })).toBe('highlight-shade')
    expect(describeStep(inner({ x: -2 }))).toBe('2 px left, 1 px top')
    expect(describeStep(inner({ round: true, size: 2, color: '#ffffff80' }))).toBe('2 px all round, 50% opacity')
    expect(missingPart([{ type: 'outline', keep: false, color: null }, inner()], 1)).toBe('letter')
  })
})

describe('opacity', () => {
  /** Colors of the A as #rrggbbaa, with an empty text for blank and # for the text color. */
  function colors(font: ReturnType<typeof fontOf>, options: VariantOptions) {
    const { glyphs: [{ px, w }], palette } = renderVariant(font, options, [33])
    return Array.from(px.subarray(0, w), p => !p ? '' : palette![p].text ? '#' : cssColor(palette![p].rgba))
  }

  it('gives outlines, shadows and gradients translucent colors', () => {
    const font = fontOf(['.#...'], 5, 1)
    expect(colors(font, { steps: [{ type: 'shadow', x: 1, y: 0, style: 'copy', color: '#00000066' }] })).toEqual(['', '#', '#00000066', '', ''])
    expect(colors(font, { steps: [{ type: 'outline', keep: true, color: '#ff000080' }] })).toEqual(['#ff000080', '#', '#ff000080', '', ''])
    const fade: Step = { type: 'gradient', part: 'letter', stops: [{ color: RED, at: 0 }, { color: '#ff000000', at: 100 }], bands: 3, angle: 90, span: 'glyph' }
    expect(colors(fontOf(['.###.'], 5, 1), { steps: [fade] })).toEqual(['', '#ff0000ff', '#ff000080', '', ''])
  })

  it('cuts a transparent letter out of its outline, with soft edges where they are smooth', () => {
    const clear: Step = { type: 'gradient', part: 'letter', stops: [{ color: '#ff000000', at: 0 }, { color: '#ff000000', at: 100 }], bands: 2, angle: 180, span: 'glyph' }
    const font = fontOf(['.....', '..#..', '.....'], 5, 3)
    const steps: Step[] = [clear, { type: 'outline', keep: true, color: GREEN }]
    expect(drawn(font, { steps })).toEqual(['..g..', '.g.g.', '..g..'])
    expect(drawn(font, { steps, antialias: 50 })).toEqual(['..g..', '.g.g.', '..g..'])
  })

  it('fades smoothed edges further', () => {
    const font = fontOf(['.#...'], 5, 1)
    expect(colors(font, { steps: [{ type: 'weight', x: 0.5, y: 0 }, { type: 'gradient', part: 'letter', stops: [{ color: '#ff000080', at: 0 }, { color: '#ff000080', at: 100 }], bands: 2, angle: 90, span: 'glyph' }], antialias: 50 }))
      .toEqual(['', '#ff000080', expect.stringMatching(/^#ff00004[0-9a-f]$/), '', ''])
  })

  it('is solid in a mono result', () => {
    const options: VariantOptions = { color: false, steps: [{ type: 'outline', keep: true, color: '#ff000000' }] }
    expect(drawn(fontOf(['.#.'], 3, 1), options)).toEqual(['###'])
  })

  it('changes in percent without moving, and leaves opaque colors as they were', () => {
    for (let n = 0; n <= 100; n++) expect(hexOpacity(withOpacity('#12345678', n))).toBe(n)
    expect(withOpacity('#12345678', 100)).toBe('#123456')
  })

  it('is part of the description', () => {
    expect(describeStep({ type: 'shadow', x: 1, y: 1, style: 'solid', color: '#00000066' })).toBe('+1 × +1 px, solid, 40% opacity')
    expect(describeStep({ type: 'shadow', x: 1, y: 1, style: 'solid', color: '#000000' })).toBe('+1 × +1 px, solid')
    expect(describeStep({ type: 'shadow', x: 1, y: 1, style: 'block', color: null })).toBe('+1 × +1 px, block')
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
      type: 'gradient', part: 'letter', stops: [{ color: `#${(i * 12).toString(16).padStart(2, '0')}0000`, at: 0 }, { color: '#ffffff', at: 100 }], bands: 16, angle: 180, span: 'glyph',
    }))
    const { palette, glyphs } = renderVariant(font, { steps: many, antialias: 50 }, [33])
    expect(palette!.length).toBeLessThanOrEqual(256)
    expect(Math.max(...glyphs[0].px)).toBeLessThan(palette!.length)
  })
})

describe('step lists', () => {
  it('skips hidden steps and steps that do nothing', () => {
    expect(activeSteps([
      { type: 'weight', x: 0, y: 0 }, { type: 'slant', degrees: 0 },
      { type: 'shadow', x: 0, y: 0, style: 'solid', color: RED }, { type: 'outline', keep: true, color: RED, hidden: true },
    ])).toEqual([])
    expect(usesColor([{ type: 'outline', keep: true, color: RED, hidden: true }])).toBe(false)
  })

  it('says when a gradient is dithered', () => {
    const step: Step = { type: 'gradient', part: 'letter', stops: RED_BLUE, bands: 2, angle: 180, span: 'glyph' }
    expect(describeStep(step)).toBe('Letter, 180°, 2 bands')
    expect(describeStep({ ...step, dither: 2 })).toBe('Letter, 180°, 2 bands, dithered')
  })

  it('says when a gradient has nothing to fill', () => {
    const fill = (part: 'letter' | 'outline' | 'shadow'): Step => ({ type: 'gradient', part, stops: RED_BLUE, bands: 2, angle: 180, span: 'glyph' })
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
