// OKLCH: lightness, colorfulness and hue as the eye judges them, which is what
// CSS oklch() uses. Palettes hold 8-bit sRGB, so colors too strong for sRGB
// lose chroma until they fit, keeping their lightness and hue.

export interface Oklch {
  /** 0 is black and 1 is white. */
  l: number
  c: number
  /** Degrees. Meaningless for grays. */
  h: number
  /** Opacity, from 0 to 1. */
  a: number
}

/** The strongest sRGB color, magenta, is just below this. */
export const MAX_CHROMA = 0.323
/** Below this a color has no visible hue. */
const GRAY = 0.002

const toLinear = (v: number) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
const toGamma = (v: number) => v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055

export function oklchFromRgba(rgba: number): Oklch {
  const [r, g, b] = [24, 16, 8].map(shift => toLinear((rgba >>> shift & 255) / 255))
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const x = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s
  const y = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s
  const c = Math.hypot(x, y)
  return {
    l: 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    c: c < GRAY ? 0 : c,
    h: c < GRAY ? 0 : (Math.atan2(y, x) * 180 / Math.PI + 360) % 360,
    a: (rgba & 255) / 255,
  }
}

/** Linear sRGB channels, outside 0 to 1 when the color doesn't fit. */
function linearRgb(l: number, c: number, h: number): number[] {
  const x = c * Math.cos(h * Math.PI / 180)
  const y = c * Math.sin(h * Math.PI / 180)
  const lms = [
    l + 0.3963377774 * x + 0.2158037573 * y,
    l - 0.1055613458 * x - 0.0638541728 * y,
    l - 0.0894841775 * x - 1.2914855480 * y,
  ].map(v => v ** 3)
  return [
    4.0767416621 * lms[0] - 3.3077115913 * lms[1] + 0.2309699292 * lms[2],
    -1.2684380046 * lms[0] + 2.6097574011 * lms[1] - 0.3413193965 * lms[2],
    -0.0041960863 * lms[0] - 0.7034186147 * lms[1] + 1.7076147010 * lms[2],
  ]
}

const fits = (rgb: number[]) => rgb.every(v => v > -0.0005 && v < 1.0005)

/** The nearest color that a palette can hold. */
export function rgbaFromOklch({ l, c, h, a }: Oklch): number {
  let rgb = linearRgb(l, c, h)
  if (!fits(rgb)) {
    let low = 0
    let high = c
    for (let i = 0; i < 16; i++) {
      const mid = (low + high) / 2
      if (fits(linearRgb(l, mid, h))) low = mid
      else high = mid
    }
    rgb = linearRgb(l, low, h)
  }
  return [...rgb.map(toGamma), a].reduce((sum, v) => sum * 256 + Math.round(Math.min(1, Math.max(0, v)) * 255), 0)
}
