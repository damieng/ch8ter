import { BinaryWriter } from './ttfUtils'
import type { OutlineGlyph } from './openType'

// --- Pixel component shape ---
// 12-point contour centered at origin: 4 on-curve (edge midpoints) + 8 off-curve (2 per corner)
// Square default: off-curve pairs at corners = sharp corners
// Circle variation: off-curve pairs spread along edges = smooth arcs

const HALF = 50 // half pixel size at scale=100

// k = HALF * tan(π/8) ≈ 20.71 — control point distance for circle approximation
const K = Math.round(HALF * Math.tan(Math.PI / 8))

// Points: on/off flag, x, y at default (square)
// CW from top midpoint
const PIXEL_PTS: { on: boolean; x: number; y: number }[] = [
  { on: true,  x: 0,     y: HALF },   // 0  top mid
  { on: false, x: HALF,  y: HALF },   // 1  TR corner A
  { on: false, x: HALF,  y: HALF },   // 2  TR corner B
  { on: true,  x: HALF,  y: 0 },      // 3  right mid
  { on: false, x: HALF,  y: -HALF },  // 4  BR corner A
  { on: false, x: HALF,  y: -HALF },  // 5  BR corner B
  { on: true,  x: 0,     y: -HALF },  // 6  bottom mid
  { on: false, x: -HALF, y: -HALF },  // 7  BL corner A
  { on: false, x: -HALF, y: -HALF },  // 8  BL corner B
  { on: true,  x: -HALF, y: 0 },      // 9  left mid
  { on: false, x: -HALF, y: HALF },   // 10 TL corner A
  { on: false, x: -HALF, y: HALF },   // 11 TL corner B
]

// Circle positions for off-curve points (on-curve stay the same)
const PIXEL_CIRCLE: { x: number; y: number }[] = [
  { x: 0,    y: HALF },   // 0  same
  { x: K,    y: HALF },   // 1  TR-A: moved left along top edge
  { x: HALF, y: K },      // 2  TR-B: moved down along right edge
  { x: HALF, y: 0 },      // 3  same
  { x: HALF, y: -K },     // 4  BR-A: moved up along right edge
  { x: K,    y: -HALF },  // 5  BR-B: moved left along bottom edge
  { x: 0,    y: -HALF },  // 6  same
  { x: -K,   y: -HALF },  // 7  BL-A: moved right along bottom edge
  { x: -HALF, y: -K },    // 8  BL-B: moved up along left edge
  { x: -HALF, y: 0 },     // 9  same
  { x: -HALF, y: K },     // 10 TL-A: moved down along left edge
  { x: -K,   y: HALF },   // 11 TL-B: moved right along top edge
]

// --- Encode the pixel component simple glyph ---

function encodePixelGlyph(scale: number): Uint8Array {
  const half = scale / 2
  const w = new BinaryWriter(200)

  // Header
  w.i16(1) // numberOfContours
  w.i16(-half); w.i16(-half); w.i16(half); w.i16(half) // bbox

  // endPtsOfContours
  w.u16(PIXEL_PTS.length - 1)

  // Instructions
  w.u16(0)

  // Flags
  const pts = PIXEL_PTS.map(p => ({ x: Math.round(p.x * scale / 100), y: Math.round(p.y * scale / 100) }))
  let prevX = 0, prevY = 0
  const flags: number[] = []
  const xDeltas: number[] = []
  const yDeltas: number[] = []

  for (let i = 0; i < PIXEL_PTS.length; i++) {
    const dx = pts[i].x - prevX
    const dy = pts[i].y - prevY
    prevX = pts[i].x; prevY = pts[i].y

    let flag = PIXEL_PTS[i].on ? 0x01 : 0x00
    if (dx === 0) flag |= 0x10
    else if (Math.abs(dx) <= 255) { flag |= 0x02; if (dx > 0) flag |= 0x10 }
    if (dy === 0) flag |= 0x20
    else if (Math.abs(dy) <= 255) { flag |= 0x04; if (dy > 0) flag |= 0x20 }

    flags.push(flag)
    xDeltas.push(dx)
    yDeltas.push(dy)
  }

  for (const f of flags) w.u8(f)
  for (let i = 0; i < pts.length; i++) {
    if (xDeltas[i] === 0) continue
    if (flags[i] & 0x02) w.u8(Math.abs(xDeltas[i]))
    else w.i16(xDeltas[i])
  }
  for (let i = 0; i < pts.length; i++) {
    if (yDeltas[i] === 0) continue
    if (flags[i] & 0x04) w.u8(Math.abs(yDeltas[i]))
    else w.i16(yDeltas[i])
  }

  return w.bytes()
}

// --- Encode composite glyph ---

function encodeCompositeGlyph(
  pixelGlyphId: number,
  positions: { x: number; y: number }[],
  xMin: number, yMin: number, xMax: number, yMax: number,
): Uint8Array {
  if (positions.length === 0) return new Uint8Array(0)

  const w = new BinaryWriter(10 + positions.length * 10)

  // Header
  w.i16(-1) // numberOfContours = -1 (composite)
  w.i16(xMin); w.i16(yMin)
  w.i16(xMax); w.i16(yMax)

  for (let i = 0; i < positions.length; i++) {
    const isLast = i === positions.length - 1
    const x = positions[i].x
    const y = positions[i].y
    const useWords = Math.abs(x) > 127 || Math.abs(y) > 127

    let flags = 0x0002 // ARGS_ARE_XY_VALUES
    if (useWords) flags |= 0x0001 // ARG_1_AND_2_ARE_WORDS
    if (!isLast) flags |= 0x0020 // MORE_COMPONENTS

    w.u16(flags)
    w.u16(pixelGlyphId)
    if (useWords) { w.i16(x); w.i16(y) }
    else { w.u8(x & 0xFF); w.u8(y & 0xFF) }
  }

  return w.bytes()
}

// --- fvar table ---

export function buildFvar(rondNameId: number, pixlNameId: number, instanceNameIds: number[]): Uint8Array {
  const axisSize = 20
  const axisCount = 2
  const instanceCount = instanceNameIds.length
  const instanceSize = 4 + axisCount * 4 // subfamilyNameID(2) + flags(2) + coordinates(4 * axisCount)
  const w = new BinaryWriter(16 + axisCount * axisSize + instanceCount * instanceSize)

  w.u16(1); w.u16(0)        // majorVersion, minorVersion
  w.u16(16)                   // offsetToAxesArray
  w.u16(2)                    // reserved
  w.u16(axisCount)            // axisCount
  w.u16(axisSize)             // axisSize
  w.u16(instanceCount)        // instanceCount
  w.u16(instanceSize)         // instanceSize

  // ROND axis: 0 (square) to 100 (circle), default 0
  w.tag('ROND')
  w.fixed(0)     // minValue
  w.fixed(0)     // defaultValue
  w.fixed(100)   // maxValue
  w.u16(0)        // flags
  w.u16(rondNameId)

  // PIXL axis: 40 (tiny dots) to 150 (overlapping), default 100
  w.tag('PIXL')
  w.fixed(40)    // minValue
  w.fixed(100)   // defaultValue
  w.fixed(150)   // maxValue
  w.u16(0)        // flags
  w.u16(pixlNameId)

  // Named instances
  // Instance 0: "Pixel" — ROND=0, PIXL=85 (square pixels not quite touching)
  w.u16(instanceNameIds[0]); w.u16(0) // subfamilyNameID, flags
  w.fixed(0); w.fixed(85)              // ROND, PIXL

  // Instance 1: "Printer" — ROND=100, PIXL=70 (round dots not touching)
  w.u16(instanceNameIds[1]); w.u16(0)
  w.fixed(100); w.fixed(70)

  return w.bytes()
}

// --- gvar table ---
// Only the pixel component glyph (index 1) has variation data.
// It needs deltas for ROND axis and PIXL axis.

function packDeltas(deltas: number[]): Uint8Array {
  const parts: number[] = []
  let i = 0
  while (i < deltas.length) {
    // Zero run
    let zeroRun = 0
    while (i + zeroRun < deltas.length && deltas[i + zeroRun] === 0) zeroRun++
    if (zeroRun > 0) {
      while (zeroRun > 0) {
        const n = Math.min(zeroRun, 64)
        parts.push(0x80 | (n - 1)) // DELTAS_ARE_ZERO
        zeroRun -= n; i += n
      }
      continue
    }
    // Non-zero: check if we need words
    let run = 0
    let needWords = false
    while (i + run < deltas.length && deltas[i + run] !== 0 && run < 64) {
      if (deltas[i + run] < -128 || deltas[i + run] > 127) needWords = true
      run++
    }
    if (needWords) {
      parts.push(0x40 | (run - 1)) // DELTAS_ARE_WORDS
      for (let j = 0; j < run; j++) {
        const v = deltas[i + j]
        parts.push((v >> 8) & 0xFF, v & 0xFF)
      }
    } else {
      parts.push((run - 1)) // byte deltas
      for (let j = 0; j < run; j++) parts.push(deltas[i + j] & 0xFF)
    }
    i += run
  }
  return new Uint8Array(parts)
}

export function buildGvar(numGlyphs: number, scale: number): Uint8Array {
  const nPts = PIXEL_PTS.length

  // Compute ROND deltas (interleaved x,y)
  const rondXY: number[] = []
  for (let i = 0; i < nPts; i++) {
    rondXY.push(Math.round(PIXEL_CIRCLE[i].x * scale / 100) - Math.round(PIXEL_PTS[i].x * scale / 100))
    rondXY.push(Math.round(PIXEL_CIRCLE[i].y * scale / 100) - Math.round(PIXEL_PTS[i].y * scale / 100))
  }
  // 4 phantom points (x,y each)
  for (let i = 0; i < 8; i++) rondXY.push(0)

  // The axis values are percentages. At its extremes the pixel should
  // measure 150% or 40% of the original, including the rounded corners.
  const sizeGrowXY: number[] = []
  const sizeShrinkXY: number[] = []
  for (let i = 0; i < nPts; i++) {
    const sx = Math.round(PIXEL_PTS[i].x * scale / 100)
    const sy = Math.round(PIXEL_PTS[i].y * scale / 100)
    sizeGrowXY.push(Math.round(sx * 0.5), Math.round(sy * 0.5))
    sizeShrinkXY.push(Math.round(-sx * 0.6), Math.round(-sy * 0.6))
  }
  for (let i = 0; i < 8; i++) { sizeGrowXY.push(0); sizeShrinkXY.push(0) }

  // Interaction tuples: ROND × PIXL correction
  // Without these, combining ROND + PIXL shrink creates diamond artifacts
  // because PIXL deltas are based on square coords but ROND has moved points.
  const interGrowXY = rondXY.map(d => Math.round(d * 0.5))
  const interShrinkXY = rondXY.map(d => Math.round(-d * 0.6))

  // Pack x and y deltas separately for each tuple
  function packXY(deltas: number[]): Uint8Array {
    const xVals = deltas.filter((_, i) => i % 2 === 0)
    const yVals = deltas.filter((_, i) => i % 2 === 1)
    const xPacked = packDeltas(xVals)
    const yPacked = packDeltas(yVals)
    const out = new Uint8Array(xPacked.length + yPacked.length)
    out.set(xPacked, 0)
    out.set(yPacked, xPacked.length)
    return out
  }

  const rondPacked = packXY(rondXY)
  const sizeGrowPacked = packXY(sizeGrowXY)
  const sizeShrinkPacked = packXY(sizeShrinkXY)
  const interGrowPacked = packXY(interGrowXY)
  const interShrinkPacked = packXY(interShrinkXY)

  const tupleCount = 5
  const serializedSize = 1 + rondPacked.length + sizeGrowPacked.length +
    sizeShrinkPacked.length + interGrowPacked.length + interShrinkPacked.length

  // Build glyph 1 variation data block
  const tupleHeaderSize = 4 + 4 // variationDataSize(2) + tupleIndex(2) + peakTuple(2*2)
  const glyphDataHeaderSize = 4 + tupleCount * tupleHeaderSize

  const glyphData = new BinaryWriter(glyphDataHeaderSize + serializedSize)
  glyphData.u16(0x8000 | tupleCount) // SHARED_POINT_NUMBERS | count
  glyphData.u16(glyphDataHeaderSize) // offsetToSerializedData

  // Tuple 1: ROND peak=(1.0, 0.0) — square to circle
  glyphData.u16(rondPacked.length)
  glyphData.u16(0x8000)
  glyphData.i16(0x4000); glyphData.i16(0)

  // Tuple 2: PIXL grow peak=(0.0, 1.0) — bigger pixels
  glyphData.u16(sizeGrowPacked.length)
  glyphData.u16(0x8000)
  glyphData.i16(0); glyphData.i16(0x4000)

  // Tuple 3: PIXL shrink peak=(0.0, -1.0) — smaller pixels
  glyphData.u16(sizeShrinkPacked.length)
  glyphData.u16(0x8000)
  glyphData.i16(0); glyphData.i16(-0x4000)

  // Tuple 4: ROND×PIXL grow peak=(1.0, 1.0) — interaction correction
  glyphData.u16(interGrowPacked.length)
  glyphData.u16(0x8000)
  glyphData.i16(0x4000); glyphData.i16(0x4000)

  // Tuple 5: ROND×PIXL shrink peak=(1.0, -1.0) — interaction correction
  glyphData.u16(interShrinkPacked.length)
  glyphData.u16(0x8000)
  glyphData.i16(0x4000); glyphData.i16(-0x4000)

  // Serialized data
  glyphData.u8(0) // shared point numbers: 0 = all points
  for (const b of rondPacked) glyphData.u8(b)
  for (const b of sizeGrowPacked) glyphData.u8(b)
  for (const b of sizeShrinkPacked) glyphData.u8(b)
  for (const b of interGrowPacked) glyphData.u8(b)
  for (const b of interShrinkPacked) glyphData.u8(b)

  const glyphDataBytes = glyphData.bytes()

  // Build gvar table (short offsets like fontTools)
  const offsetsSize = (numGlyphs + 1) * 2
  const gvarHeaderSize = 20

  // Ensure glyph data is 2-byte aligned for short offsets
  const glyphDataLen = glyphDataBytes.length
  const paddedLen = glyphDataLen + (glyphDataLen % 2)

  const totalSize = gvarHeaderSize + offsetsSize + paddedLen
  const gvar = new BinaryWriter(totalSize)

  gvar.u16(1); gvar.u16(0) // version 1.0
  gvar.u16(2)               // axisCount
  gvar.u16(0)               // sharedTupleCount
  gvar.u32(gvarHeaderSize + offsetsSize) // offsetToSharedTuples
  gvar.u16(numGlyphs)
  gvar.u16(0)               // flags: short offsets
  gvar.u32(gvarHeaderSize + offsetsSize) // offsetToGlyphVariationDataArray

  // Offsets (short: actual offset / 2)
  const endHalf = paddedLen / 2
  gvar.u16(0) // glyph 0 start
  gvar.u16(0) // glyph 1 start
  for (let i = 2; i <= numGlyphs; i++) {
    gvar.u16(endHalf)
  }

  // Glyph variation data
  for (const b of glyphDataBytes) gvar.u8(b)
  if (glyphDataLen % 2) gvar.u8(0) // pad to 2-byte boundary

  return gvar.bytes()
}

// --- STAT table (required by Windows for variable fonts) ---

export function buildStat(rondNameId: number, pixlNameId: number): Uint8Array {
  // Version 1.1 with 2 design axes, no axis values
  const axisCount = 2
  const axisSize = 8 // tag(4) + nameID(2) + ordering(2)
  const headerSize = 20 // version(4) + designAxisSize(2) + designAxisCount(2) + designAxesOffset(4) + axisValueCount(2) + axisValuesOffset(4) + elidedFallbackNameID(2)
  const w = new BinaryWriter(headerSize + axisCount * axisSize)

  w.u16(1); w.u16(1)      // version 1.1
  w.u16(axisSize)           // designAxisSize
  w.u16(axisCount)          // designAxisCount
  w.u32(headerSize)         // designAxesOffset
  w.u16(0)                  // axisValueCount
  w.u32(0)                  // axisValuesOffset (none)
  w.u16(2)                  // elidedFallbackNameID (nameID 2 = "Regular")

  // Axis 0: ROND
  w.tag('ROND')
  w.u16(rondNameId)
  w.u16(0) // ordering

  // Axis 1: PIXL
  w.tag('PIXL')
  w.u16(pixlNameId)
  w.u16(1) // ordering

  return w.bytes()
}

export const pixelPointCount = PIXEL_PTS.length

export function variableGlyph(g: OutlineGlyph, index: number, scale: number) {
  if (index === 1) return encodePixelGlyph(scale)
  return encodeCompositeGlyph(1, g.pixels, g.xMin, g.yMin, g.xMax, g.yMax)
}
