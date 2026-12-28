// Glyph shapes with a number per pixel, and the steps that variants apply to them.
// Glyphs can be drawn crisp, or anti-aliased by working on a finer grid and
// measuring how much of every pixel is covered.

import { bpr, setBit } from './bitUtils'
import { hexOpacity, withOpacity } from './fontColor'
import { bandColors, bandFinder, ditherAt } from './gradient'
import { shearMap } from './glyphTransforms'
import { type DripStep, type GradientStep, type InnerStep, type Part, type ShadowStep, type ShineStep, type Step, type WeightStep } from './variantSteps'

/** Pixels hold a number for their color, with 0 for no ink. */
export interface Raster {
  px: Uint16Array
  w: number
  h: number
}

/** First and last inked columns and rows. */
export interface Bounds {
  left: number
  right: number
  top: number
  bottom: number
}

/** Empty space to draw in on each side of the cell. */
export interface Margin {
  x: number
  y: number
}

/** The numbers that pixels hold while steps are drawn: a part of the glyph in a color. */
export class Inks {
  private numbers = new Map<string, number>()
  private entries: { part: Part; color: number }[] = [{ part: 'letter', color: 0 }]
  private colorOf: (hex: string) => number
  private over: (hex: string, below: number) => number
  private covered = new Map<string, number>()

  /** `colorOf` gives the palette index for #rrggbb or #rrggbbaa, or 0 for one that is fully transparent. `over` gives the one for a color laid over another. */
  constructor(colorOf: (hex: string) => number, over: (hex: string, below: number) => number) {
    this.colorOf = colorOf
    this.over = over
  }

  number(part: Part, color: number): number {
    const key = part + color
    let n = this.numbers.get(key)
    if (n === undefined) {
      this.numbers.set(key, n = this.entries.length)
      this.entries.push({ part, color })
    }
    return n
  }

  get(n: number) {
    return this.entries[n]
  }

  /** The number for a part a step draws, in its own color or the one it is next to. */
  drawn(part: Part, hex: string | null, beside: number): number {
    return this.number(part, hex === null ? this.entries[beside].color : this.colorOf(hex))
  }

  /** The number for the same part with a color laid over its own. */
  laidOver(n: number, hex: string): number {
    const key = hex + n
    let result = this.covered.get(key)
    if (result === undefined) {
      const { part, color } = this.entries[n]
      this.covered.set(key, result = this.number(part, this.over(hex, color)))
    }
    return result
  }

  /** The number for a part in the color it is filled with. */
  filled(part: Part, hex: string): number {
    return this.number(part, this.colorOf(hex))
  }
}

export interface DrawOptions {
  steps: Step[]
  inks: Inks
  margin: Margin
  /** Move letters that a step pushes out of the cell back in, where there is space. */
  fit: boolean
  /** First row of capital letters, and the row under them. */
  capitals: [number, number]
}

export function packInk({ px, w, h }: { px: ArrayLike<number>; w: number; h: number }): Uint8Array {
  const stride = bpr(w)
  const ink = new Uint8Array(h * stride)
  for (let i = 0; i < px.length; i++) if (px[i]) setBit(ink, Math.floor(i / w) * stride, i % w)
  return ink
}

export function inkBounds({ px, w, h }: Raster): Bounds | null {
  let left = w, right = -1, top = h, bottom = -1
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (px[y * w + x]) {
        left = Math.min(left, x)
        right = Math.max(right, x)
        top = Math.min(top, y)
        bottom = y
      }
  return right < 0 ? null : { left, right, top, bottom }
}

/** A window onto a raster, blank wherever it reaches outside. */
export function crop({ px, w, h }: Raster, left: number, top: number, newW: number, newH: number): Raster {
  const out = new Uint16Array(newW * newH)
  for (let y = Math.max(0, -top); y < newH && y + top < h; y++)
    for (let x = Math.max(0, -left); x < newW && x + left < w; x++) out[y * newW + x] = px[(y + top) * w + x + left]
  return { px: out, w: newW, h: newH }
}

/** Room for everything the steps can add on any side. */
export function marginFor(steps: Step[], h: number): Margin {
  let x = 0, y = 0
  for (const step of steps) {
    if (step.type === 'weight' || step.type === 'shadow') y += Math.ceil(Math.abs(step.y))
    else if (step.type === 'outline') y++
    else if (step.type === 'drip') y += step.length
  }
  for (const step of steps) {
    if (step.type === 'weight' || step.type === 'shadow') x += Math.ceil(Math.abs(step.x))
    else if (step.type === 'outline') x++
    else if (step.type === 'slant') x += Math.ceil(Math.abs(Math.tan(step.degrees * Math.PI / 180)) * (h / 2 + y))
  }
  return { x, y }
}

/** Visit every row from the left, or every column from the bottom up. */
function eachLine({ w, h }: Raster, vertical: boolean, visit: (at: (n: number) => number, length: number) => void) {
  for (let line = 0; line < (vertical ? w : h); line++) {
    if (vertical) visit(n => (h - 1 - n) * w + line, h)
    else visit(n => line * w + n, w)
  }
}

/** Lengthen every run of ink by `size`, or shorten it to no less than `least`. */
function resizeRuns(r: Raster, vertical: boolean, size: number, least: number): Raster {
  const px = r.px.slice()
  eachLine(r, vertical, (at, length) => {
    let start = -1
    for (let n = 0; n <= length; n++) {
      if (n < length && r.px[at(n)]) {
        if (start < 0) start = n
        continue
      }
      if (start < 0) continue
      const last = r.px[at(n - 1)]
      for (let k = n; k < Math.min(length, n + size) && !r.px[at(k)]; k++) px[at(k)] = last
      for (let k = Math.max(start + least, n + size); k < n; k++) px[at(k)] = 0
      start = -1
    }
  })
  return { ...r, px }
}

function changeWeight(r: Raster, { x, y }: WeightStep, scale: number): Raster {
  if (x) r = resizeRuns(r, false, Math.round(x * scale), scale)
  if (y) r = resizeRuns(r, true, Math.round(y * scale), scale)
  return r
}

/** Only the blank pixels within `size` beside, above or below the ink, with the number they are next to. */
function trace({ px, w, h }: Raster, size: number): Raster {
  const out = new Uint16Array(w * h)
  function sweep(start: number, step: number, length: number) {
    let beside = 0, since = Infinity
    for (let n = 0, i = start; n < length; n++, i += step) {
      if (px[i]) {
        beside = px[i]
        since = 0
      } else if (++since <= size && !out[i]) out[i] = beside
    }
  }
  for (let y = 0; y < h; y++) {
    sweep(y * w, 1, w)
    sweep(y * w + w - 1, -1, w)
  }
  for (let x = 0; x < w; x++) {
    sweep(x, w, h)
    sweep((h - 1) * w + x, -w, h)
  }
  return { px: out, w, h }
}

/** Put a copy of the shape behind it, or copies all the way along. */
function castShadow(r: Raster, step: ShadowStep, scale: number, inks: Inks): Raster {
  const { x: dx, y: dy, style, color } = step
  // Across, and then all of that down, fills the whole rectangle between the shape and its shadow
  if (style === 'block' && dx && dy) return castShadow(castShadow(r, { ...step, y: 0 }, scale, inks), { ...step, x: 0 }, scale, inks)
  const { px, w, h } = r
  const out = px.slice()
  const shape: number[] = []
  px.forEach((p, i) => { if (p) shape.push(i) })
  const count = Math.round(Math.max(Math.abs(dx), Math.abs(dy)) * scale)
  for (let n = style === 'copy' ? count : 1; n <= count; n++) {
    const right = Math.round(dx * scale * n / count)
    const down = Math.round(dy * scale * n / count)
    for (const i of shape) {
      const x = i % w + right
      const y = Math.floor(i / w) + down
      if (x >= 0 && x < w && y >= 0 && y < h && !out[y * w + x]) out[y * w + x] = inks.drawn('shadow', color, px[i])
    }
  }
  return { px: out, w, h }
}

/** A number from 0 to 1 that looks random, but is always the same for the same input. */
function chance(...input: number[]): number {
  let hash = 0x811c9dc5
  for (const n of input) {
    hash = Math.imul(hash ^ n, 0x01000193)
    hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d)
  }
  return ((hash ^ (hash >>> 13)) >>> 0) / 2 ** 32
}

/**
 * Hang drips from the lowest ink of some columns, so that they never close a hole
 * in a letter. Each shape drips in its own way, and always has the longest drip once.
 */
function drip(r: Raster, { length, width, amount, pattern, color }: DripStep, scale: number, inks: Inks): Raster {
  const { px, w, h } = r
  /** The row under the lowest ink of a column, or 0 without any. */
  const under = Array.from({ length: w }, (_, x) => {
    let y = h
    while (y > 0 && !px[(y - 1) * w + x]) y--
    return y
  })
  // Placed by whole pixels, also on the finer grid
  const columns = Array.from({ length: w / scale }, (_, c) => c).filter(c => under[c * scale + (scale >> 1)])
  if (!columns.length) return r
  const first = columns[0]
  const shape = columns.reduce((sum, c) => sum * 31 + (c - first) * 64 + Math.round((h - under[c * scale + (scale >> 1)]) / scale) | 0, 7)
  const luck = (c: number, use: number) => chance(pattern, shape, c - first, use)

  const picked: number[] = []
  for (const c of [...columns].sort((a, b) => luck(a, 0) - luck(b, 0))) {
    // Apart, so that they don't run into one thick drip
    if (picked.every(other => Math.abs(other - c) > width)) picked.push(c)
  }
  const drips = picked.slice(0, Math.max(1, Math.round(picked.length * amount / 100)))
  const out = px.slice()
  drips.forEach((c, n) => {
    const long = (n ? Math.max(1, Math.ceil(luck(c, 1) * length)) : length) * scale
    const left = (c - (width - 1 >> 1)) * scale
    const across = Array.from({ length: width * scale }, (_, i) => left + i).filter(x => x >= 0 && x < w && under[x])
    const tip = Math.max(...across.map(x => under[x])) + long
    const half = width * scale / 2
    for (const x of across) {
      const above = px[(under[x] - 1) * w + x]
      const ink = color === null ? above : inks.filled(inks.get(above).part, color)
      for (let y = under[x]; y < Math.min(h, tip); y++) {
        // Round at the tip
        const fromTip = Math.max(0, half - (tip - y - 0.5))
        const fromMiddle = x + 0.5 - left - half
        if (fromTip ** 2 + fromMiddle ** 2 <= half ** 2 * 0.8 || !fromTip) out[y * w + x] = ink
      }
    }
  })
  return { ...r, px: out }
}

function fillGradient(r: Raster, step: GradientStep, scale: number, { inks, margin, capitals }: DrawOptions): Raster {
  const isPart = (p: number) => p > 0 && inks.get(p).part === step.part
  const own = inkBounds({ ...r, px: r.px.map(p => isPart(p) ? p : 0) })
  if (!own) return r
  const [top, bottom] = step.span === 'glyph' ? [own.top, own.bottom + 1] : capitals.map(y => (y + margin.y) * scale)
  // Descenders and accents take the color at the end they are beyond
  const bandAt = bandFinder(own.right - own.left + 1, bottom - top, step.angle, step.bands)
  const bands = bandColors(step.stops, step.bands).map(hex => inks.filled(step.part, hex))
  const { dither } = step
  if (!dither) return { ...r, px: r.px.map((p, i) => isPart(p) ? bands[bandAt(i % r.w - own.left, Math.floor(i / r.w) - top)] : p) }

  // By whole pixels, also on the finer grid, and in step with the cell so that the pattern runs on into the next glyph
  const pixel = (n: number) => Math.floor(n / scale)
  const middle = (n: number) => (n + 0.5) * scale - 0.5
  const bandOf = (column: number, row: number, mix?: number) => bandAt(middle(column) - own.left, middle(row) - top, mix)
  const dithered = (column: number, row: number, shift: number) => bandOf(column, row, ditherAt(dither, column - margin.x, row - margin.y + shift))

  // Bands of an even height can fall on just the rows of the pattern that leave their edges straight. The next row of it mixes them.
  const [firstRow, lastRow] = [pixel(top), pixel(bottom - 1)]
  const firstColumn = pixel(own.left)
  // At least as wide as the pattern, so that narrow letters agree with the rest
  const lastColumn = Math.max(pixel(own.right), firstColumn + dither - 1)
  const mixes = (shift: number) => {
    for (let row = firstRow; row <= lastRow; row++) {
      for (let column = firstColumn; column <= lastColumn; column++) {
        if (dithered(column, row, shift) !== bandOf(column, row)) return true
      }
    }
    return false
  }
  const shift = !mixes(0) && mixes(1) ? 1 : 0
  return { ...r, px: r.px.map((p, i) => isPart(p) ? bands[dithered(pixel(i % r.w), pixel(Math.floor(i / r.w)), shift)] : p) }
}

/** Rounds halves away from zero, so that opposite directions mirror each other. */
const roundOut = (n: number) => Math.sign(n) * Math.round(Math.abs(n))

/** Lay a color over the letter where its edge is near, on one side or all round. */
function lightEdges({ px, w, h }: Raster, { round, size, x: dx, y: dy, color }: InnerStep, scale: number, inks: Inks): Raster {
  const inLetter = (x: number, y: number) => {
    const p = x >= 0 && x < w && y >= 0 && y < h ? px[y * w + x] : 0
    return p > 0 && inks.get(p).part === 'letter'
  }
  // How far to look for the edge, nearest first
  const count = (round ? size : Math.max(Math.abs(dx), Math.abs(dy))) * scale
  const looks = Array.from({ length: count }, (_, i) => i + 1).flatMap(n => round
    ? [[n, 0], [-n, 0], [0, n], [0, -n]]
    : [[roundOut(dx * scale * n / count), roundOut(dy * scale * n / count)]])
  return {
    px: px.map((p, i) => {
      const x = i % w
      const y = Math.floor(i / w)
      return inLetter(x, y) && looks.some(([lx, ly]) => !inLetter(x + lx, y + ly)) ? inks.laidOver(p, color) : p
    }), w, h,
  }
}

/**
 * Lay a spot of light over the letter in from each corner that faces the light.
 * The small steps of a curve or a diagonal are one corner between them, with the
 * spot at the one nearest the light. Works in whole pixels on the finer grid too.
 */
function shine({ px, w, h }: Raster, { x: dx, y: dy, inset, size, glow, color }: ShineStep, scale: number, inks: Inks): Raster {
  const isLetter = (p: number) => p > 0 && inks.get(p).part === 'letter'
  const across = w / scale
  const down = h / scale
  const covered = new Uint8Array(across * down)
  px.forEach((p, i) => { if (isLetter(p)) covered[Math.floor(i / w / scale) * across + Math.floor(i % w / scale)]++ })
  // As if the light always came from the top left
  const cell = (u: number, v: number) => (dy < 0 ? v : down - 1 - v) * across + (dx < 0 ? u : across - 1 - u)
  const has = (u: number, v: number) => u >= 0 && u < across && v >= 0 && v < down && covered[cell(u, v)] * 2 >= scale * scale
  const isCorner = (u: number, v: number) => has(u, v) && !has(u - 1, v) && !has(u, v - 1)

  /** The next corner up a curve or diagonal, if it is a small step away. */
  function above([u, v]: number[]): number[] | null {
    let right = 1
    while (!has(u + right, v - 1)) if (!has(u + right++, v)) return null
    let up = 1
    while (has(u + right, v - up - 1) && !has(u + right - 1, v - up)) up++
    return Math.min(right, up) <= 1 && isCorner(u + right, v - up) ? [u + right, v - up] : null
  }

  /** Whether a curve only bends inward, as inside the bowl of a letter, with ink rising at one end and running on at the other. */
  function isHollow([lowU, lowV]: number[], [highU, highV]: number[]): boolean {
    let down = 1, right = 1
    while (has(lowU, lowV + down) && !has(lowU - 1, lowV + down)) down++
    while (has(highU + right, highV) && !has(highU + right, highV - 1)) right++
    return has(lowU - 1, lowV + down) && has(highU + right, highV - 1)
  }

  /** Pixels with light on them, and whether they are in a spot rather than its glow. */
  const lit = new Map<number, boolean>()
  const seen = new Set<number>()
  // From the bottom up, so that every curve is met at its lowest corner
  for (let v = down - 1; v >= 0; v--) {
    for (let u = 0; u < across; u++) {
      if (!isCorner(u, v) || seen.has(cell(u, v))) continue
      const curve: number[][] = []
      for (let at: number[] | null = [u, v]; at && !seen.has(cell(at[0], at[1])); at = above(at)) {
        seen.add(cell(at[0], at[1]))
        curve.push(at)
      }
      if (isHollow(curve[0], curve[curve.length - 1])) continue
      const nearest = Math.min(...curve.map(([a, b]) => a + b))
      const best = curve.filter(([a, b]) => a + b === nearest)
      let [left, top] = best[best.length >> 1]
      for (let n = 0; n < inset && has(left + 1, top + 1); n++) { left++; top++ }
      for (let b = -1; b <= size; b++) {
        for (let a = -1; a <= size; a++) {
          const beside = Number(a < 0 || a === size) + Number(b < 0 || b === size)
          // The spot wins where the glow of another one reaches it
          if (beside < 2 && has(left + a, top + b)) lit.set(cell(left + a, top + b), !beside || !!lit.get(cell(left + a, top + b)))
        }
      }
    }
  }
  const faint = withOpacity(color, Math.round(hexOpacity(color) * glow / 100))
  return {
    px: px.map((p, i) => {
      const spot = isLetter(p) ? lit.get(Math.floor(i / w / scale) * across + Math.floor(i % w / scale)) : undefined
      return spot === undefined || (!spot && !glow) ? p : inks.laidOver(p, spot ? color : faint)
    }), w, h,
  }
}

function drawStep(r: Raster, step: Step, scale: number, options: DrawOptions): Raster {
  const { inks } = options
  switch (step.type) {
    case 'weight': return changeWeight(r, step, scale)
    case 'slant': {
      if (scale > 1) {
        const tan = Math.tan(step.degrees * Math.PI / 180)
        return slide(r, y => Math.round(tan * ((r.h - 1) / 2 - y)))
      }
      const { from } = shearMap(packInk(r), step.degrees, r.w, r.h)
      return { ...r, px: Uint16Array.from(from, src => src >= 0 ? r.px[src] : 0) }
    }
    case 'drip': return drip(r, step, scale, inks)
    case 'outline': {
      const ring = trace(r, scale)
      return { ...r, px: ring.px.map((p, i) => p ? inks.drawn('outline', step.color, p) : step.keep ? r.px[i] : 0) }
    }
    case 'shadow': return castShadow(r, step, scale, inks)
    case 'fill': return { ...r, px: r.px.map(p => p && inks.get(p).part === step.part ? inks.filled(step.part, step.color) : p) }
    case 'gradient': return fillGradient(r, step, scale, options)
    case 'highlight':
    case 'shade': return lightEdges(r, step, scale, inks)
    case 'shine': return shine(r, step, scale, inks)
  }
}

/** How far to move ink sideways so that as much as possible is inside a cell. */
function nudge(ink: Bounds | null, cell: number, margin: number): number {
  if (!ink) return 0
  const left = ink.left - margin
  const spare = margin + cell - 1 - ink.right
  if (spare < 0) return -Math.max(0, Math.min(-spare, left))
  return left < 0 ? Math.min(-left, spare) : 0
}

function drawSteps(r: Raster, scale: number, cell: number, options: DrawOptions): Raster {
  for (const step of options.steps) {
    r = drawStep(r, step, scale, options)
    if (!options.fit || (step.type !== 'weight' && step.type !== 'slant')) continue
    const ink = inkBounds(r)
    const whole = ink && { ...ink, left: Math.floor(ink.left / scale), right: Math.floor(ink.right / scale) }
    const move = nudge(whole, cell, options.margin.x) * scale
    if (move) r = slide(r, () => move)
  }
  // Transparent parts count as ink for later steps, so that a letter can be cut out of its outline
  return { ...r, px: r.px.map(p => options.inks.get(p).color ? p : 0) }
}

const withMargin = (glyph: Raster, { x, y }: Margin) => crop(glyph, -x, -y, glyph.w + 2 * x, glyph.h + 2 * y)

/** Draw every step on a glyph, with a margin around it. */
export function drawCrisp(glyph: Raster, options: DrawOptions): Raster {
  return drawSteps(withMargin(glyph, options.margin), 1, glyph.w, options)
}

/** Steps across a pixel on the finer grid. */
const FINE = 4
/** Coverage of a pixel that is full of ink. */
export const FULL = FINE * FINE

/** Percent of anti-aliasing where a pixel is as solid as the ink covers it. Less is crisper, more is softer. */
export const EXACT = 50
/**
 * How much the softest pixels see of the finer ones around them, from 0 to 1. A straight edge then puts
 * only the faintest shade in the pixel beside it. With more, a dark shadow gets a visible border.
 */
const SOFTEST = 0.3
/** Whether edges also fade into the pixels beside them, which takes a margin of one more pixel. */
export const isSoft = (strength: number) => strength > EXACT

/** How much of each pixel is covered, from 0 to FULL, with edges faded or sharpened by the strength. */
function measure(r: Raster, w: number, h: number, strength: number): Uint8Array {
  const coverage = new Uint8Array(w * h)
  // A soft pixel also sees part of the finer pixels around it
  const around = isSoft(strength) ? SOFTEST * (strength - EXACT) / (100 - EXACT) : 0
  const contrast = Math.max(1, EXACT / strength)
  const weight = (n: number) => n < 0 || n >= FINE ? around : 1
  const total = (FINE + 2 * around) ** 2
  const reach = around ? 1 : 0
  for (let i = 0; i < coverage.length; i++) {
    const left = (i % w) * FINE
    const top = Math.floor(i / w) * FINE
    let sum = 0
    for (let y = -reach; y < FINE + reach; y++) {
      for (let x = -reach; x < FINE + reach; x++) {
        const inside = left + x >= 0 && left + x < r.w && top + y >= 0 && top + y < r.h
        if (inside && r.px[(top + y) * r.w + left + x]) sum += weight(x) * weight(y)
      }
    }
    const share = (sum / total - 0.5) * contrast + 0.5
    coverage[i] = Math.round(Math.max(0, Math.min(1, share)) * FULL)
  }
  return coverage
}

const counts = new Uint8Array(65536)

/**
 * Like drawCrisp, with how solid each pixel is, from 0 to FULL, for a strength
 * of 1 to 100. A pixel has the ink that covers most of it, or else the ink beside it.
 */
export function drawSmooth(glyph: Raster, options: DrawOptions, strength: number): Raster & { coverage: Uint8Array } {
  const base = withMargin(glyph, options.margin)
  const r = drawSteps(smoothSteps(base), FINE, glyph.w, options)
  const { w, h } = base
  const px = new Uint16Array(w * h)
  const coverage = measure(r, w, h, strength)
  for (let i = 0; i < px.length; i++) {
    const start = Math.floor(i / w) * FINE * r.w + (i % w) * FINE
    const at = (n: number) => r.px[start + Math.floor(n / FINE) * r.w + n % FINE]
    let best = 0
    for (let n = 0; n < FULL; n++) {
      const p = at(n)
      if (!p) continue
      if (++counts[p] > (best && counts[best])) best = p
    }
    for (let n = 0; n < FULL; n++) counts[at(n)] = 0
    px[i] = best
  }
  const beside = trace({ px, w, h }, 1)
  px.forEach((p, i) => { px[i] = coverage[i] && (p || beside.px[i]) })
  return { px, w, h, coverage }
}

/** Move each row sideways by its own distance. */
function slide({ px, w, h }: Raster, distance: (y: number) => number): Raster {
  const out = new Uint16Array(w * h)
  for (let y = 0; y < h; y++) {
    const by = distance(y)
    for (let x = Math.max(0, by); x < w && x - by < w; x++) out[y * w + x] = px[y * w + x - by]
  }
  return { px: out, w, h }
}

// Directions around a shape, clockwise with the ink on the right: east, south, west, north
const DX = [1, 0, -1, 0]
const DY = [0, 1, 0, -1]

interface Run {
  /** Where the run ends, as a pixel corner. */
  x: number
  y: number
  dir: number
  length: number
}

/** The edges of all shapes, as closed loops of straight runs. Pixels that touch at a corner are joined. */
function traceRuns({ px, w, h }: Raster): Run[][] {
  const isSet = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && px[y * w + x] > 0
  /** Whether an edge leaves this corner in this direction. */
  function isEdge(x: number, y: number, dir: number) {
    const [ax, ay] = [[x, y], [x - 1, y], [x - 1, y - 1], [x, y - 1]][dir]
    const outside = (dir + 3) % 4
    return isSet(ax, ay) && !isSet(ax + DX[outside], ay + DY[outside])
  }
  const seen = new Uint8Array((w + 1) * (h + 1) * 4)
  const loops: Run[][] = []
  for (let y0 = 0; y0 <= h; y0++) {
    for (let x0 = 0; x0 <= w; x0++) {
      for (let d0 = 0; d0 < 4; d0++) {
        if (seen[(y0 * (w + 1) + x0) * 4 + d0] || !isEdge(x0, y0, d0)) continue
        const runs: Run[] = []
        let x = x0, y = y0, dir = d0
        while (!seen[(y * (w + 1) + x) * 4 + dir]) {
          seen[(y * (w + 1) + x) * 4 + dir] = 1
          x += DX[dir]
          y += DY[dir]
          const run = runs[runs.length - 1]
          if (run?.dir === dir) Object.assign(run, { x, y, length: run.length + 1 })
          else runs.push({ x, y, dir, length: 1 })
          dir = [(dir + 3) % 4, dir, (dir + 1) % 4].find(d => isEdge(x, y, d))!
        }
        // The loop may have started partway along a run
        if (runs.length > 1 && runs[0].dir === runs[runs.length - 1].dir) runs[0].length += runs.pop()!.length
        loops.push(runs)
      }
    }
  }
  return loops
}

/**
 * Enlarge a glyph to the finer grid with its staircases made into slopes. A
 * step is a one pixel run that turns one way and then the other, next to
 * another such run. Corners of boxes and serifs aren't steps, so they stay square.
 */
function smoothSteps(glyph: Raster): Raster {
  const w = glyph.w * FINE
  const h = glyph.h * FINE
  const px = new Uint16Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) px[y * w + x] = glyph.px[Math.floor(y / FINE) * glyph.w + Math.floor(x / FINE)]

  for (const runs of traceRuns(glyph)) {
    const at = (i: number) => runs[(i + runs.length) % runs.length]
    const turnsRight = runs.map((run, i) => at(i + 1).dir === (run.dir + 1) % 4)
    const zigzag = runs.map((_, i) => turnsRight[i] !== turnsRight[(i + runs.length - 1) % runs.length])
    const isStep = (i: number) => {
      const n = runs.length
      return zigzag[i % n] && runs[i % n].length === 1 && (zigzag[(i + n - 1) % n] || zigzag[(i + 1) % n])
    }
    runs.forEach((run, i) => {
      if (!isStep(i) && !isStep(i + 1)) return
      // Cut across the corner between the middles of its two runs
      const next = at(i + 1)
      const reach = (r: Run, k: number) => Math.min(r.length / 2, zigzag[k % runs.length] ? 1.5 : 1) * FINE
      const back = reach(run, i)
      const ahead = reach(next, i + 1)
      const inside = (run.dir + 1) % 4
      const color = turnsRight[i] ? 0
        : glyph.px[Math.floor(run.y - DY[run.dir] / 2 + DY[inside] / 2) * glyph.w + Math.floor(run.x - DX[run.dir] / 2 + DX[inside] / 2)]
      for (let u = 0.5; u < back; u++) {
        for (let v = 0.5; v < ahead; v++) {
          if (u / back + v / ahead > 1) break
          const x = Math.floor(run.x * FINE - DX[run.dir] * u + DX[next.dir] * v)
          const y = Math.floor(run.y * FINE - DY[run.dir] * u + DY[next.dir] * v)
          px[y * w + x] = color
        }
      }
    })
  }
  return { px, w, h }
}
