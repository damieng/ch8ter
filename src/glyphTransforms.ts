// Pure glyph transforms — no store/signal dependencies.
//
// Each transform works out where every output pixel comes from, reading only the
// glyph's ink. Applying that one map to both the ink and the palette indices
// keeps them aligned, even for transforms that depend on the whole glyph's shape
// (centering, shearing).

import { getBit, setBit, bpr as calcBpr } from './bitUtils'
import { DEFAULT_INK } from './fontColor'

/** Map entry for an output pixel with no ink. */
const BLANK = -1
/** Map entry for ink that no source pixel provides. */
const NEW_INK = -2

export interface PixelMap {
  /** Source pixel (y * w + x) for each output pixel, or BLANK or NEW_INK. */
  from: Int32Array
  w: number
  h: number
}

type TransformMap = (bytes: Uint8Array, w: number, h: number) => PixelMap

export interface TransformResult {
  data: Uint8Array
  w: number
  h: number
}

export interface GlyphTransform {
  (b: Uint8Array, w: number, h: number): Uint8Array | TransformResult
  map: TransformMap
}

export interface RotateTransform extends GlyphTransform {
  (b: Uint8Array, w: number, h: number): TransformResult
}

export interface SameSizeTransform extends GlyphTransform {
  (b: Uint8Array, w: number, h: number): Uint8Array
}

export function mapInk(map: PixelMap, bytes: Uint8Array, srcW: number): Uint8Array {
  const srcBpr = calcBpr(srcW)
  const dstBpr = calcBpr(map.w)
  const out = new Uint8Array(map.h * dstBpr)
  for (let y = 0, i = 0; y < map.h; y++) {
    for (let x = 0; x < map.w; x++, i++) {
      const src = map.from[i]
      if (src === NEW_INK || (src >= 0 && getBit(bytes, Math.floor(src / srcW) * srcBpr, src % srcW))) {
        setBit(out, y * dstBpr, x)
      }
    }
  }
  return out
}

/** The same move for palette indices. Ink with no source gets `newInk`. */
export function mapIndices(map: PixelMap, indices: Uint8Array, newInk = DEFAULT_INK): Uint8Array {
  return Uint8Array.from(map.from, src => src >= 0 ? indices[src] : src === NEW_INK ? newInk : 0)
}

function sameSize(map: TransformMap): SameSizeTransform {
  return Object.assign((b: Uint8Array, w: number, h: number) => mapInk(map(b, w, h), b, w), { map })
}

function rotation(map: TransformMap): RotateTransform {
  return Object.assign((b: Uint8Array, w: number, h: number) => {
    const m = map(b, w, h)
    return { data: mapInk(m, b, w), w: m.w, h: m.h }
  }, { map })
}

/** Build a map from the source position of each output pixel. */
export function mapFrom(w: number, h: number, srcW: number, source: (x: number, y: number) => [number, number]): PixelMap {
  const from = new Int32Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [sx, sy] = source(x, y)
      from[y * w + x] = sx >= 0 && sx < srcW ? sy * srcW + sx : BLANK
    }
  return { from, w, h }
}

export const flipXBytes = sameSize((_, w, h) => mapFrom(w, h, w, (x, y) => [w - 1 - x, y]))
export const flipYBytes = sameSize((_, w, h) => mapFrom(w, h, w, (x, y) => [x, h - 1 - y]))

export const invertBytes = sameSize((bytes, w, h) => {
  const bpr = calcBpr(w)
  const from = new Int32Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) from[y * w + x] = getBit(bytes, y * bpr, x) ? BLANK : NEW_INK
  return { from, w, h }
})

export const rotateCWBytes = rotation((_, w, h) => mapFrom(h, w, w, (x, y) => [y, h - 1 - x]))
export const rotateCCWBytes = rotation((_, w, h) => mapFrom(h, w, w, (x, y) => [w - 1 - y, x]))

export const shiftUp = sameSize((_, w, h) => mapFrom(w, h, w, (x, y) => [x, (y + 1) % h]))
export const shiftDown = sameSize((_, w, h) => mapFrom(w, h, w, (x, y) => [x, (y - 1 + h) % h]))
export const shiftLeft = sameSize((_, w, h) => mapFrom(w, h, w, (x, y) => [(x + 1) % w, y]))
export const shiftRight = sameSize((_, w, h) => mapFrom(w, h, w, (x, y) => [(x - 1 + w) % w, y]))

export const centerHorizontalBytes = sameSize((bytes, w, h) => {
  const bpr = calcBpr(w)
  const columnUsed = (x: number) => {
    for (let y = 0; y < h; y++) if (getBit(bytes, y * bpr, x)) return true
    return false
  }
  let leftBlank = 0
  while (leftBlank < w && !columnUsed(leftBlank)) leftBlank++
  let rightBlank = 0
  while (rightBlank < w && !columnUsed(w - 1 - rightBlank)) rightBlank++
  const shift = leftBlank === w ? 0 : leftBlank - Math.ceil((leftBlank + rightBlank) / 2)
  return mapFrom(w, h, w, (x, y) => [x + shift, y])
})

// Oblique shear — float-precision transform + Bresenham re-rasterize.
// For each original pixel, compute exact sheared position. Then draw Bresenham
// lines between all pairs of originally 8-connected pixels to preserve strokes.
export function shearMap(bytes: Uint8Array, angleDegrees: number, w: number, h: number): PixelMap {
  const bpr = calcBpr(w)
  const tan = Math.tan((angleDegrees * Math.PI) / 180)
  const from = new Int32Array(w * h).fill(BLANK)

  const orig: { x: number; y: number }[] = []
  const isSet = (x: number, y: number) =>
    x >= 0 && x < w && y >= 0 && y < h && getBit(bytes, y * bpr, x)

  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (isSet(x, y)) orig.push({ x, y })

  if (orig.length === 0) return { from, w, h }

  const midY = (h - 1) / 2
  const shearedFloat = orig.map(p => ({
    x: p.x + tan * (midY - p.y),
    y: p.y,
    ox: p.x, oy: p.y,
  }))

  let minX = Infinity, maxX = -Infinity
  for (const p of shearedFloat) {
    if (p.x < minX) minX = p.x
    if (p.x > maxX) maxX = p.x
  }
  let adjust = 0
  if (minX < 0) adjust = -minX
  if (maxX + adjust > w - 1) adjust = w - 1 - maxX
  if (minX + adjust < 0) adjust = -minX

  const rounded = shearedFloat.map(p => ({
    x: Math.max(0, Math.min(w - 1, Math.round(p.x + adjust))),
    y: p.y,
    ox: p.ox, oy: p.oy,
  }))

  const posMap = new Map<string, { x: number; y: number }>()
  for (const p of rounded) posMap.set(`${p.ox},${p.oy}`, { x: p.x, y: p.y })

  // The first pixel to land somewhere keeps it, so lines only fill gaps
  function plot(x: number, y: number, source: { x: number; y: number }) {
    if (x >= 0 && x < w && y >= 0 && y < h && from[y * w + x] === BLANK) {
      from[y * w + x] = source.y * w + source.x
    }
  }

  for (const p of rounded) plot(p.x, p.y, { x: p.ox, y: p.oy })

  for (const p of orig) {
    const start = posMap.get(`${p.x},${p.y}`)!
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dy === 0 && dx === 0) continue
        const nx = p.x + dx, ny = p.y + dy
        if (ny < 0 || ny >= h || nx < 0 || nx >= w) continue
        if (ny < p.y || (ny === p.y && nx < p.x)) continue
        if (!isSet(nx, ny)) continue
        const to = posMap.get(`${nx},${ny}`)!
        if (Math.abs(start.x - to.x) <= 1 && Math.abs(start.y - to.y) <= 1) continue
        let x0 = start.x, y0 = start.y, x1 = to.x, y1 = to.y
        const sdx = Math.abs(x1 - x0), sdy = Math.abs(y1 - y0)
        const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1
        let err = sdx - sdy
        while (true) {
          plot(x0, y0, p)
          if (x0 === x1 && y0 === y1) break
          const e2 = 2 * err
          if (e2 > -sdy) { err -= sdy; x0 += sx }
          if (e2 < sdx) { err += sdx; y0 += sy }
        }
      }
    }
  }

  return { from, w, h }
}

export function shearGlyphBytes(bytes: Uint8Array, angleDegrees: number, w: number, h: number): Uint8Array {
  return mapInk(shearMap(bytes, angleDegrees, w, h), bytes, w)
}
