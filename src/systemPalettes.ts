// The palettes of computers and consoles, arranged for people to choose from.
// COLOR_SYSTEMS lists them in the order of the hardware's color numbers.

import { COLOR_SYSTEMS, nextColor } from './colorSystems'
import { type FontColor, type Swatches, rgbaFromHex, snapColor } from './fontColor'
import { oklchFromRgba } from './oklch'

/** Palettes with more colors than this get a column for each hue. */
const MAX_WRAPPED = 16
/** Tints weaker than this sit with the grays. */
const MIN_CHROMA = 0.03
const HUES = 12
/** Palettes with more colors than this are too large to list, so mixed colors snap to them. */
const MAX_LISTED = 256

interface Color {
  hex: string
  lightness: number
  chroma: number
  /** Degrees around the RGB color wheel, which spaces the hues of these palettes evenly. */
  hue: number
}

function measure(hex: string): Color {
  const { l, c } = oklchFromRgba(rgbaFromHex(hex))
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
  const max = Math.max(r, g, b)
  const range = max - Math.min(r, g, b)
  const sixth = !range ? 0 : max === r ? (g - b) / range + 6 : max === g ? (b - r) / range + 2 : (r - g) / range + 4
  return { hex, lightness: l, chroma: c, hue: sixth * 60 % 360 }
}

const byLightness = (a: Color, b: Color) => a.lightness - b.lightness

/** Colors in groups of similar hue, with the grays first. */
function groupHues(colors: Color[]): Color[][] {
  const groups: Color[][] = Array.from({ length: HUES + 1 }, () => [])
  for (const color of colors) {
    groups[color.chroma < MIN_CHROMA ? 0 : 1 + Math.round(color.hue / (360 / HUES)) % HUES].push(color)
  }
  return groups.filter(group => group.length)
}

/** Split hardware order into its shades of each hue, which run steadily darker or lighter. */
function splitRamps(colors: Color[]): Color[][] {
  const grays = colors.filter(color => color.chroma === 0)
  const ramps: Color[][] = []
  let direction = 0
  for (const color of colors) {
    if (color.chroma === 0) continue
    const ramp = ramps[ramps.length - 1]
    const step = ramp ? Math.sign(color.lightness - ramp[ramp.length - 1].lightness) : 0
    if (ramp && (ramp.length === 1 || step === direction)) {
      ramp.push(color)
      direction = step
    } else ramps.push([color])
  }
  // Hues just below 360 are reds too
  const hue = (ramp: Color[]) => (ramp[ramp.length >> 1].hue + 15) % 360
  const full = ramps.filter(ramp => ramp.length > 1).sort((a, b) => hue(a) - hue(b))
  // A color on its own joins the most similar hue
  for (const odd of ramps.filter(ramp => ramp.length === 1)) {
    const distance = (ramp: Color[]) => Math.abs(hue(ramp) - hue(odd))
    full.reduce((best, ramp) => distance(ramp) < distance(best) ? ramp : best).push(...odd)
  }
  return [grays, ...full]
}

function arrange(palette: string[], ramps?: boolean): string[][] {
  const colors = [...new Set(palette)].map(measure)
  const groups = (ramps ? splitRamps(colors) : groupHues(colors)).map(group => group.sort(byLightness).map(color => color.hex))
  return colors.length > MAX_WRAPPED ? groups : [groups.flat()]
}

// The Next is not a color system, as those list every color to pick one for the preview
const systems = [...COLOR_SYSTEMS, { name: 'ZX Spectrum Next', palette: Array.from({ length: 512 }, (_, i) => nextColor(i)), ramps: false }]

const layouts = new Map(systems.flatMap(({ name, palette, ramps }) => palette ? [[name, arrange(palette, ramps)]] : []))

export const SYSTEM_PALETTES: Swatches[] = systems.flatMap(({ name, palette }) =>
  palette ? [{ name, colors: [...new Set(palette)] }] : [])

export function sameSwatches(a: Swatches, b: Swatches | undefined): boolean {
  return a.name === b?.name && a.colors.length === b.colors.length && a.colors.every((c, i) => c === b.colors[i])
}

export function isSystemPalette(swatches: Swatches): boolean {
  return SYSTEM_PALETTES.some(system => sameSwatches(system, swatches))
}

/** Whether a machine has so many colors that mixing one and snapping it is easier than finding it in a list. */
export function snapsMixed(swatches: Swatches): boolean {
  return swatches.colors.length > MAX_LISTED && isSystemPalette(swatches)
}

/** What a mixed color becomes in the font's palette, at the same opacity. */
export function snapMixed(color: FontColor, rgba: number): number {
  const snapped = color.swatches && snapsMixed(color.swatches) ? snapColor(color, { rgba }) : null
  return snapped ? ((snapped.rgba & ~255) | (rgba & 255)) >>> 0 : rgba
}

/**
 * How to show a palette: one list to wrap, or several to stand side by side.
 * A palette from a file stays in the order that its author chose.
 */
export function paletteLayout(swatches: Swatches): string[][] {
  return isSystemPalette(swatches) ? layouts.get(swatches.name)! : [swatches.colors]
}

/** A few colors that show what a palette is like. */
export function samplePalette(swatches: Swatches, count: number): string[] {
  const lists = paletteLayout(swatches)
  const colors = lists.length > 1 ? lists.map(list => list[Math.floor(list.length * 0.6)]) : lists[0]
  const size = Math.min(count, colors.length)
  return Array.from({ length: size }, (_, i) => colors[Math.floor((i + 0.5) * colors.length / size)])
}
