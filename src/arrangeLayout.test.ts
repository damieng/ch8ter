import { describe, it, expect } from 'vitest'
import { cascadePositions, CASCADE_STEP, tileRects, TILE_GAP } from './arrangeLayout'

const area = { startX: 16, startY: 100, viewW: 1200, viewH: 800 }

describe('cascadePositions', () => {
  it('offsets each window down and right from the last', () => {
    const p = cascadePositions(3, area)
    expect(p[0]).toEqual({ x: 16, y: 100 })
    expect(p[1]).toEqual({ x: 16 + CASCADE_STEP, y: 100 + CASCADE_STEP })
    expect(p[2]).toEqual({ x: 16 + 2 * CASCADE_STEP, y: 100 + 2 * CASCADE_STEP })
  })

  it('returns nothing for no windows', () => {
    expect(cascadePositions(0, area)).toEqual([])
  })

  it('starts over, nudged sideways, instead of running off the screen', () => {
    const p = cascadePositions(40, area)
    for (const pos of p) {
      expect(pos.y).toBeLessThanOrEqual(area.viewH - 150)
      expect(pos.x).toBeLessThanOrEqual(area.viewW - 300 + CASCADE_STEP * 2)
    }
    const positions = new Set(p.map(q => `${q.x},${q.y}`))
    expect(positions.size).toBe(40) // none stacked exactly on another
  })

  it('copes with a tiny viewport', () => {
    const p = cascadePositions(4, { startX: 16, startY: 100, viewW: 200, viewH: 200 })
    expect(p).toHaveLength(4)
    expect(p[0]).toEqual({ x: 16, y: 100 })
  })
})

describe('tileRects', () => {
  const box = { x: 10, y: 100, w: 1000, h: 600 }

  it('tile-horizontal stacks full-width rows that fill the area', () => {
    const r = tileRects(3, box, 'tile-horizontal')
    expect(r).toHaveLength(3)
    for (const t of r) { expect(t.x).toBe(10); expect(t.w).toBe(1000) }
    expect(r[0].y).toBe(100)
    expect(r[2].y + r[2].h).toBeCloseTo(700, -1)
    expect(r[1].y).toBeGreaterThanOrEqual(r[0].y + r[0].h + TILE_GAP - 1)
  })

  it('tile-vertical puts full-height columns side by side', () => {
    const r = tileRects(4, box, 'tile-vertical')
    for (const t of r) { expect(t.y).toBe(100); expect(t.h).toBe(600) }
    expect(r[3].x + r[3].w).toBeCloseTo(1010, -1)
    expect(r[1].x).toBeGreaterThan(r[0].x + r[0].w)
  })

  it('tile makes a grid whose last row shares the full width', () => {
    const r = tileRects(5, box, 'tile') // 3 + 2
    expect(r).toHaveLength(5)
    expect(r[3].w).toBeGreaterThan(r[0].w)
    expect(r[4].x + r[4].w).toBeCloseTo(1010, -1)
  })

  it('never overlaps', () => {
    for (const mode of ['tile', 'tile-horizontal', 'tile-vertical'] as const) {
      for (const n of [1, 2, 3, 5, 7, 12]) {
        const r = tileRects(n, box, mode)
        for (let i = 0; i < r.length; i++) {
          for (let j = i + 1; j < r.length; j++) {
            const a = r[i], b = r[j]
            const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y
            expect(apart).toBe(true)
          }
        }
      }
    }
  })

  it('falls back to a grid when strips would be too thin', () => {
    const rows = tileRects(10, box, 'tile-horizontal')
    expect(new Set(rows.map(t => t.y)).size).toBeLessThan(10)
    const cols = tileRects(10, box, 'tile-vertical')
    expect(new Set(cols.map(t => t.x)).size).toBeLessThan(10)
  })

  it('one window fills the area in every mode', () => {
    for (const mode of ['tile', 'tile-horizontal', 'tile-vertical'] as const) {
      expect(tileRects(1, box, mode)).toEqual([box])
    }
  })

  it('returns nothing for no windows', () => {
    expect(tileRects(0, box, 'tile')).toEqual([])
  })
})
