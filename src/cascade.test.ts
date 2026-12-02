import { describe, it, expect } from 'vitest'
import { cascadePositions, CASCADE_STEP } from './cascade'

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
