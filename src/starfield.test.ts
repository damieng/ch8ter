import { describe, it, expect } from 'vitest'
import { createStars, stepStars, project, newStar } from './starfield'

function seeded(seed = 1) {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return s / 4294967296
  }
}

describe('starfield', () => {
  it('creates the requested number of stars spread through depth', () => {
    const stars = createStars(100, seeded())
    expect(stars).toHaveLength(100)
    expect(stars.every(s => s.z > 0 && s.z <= 1 && Math.abs(s.x) <= 1 && Math.abs(s.y) <= 1)).toBe(true)
    expect(new Set(stars.map(s => Math.round(s.z * 10))).size).toBeGreaterThan(3)
  })

  it('moves stars toward the viewer', () => {
    const rng = seeded()
    const stars = [{ x: 0.1, y: 0.1, z: 0.8 }]
    stepStars(stars, 0.1, rng)
    expect(stars[0].z).toBeCloseTo(0.7)
  })

  it('respawns a star at the back once it reaches the viewer', () => {
    const stars = [{ x: 0, y: 0, z: 0.03 }]
    stepStars(stars, 0.05, seeded())
    expect(stars[0].z).toBe(1)
  })

  it('respawns a star that has flown off the edge of the view', () => {
    // x/z = 0.9/0.5 = 1.8: already outside the screen
    const stars = [{ x: 0.9, y: 0, z: 0.5 }]
    stepStars(stars, 0.01, seeded())
    expect(stars[0].z).toBe(1)
  })

  it('keeps every star in front of the viewer after many steps', () => {
    const rng = seeded(7)
    const stars = createStars(200, rng)
    for (let i = 0; i < 500; i++) {
      stepStars(stars, 0.01, rng)
      expect(stars.every(s => s.z > 0)).toBe(true)
    }
  })

  it('projects the centre star to the middle of the screen', () => {
    const p = project({ x: 0, y: 0, z: 0.5 }, 800, 600)
    expect(p.px).toBe(400)
    expect(p.py).toBe(300)
  })

  it('stars spread outward as they approach, getting bigger and brighter', () => {
    const far = project({ x: 0.5, y: 0.2, z: 0.9 }, 800, 600)
    const near = project({ x: 0.5, y: 0.2, z: 0.3 }, 800, 600)
    expect(Math.abs(near.px - 400)).toBeGreaterThan(Math.abs(far.px - 400))
    expect(near.size).toBeGreaterThanOrEqual(far.size)
    expect(near.bright).toBeGreaterThan(far.bright)
  })

  it('new stars start at the back', () => {
    expect(newStar(seeded()).z).toBe(1)
  })
})
