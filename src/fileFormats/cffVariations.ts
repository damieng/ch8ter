import type { OutlineGlyph } from './openType'
import { BinaryWriter } from './ttfUtils'

// Type 2 CharString integer encoding, shared with static outlines.
export function operand(out: number[], value: number) {
  if (Math.abs(value) <= 107) out.push(139 + value)
  else if (Math.abs(value) <= 1131) {
    const n = Math.abs(value) - 108
    out.push((value > 0 ? 247 : 251) + (n >>> 8), n & 255)
  } else if (value >= -32768 && value <= 32767) out.push(28, value >>> 8, value)
  else throw new Error('PostScript outline coordinate is too large')
}

// Normalized peaks in fvar order. The last two regions scale the roundness
// deltas together with the pixel, keeping the curves circular at every size.
const peaks = [[1, 0], [0, 1], [0, -1], [1, 1], [1, -1]]

function itemStore(metrics: boolean, count: number) {
  const regions = metrics ? peaks.slice(0, 1) : peaks
  const dataOffset = 12 + 4 + 12 * regions.length
  const w = new BinaryWriter(dataOffset + 6 + regions.length * 2 + count)
  w.u16(1)
  w.u32(12) // VariationRegionList
  w.u16(1)
  w.u32(dataOffset)
  w.u16(2) // axes
  w.u16(regions.length)
  for (const region of regions) {
    for (const peak of region) {
      w.i16(Math.min(0, peak) * 16384)
      w.i16(peak * 16384)
      w.i16(Math.max(0, peak) * 16384)
    }
  }
  // CFF2 stores deltas directly in blend operands. HVAR uses implicit glyph
  // indices with zero advance deltas because neither axis affects spacing.
  w.u16(count)
  w.u16(0)
  w.u16(regions.length)
  for (let i = 0; i < regions.length; i++) w.u16(i)
  for (let i = 0; i < count; i++) w.u8(0)
  return w.bytes()
}

export function variationStore() {
  const store = itemStore(false, 0)
  const w = new BinaryWriter(2 + store.length)
  w.u16(store.length)
  for (const byte of store) w.u8(byte)
  return w.bytes()
}

export function horizontalVariations(count: number) {
  const store = itemStore(true, count)
  const w = new BinaryWriter(20 + store.length)
  w.fixed(1)
  w.u32(20)
  w.u32(0)
  w.u32(0)
  w.u32(0)
  for (const byte of store) w.u8(byte)
  return w.bytes()
}

// Each operand is the default followed by deltas for the five regions.
// Scale the corner correction as well as the default square.
function blend(out: number[], square: number[], circle: number[], size = square) {
  for (const n of square) operand(out, n)
  for (let i = 0; i < square.length; i++) {
    const diff = circle[i] - square[i]
    for (const n of [diff, size[i] * 0.5, -size[i] * 0.6, diff * 0.5, -diff * 0.6]) {
      // Signed rounding keeps opposite sides symmetric.
      operand(out, Math.sign(n) * Math.round(Math.abs(n)))
    }
  }
  operand(out, square.length)
  out.push(16) // blend
}

export function pixelSubroutine(scale: number) {
  // Start and finish at the top midpoint. Two cubic arcs per quadrant
  // interpolate between straight edges and a circle through the diagonal.
  const out: number[] = []
  const r = scale / 2
  const d = Math.round(r / Math.SQRT2)
  const k = Math.round(r * 4 / 3 * Math.tan(Math.PI / 16))
  const t = Math.round(k / Math.SQRT2)
  let square = [[-r, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, -r]]
  let circle = [[-k, 0, k - d + t, d + t - r, -t, -t], [-t, -t, d + t - r, k - d + t, 0, -k]]
  function rotate(curve: number[]) {
    return curve.map((_, i) => i % 2 ? curve[i - 1] : -curve[i + 1])
  }
  for (let side = 0; side < 4; side++) {
    for (let arc = 0; arc < 2; arc++) {
      blend(out, square[arc], circle[arc])
      out.push(8) // rrcurveto
    }
    square = square.map(rotate)
    circle = circle.map(rotate)
  }
  return Uint8Array.from(out)
}

export function variableCharString(glyph: OutlineGlyph, scale: number) {
  const out: number[] = []
  let x = 0, y = 0
  for (const p of glyph.pixels) {
    operand(out, p.x - x)
    // Only the first move needs a varying radius. Every subsequent move
    // connects two top midpoints with identical displacements.
    if (x === 0) blend(out, [p.y + scale / 2], [p.y + scale / 2], [scale / 2])
    else operand(out, p.y - y)
    out.push(21, 32, 29) // rmoveto, -107 (bias), callgsubr 0
    x = p.x
    y = p.y
  }
  if (out.length > 65535) throw new Error('Glyph is too complex for variable PostScript export')
  return Uint8Array.from(out)
}
