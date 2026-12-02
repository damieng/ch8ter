// The maths of a "flying through space" starfield, kept free of the DOM so it
// can be tested. x and y span -1..1 across the view; z runs from 1 (far away)
// down to 0 (at the viewer), and a star is reborn at the back once it passes
// the viewer or drifts off screen.

export interface Star { x: number; y: number; z: number }

export interface Projected {
  /** Screen position of the star. */
  px: number
  py: number
  /** Side length in pixels: nearer stars are bigger. */
  size: number
  /** 0..1 brightness: nearer stars are brighter. */
  bright: number
}

const NEAREST = 0.02

export function newStar(rng: () => number, z = 1): Star {
  return { x: rng() * 2 - 1, y: rng() * 2 - 1, z }
}

/** Stars scattered through the whole depth, so the first frame isn't empty. */
export function createStars(count: number, rng: () => number): Star[] {
  return Array.from({ length: count }, () => newStar(rng, 0.05 + rng() * 0.95))
}

/** Move every star `dz` closer; respawn any that reach the viewer or leave the view. */
export function stepStars(stars: Star[], dz: number, rng: () => number) {
  for (let i = 0; i < stars.length; i++) {
    const s = stars[i]
    s.z -= dz
    if (s.z <= NEAREST || Math.abs(s.x / s.z) > 1 || Math.abs(s.y / s.z) > 1) {
      stars[i] = newStar(rng)
    }
  }
}

export function project(s: Star, w: number, h: number): Projected {
  const near = 1 - s.z
  return {
    px: w / 2 + (s.x / s.z) * (w / 2),
    py: h / 2 + (s.y / s.z) * (h / 2),
    size: 1 + Math.floor(near * 2.5),
    bright: 0.35 + 0.65 * near,
  }
}
