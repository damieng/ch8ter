import { describe, expect, it } from 'vitest'
import { bandColors, bandFinder, colorAt, ditherAt, widestGap } from './gradient'

const RED = '#ff0000', GREEN = '#00ff00', BLUE = '#0000ff'

describe('gradient colors', () => {
  it('blends between stops in any order, and stays flat beyond them', () => {
    const stops = [{ color: BLUE, at: 80 }, { color: RED, at: 20 }]
    expect([0, 20, 50, 80, 100].map(at => colorAt(stops, at))).toEqual([RED, RED, '#800080', BLUE, BLUE])
  })

  it('blends opacity too', () => {
    const stops = [{ color: RED, at: 0 }, { color: '#0000ff00', at: 100 }]
    expect([0, 50, 100].map(at => colorAt(stops, at))).toEqual([RED, '#80008080', '#0000ff00'])
  })

  it('changes at once where two stops meet', () => {
    const stops = [{ color: RED, at: 0 }, { color: RED, at: 50 }, { color: BLUE, at: 50 }, { color: BLUE, at: 100 }]
    expect(bandColors(stops, 4)).toEqual([RED, RED, BLUE, BLUE])
  })

  it('shows each chosen color exactly in the nearest band', () => {
    const stops = [{ color: RED, at: 0 }, { color: BLUE, at: 100 }, { color: GREEN, at: 40 }]
    expect(bandColors(stops, 3)).toEqual([RED, GREEN, BLUE])
    expect(bandColors(stops, 4)).toEqual([RED, GREEN, '#008e71', BLUE])
  })

  it('finds the widest gap for a new color', () => {
    expect(widestGap([{ color: RED, at: 0 }, { color: BLUE, at: 100 }])).toBe(50)
    expect(widestGap([{ color: RED, at: 0 }, { color: BLUE, at: 100 }, { color: GREEN, at: 30 }])).toBe(65)
    expect(widestGap([{ color: RED, at: 60 }, { color: BLUE, at: 70 }])).toBe(30)
  })
})

describe('dithering', () => {
  it('uses every threshold of the pattern once, and repeats it', () => {
    for (const size of [2, 4] as const) {
      const all = Array.from({ length: size * size }, (_, i) => ditherAt(size, i % size, Math.floor(i / size)))
      expect([...all].sort((a, b) => a - b)).toEqual(all.map((_, i) => (i + 0.5) / all.length))
      expect(ditherAt(size, -1, -3)).toBe(ditherAt(size, size - 1, size * 2 - 3))
    }
  })

  it('mixes half of each color where two bands meet, and none in the middle of one', () => {
    const bandAt = bandFinder(1, 8, 180, 2)
    const share = (y: number) => Array.from({ length: 16 }, (_, i) => bandAt(0, y, ditherAt(4, i % 4, Math.floor(i / 4))))
      .reduce((sum, band) => sum + band, 0)
    // Rows count from their middle, so 3.5 is where the bands meet
    expect([0, 1.5, 3.5, 5.5, 7].map(share)).toEqual([0, 0, 8, 16, 16])
    expect(share(2.5)).toBe(4)
  })
})

describe('gradient direction', () => {
  it('reaches both ends of the box at every angle', () => {
    for (let angle = 0; angle < 360; angle++) {
      const bandAt = bandFinder(12, 14, angle, 4)
      const found = new Set(Array.from({ length: 12 * 14 }, (_, i) => bandAt(i % 12, Math.floor(i / 12))))
      expect([angle, [...found].sort()]).toEqual([angle, [0, 1, 2, 3]])
    }
  })

  it('takes the end colors outside the box', () => {
    const bandAt = bandFinder(4, 4, 180, 4)
    expect([-3, 0, 1, 2, 3, 9].map(y => bandAt(0, y))).toEqual([0, 0, 1, 2, 3, 3])
  })
})
