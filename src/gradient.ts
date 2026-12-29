// Colors along a gradient, which is drawn in bands so that it needs few palette entries.

export interface GradientStop {
  /** #rrggbb, or #rrggbbaa when translucent. */
  color: string
  /** Percent of the way along. Stops can be in any order, so that dragging one past another is no special case. */
  at: number
}

/** The color part of the way from one to another, with its opacity. */
export function blendHex(from: string, to: string, t: number): string {
  const hex = '#' + [1, 3, 5, 7].map(i => {
    const [a, b] = [from, to].map(color => parseInt(color.slice(i, i + 2) || 'ff', 16))
    return Math.round(a + (b - a) * t).toString(16).padStart(2, '0')
  }).join('')
  return hex.endsWith('ff') ? hex.slice(0, 7) : hex
}

const inOrder = (stops: GradientStop[]) => [...stops].sort((a, b) => a.at - b.at)

/** The stops on either side. At the ends both are the last one. */
function around(stops: GradientStop[], at: number): [GradientStop, GradientStop] {
  const sorted = inOrder(stops)
  const before = sorted.filter(stop => stop.at <= at).pop()
  const after = sorted.find(stop => stop.at > at)
  return [before ?? after!, after ?? before!]
}

export function colorAt(stops: GradientStop[], at: number): string {
  const [before, after] = around(stops, at)
  return before === after ? before.color : blendHex(before.color, after.color, (at - before.at) / (after.at - before.at))
}

/** The color of each band. One that is nearest to a stop has exactly its color, so that chosen colors aren't lost between bands. */
export function bandColors(stops: GradientStop[], bands: number): string[] {
  const gap = 100 / Math.max(1, bands - 1)
  return Array.from({ length: bands }, (_, n) => {
    const at = n * gap
    // Only the stops on either side count, as two can share a place to change color at once
    const [before, after] = around(stops, at)
    const nearest = Math.abs(after.at - at) < Math.abs(before.at - at) ? after : before
    return Math.abs(nearest.at - at) <= gap / 2 + 1e-9 ? nearest.color : colorAt(stops, at)
  })
}

/** The middle of the widest space between stops, or between one and the end. */
export function widestGap(stops: GradientStop[]): number {
  const places = [0, ...inOrder(stops).map(stop => stop.at), 100]
  let middle = 50, widest = 0
  for (let i = 1; i < places.length; i++) {
    const size = places[i] - places[i - 1]
    if (size > widest) [middle, widest] = [Math.round(places[i - 1] + size / 2), size]
  }
  return middle
}

/** Size of the square pattern for ordered dithering. */
export type DitherSize = 2 | 4

/** Bayer patterns: the order in which the pixels of a square change to the next color. */
const PATTERNS: Record<DitherSize, number[]> = {
  2: [0, 2, 3, 1],
  4: [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5],
}

/** How far along to the next color a pixel has to be to take it, from 0 to 1. The pattern repeats in all directions. */
export function ditherAt(size: DitherSize, column: number, row: number): number {
  const wrap = (n: number) => ((n % size) + size) % size
  return (PATTERNS[size][wrap(row) * size + wrap(column)] + 0.5) / (size * size)
}

/**
 * How to find the band of a pixel in a box. The ends of the gradient are at the
 * corners of the box, and `angle` is where it runs to, clockwise from straight up. With a
 * `mix` from 0 to 1, a pixel between the middles of two bands takes either.
 */
export function bandFinder(width: number, height: number, angle: number, bands: number): (x: number, y: number, mix?: number) => number {
  const right = Math.sin(angle * Math.PI / 180)
  const up = Math.cos(angle * Math.PI / 180)
  const length = width * Math.abs(right) + height * Math.abs(up)
  return (x, y, mix = 0.5) => {
    // From the middle of each pixel, so that both ends get as much color
    const along = 0.5 + ((x + 0.5 - width / 2) * right - (y + 0.5 - height / 2) * up) / length
    // Sines are a little off, which must not move a pixel that starts a band
    return Math.max(0, Math.min(bands - 1, Math.floor(along * bands - 0.5 + mix + 1e-9)))
  }
}
