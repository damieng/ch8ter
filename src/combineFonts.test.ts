import { beforeEach, describe, expect, it } from 'vitest'
import { bpr, getBit, setBit } from './bitUtils'
import type { Charset } from './charsets'
import { type CombineLayer, type CombinedFont, combineFonts, createCombinedFont } from './combineFonts'
import { createVariant } from './createVariants'
import type { FontOptions } from './fontModel'
import { type FontInstance, createFont, fonts, removeAllFonts, removeUnmodified } from './store'

const RED = 0xff0000ff
const BLUE = 0x0000ffff

/** A mono font with the given glyphs, keyed by code. '#' is ink. */
function mono(glyphs: Record<number, string[]>, charset: Charset = 'zx', options: FontOptions = {}, start = 32, count = 96) {
  const [first] = Object.values(glyphs)
  const w = first[0].length
  const h = first.length
  const stride = bpr(w)
  const data = new Uint8Array(count * h * stride)
  for (const [code, rows] of Object.entries(glyphs)) {
    rows.forEach((row, y) => Array.from(row).forEach((c, x) => {
      if (c === '#') setBit(data, ((Number(code) - start) * h + y) * stride, x)
    }))
  }
  return createFont(data, `${charset}.ch8`, start, w, h, { charset, baseline: h, ...options })
}

const layer = (font: FontInstance, rgba = RED, more: Partial<CombineLayer> = {}): CombineLayer =>
  ({ font, rgba, followsText: false, dx: 0, dy: 0, ...more })

function glyph(c: CombinedFont, code: number): string[] {
  const g = code - c.startChar
  const stride = bpr(c.width)
  return Array.from({ length: c.height }, (_, y) => Array.from({ length: c.width }, (_, x) => {
    const index = c.color.pixels[(g * c.height + y) * c.width + x]
    expect(index > 0).toBe(getBit(c.fontData, (g * c.height + y) * stride, x))
    return index
  }).join(''))
}

describe('combineFonts', () => {
  beforeEach(() => { removeAllFonts() })

  it('stacks from the bottom up, with one palette entry per color', () => {
    const under = mono({ 65: ['###', '###'] })
    const over = mono({ 65: ['.#.', '...'] })
    const c = combineFonts(over, [layer(under, BLUE), layer(over, RED)], 'base')
    expect(glyph(c, 65)).toEqual(['121', '111'])
    expect(c.color.palette.map(p => p.rgba)).toEqual([0, BLUE, RED])
    expect(c.color.palette.some(p => p.text)).toBe(false)
    expect(c.glyphMeta).toBeNull()
  })

  it('reuses an entry for the same color, but keeps the text color apart', () => {
    const f = mono({ 65: ['#..'] })
    const c = combineFonts(f, [
      layer(f, RED), layer(f, RED, { dx: 1 }), layer(f, RED, { dx: 2, followsText: true }),
    ], 'base')
    expect(c.color.palette).toHaveLength(3)
    expect(c.color.palette.map(p => !!p.text)).toEqual([false, false, true])
    expect(glyph(c, 65)[0].slice(0, 3)).toBe('112')
  })

  it('matches characters rather than codes', () => {
    // £ is 0x60 on the Spectrum and 0xA3 on the Amiga
    const zx = mono({ 0x60: ['#.'], 0x41: ['#.'] }, 'zx')
    const amiga = mono({ 0xa3: ['.#'], 0x41: ['.#'], 0x60: ['##'] }, 'amiga', {}, 32, 224)
    const c = combineFonts(zx, [layer(zx, RED), layer(amiga, BLUE)], 'base')
    expect(glyph(c, 0x60)).toEqual(['12'])
    expect(glyph(c, 0x41)).toEqual(['12'])
    expect(c.skipped).toBe(1) // the Amiga's grave accent has no Spectrum slot
  })

  it('adds characters the base font lacks when its codepage has a slot', () => {
    const base = mono({ 65: ['#.'] }, 'amiga', {}, 32, 96)
    const other = mono({ 0xe9: ['.#'] }, 'amiga', {}, 32, 224)
    const c = combineFonts(base, [layer(base), layer(other, BLUE)], 'base')
    expect(glyph(c, 0xe9)).toEqual(['02'])
    expect(c.skipped).toBe(0)
    expect(c.startChar).toBe(32)
  })

  it('lines fonts up on the baseline', () => {
    const small = mono({ 65: ['#', '#'] }, 'zx', { baseline: 1 })
    const tall = mono({ 65: ['##', '..', '##', '##'] }, 'zx', { baseline: 3 })
    const c = combineFonts(small, [layer(tall, BLUE), layer(small, RED)], 'base')
    expect(c).toMatchObject({ width: 2, height: 4, baseline: 3 })
    expect(glyph(c, 65)).toEqual(['11', '00', '21', '21'])
  })

  it('fits a font inside its own outline', () => {
    const letter = ['.....', '.###.', '.###.', '.....']
    const f = mono(Object.fromEntries(Array.from('AEHIxnmo019', ch => [ch.codePointAt(0)!, letter])), 'zx', { baseline: 3 })
    createVariant(f, { steps: [{ type: 'outline', keep: false, color: null }] })
    const outline = fonts.value[fonts.value.length - 1]
    const c = combineFonts(f, [layer(outline, BLUE), layer(f, RED)], 'base')
    expect(glyph(c, 65)).toEqual(['01110', '12221', '12221', '01110'])
  })

  it('grows the cell for offsets in any direction', () => {
    const f = mono({ 65: ['#'] })
    const c = combineFonts(f, [layer(f, RED), layer(f, BLUE, { dx: -2, dy: 1 })], 'base')
    expect(c).toMatchObject({ width: 3, height: 2, baseline: 1 })
    expect(glyph(c, 65)).toEqual(['001', '200'])
  })

  it('takes advances from the base font or from the widest layer', () => {
    const f = mono({ 65: ['#.'] })
    const layers = [layer(f, BLUE, { dx: 1, dy: 0 }), layer(f, RED)]
    const advances = (mode: 'base' | 'widest') => {
      const meta = combineFonts(f, layers, mode).glyphMeta
      return meta && [32, 65].map(code => meta[code - 32]!.dwidth![0])
    }
    expect(advances('base')).toEqual([2, 2])
    expect(advances('widest')).toBeNull() // every glyph fills the 3-pixel cell
  })

  it('uses proportional advances and keeps glyph names', () => {
    const glyphMeta = Array(96).fill(null)
    glyphMeta[65 - 32] = { name: 'A', dwidth: [2, 0] }
    const f = mono({ 65: ['#...'] }, 'zx', { spacing: 'proportional', glyphMeta })
    const c = combineFonts(f, [layer(f)], 'base')
    expect(c.glyphMeta![65 - 32]).toEqual({ name: 'A', dwidth: [2, 0] })
  })

  it('keeps the colors of a color font', () => {
    const f = mono({ 65: ['##'] }, 'zx', {
      color: { pixels: new Uint8Array(96 * 2), palette: [{ rgba: 0 }, { rgba: BLUE }, { rgba: RED, text: true }] },
    })
    f.color.value!.pixels[(65 - 32) * 2 + 1] = 2
    const top = mono({ 66: ['#.'] })
    const c = combineFonts(top, [layer(f), layer(top, BLUE)], 'base')
    expect(glyph(c, 65)).toEqual(['12'])
    expect(glyph(c, 66)).toEqual(['10'])
    expect(c.color.palette.map(p => !!p.text)).toEqual([false, false, true])
  })

  it('shares shades of the text color between layers, whatever color stands in for them', () => {
    const shaded = (stand: number) => mono({ 65: ['##'] }, 'zx', {
      color: { pixels: new Uint8Array(96 * 2).fill(1), palette: [{ rgba: 0 }, { rgba: stand + 0x80, text: true }, { rgba: stand + 0xff, text: true }] },
    })
    const c = combineFonts(shaded(0), [layer(shaded(0)), layer(shaded(0x11223300))], 'base')
    expect(c.color.palette).toEqual([{ rgba: 0 }, { rgba: 0x80, text: true }, { rgba: 0xff, text: true }])
  })

  it('refuses more colors than a pixel can name', () => {
    const f = mono({ 65: ['#'] })
    const layers = Array.from({ length: 256 }, (_, i) => layer(f, i * 256 + 255))
    expect(() => combineFonts(f, layers, 'base')).toThrow(/more than 255 colors/)
    expect(combineFonts(f, layers.slice(1), 'base').color.palette).toHaveLength(256)
  })

  it('opens the result as an unsaved font and leaves the sources alone', () => {
    const f = mono({ 65: ['#.', '#.'] }, 'cp437', { baseline: 1 })
    const before = f.fontData.value.slice()
    const made = createCombinedFont(f, [layer(f, BLUE, { dx: 1, dy: 1 }), layer(f, RED)], 'base')
    expect(fonts.value.includes(made)).toBe(true)
    expect(made.fileName.value).toBe('cp437-combined.ch8')
    expect(made.baseline.value).toBe(1)
    expect(made.charset.value).toBe('cp437')
    expect(made.color.value).not.toBeNull()
    expect(f.fontData.value).toEqual(before)
    expect(f.color.value).toBeNull()

    expect(made.dirty.value).toBe(true)
    removeUnmodified()
    expect(fonts.value.includes(made)).toBe(true)
  })
})
