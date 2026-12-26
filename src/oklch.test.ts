import { describe, expect, it } from 'vitest'
import { MAX_CHROMA, oklchFromRgba, rgbaFromOklch } from './oklch'

describe('OKLCH colors', () => {
  it.each([
    [0xff0000ff, 0.628, 0.2577, 29.23],
    [0x00ff00ff, 0.8664, 0.2948, 142.5],
    [0x0000ffff, 0.452, 0.3132, 264.05],
    [0xffffffff, 1, 0, 0],
    [0x000000ff, 0, 0, 0],
  ])('matches the CSS values for %i', (rgba, l, c, h) => {
    const color = oklchFromRgba(rgba)
    expect(color.l).toBeCloseTo(l, 3)
    expect(color.c).toBeCloseTo(c, 3)
    expect(color.h).toBeCloseTo(h, 1)
  })

  it('gives back every color it is given', () => {
    for (let r = 0; r < 256; r += 15) for (let g = 0; g < 256; g += 15) for (let b = 0; b < 256; b += 15) {
      const rgba = ((r << 24) | (g << 16) | (b << 8) | (r ^ g)) >>> 0
      const color = oklchFromRgba(rgba)
      expect(color.c).toBeLessThan(MAX_CHROMA)
      expect(rgbaFromOklch(color)).toBe(rgba)
    }
  })

  it('lowers chroma to fit, keeping lightness and hue', () => {
    for (let h = 0; h < 360; h += 20) for (const l of [0.3, 0.5, 0.7, 0.9]) {
      const color = oklchFromRgba(rgbaFromOklch({ l, c: MAX_CHROMA, h, a: 1 }))
      expect(Math.abs(color.l - l)).toBeLessThan(0.01)
      expect(Math.abs((color.h - h + 540) % 360 - 180)).toBeLessThan(4)
    }
    expect(rgbaFromOklch({ l: 1, c: 0.3, h: 90, a: 1 })).toBe(0xffffffff)
    expect(rgbaFromOklch({ l: 0, c: 0.3, h: 90, a: 0.5 })).toBe(0x00000080)
  })
})
