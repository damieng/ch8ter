import { variableGlyph, pixelPointCount, buildGvar } from './ttfVarExport'
import { BinaryWriter } from './ttfUtils'
import type { OutlineGlyph } from './openType'

function encodeGlyf(glyph: OutlineGlyph): Uint8Array {
  if (glyph.contours.length === 0) {
    // Empty glyph (e.g., space)
    return new Uint8Array(0)
  }

  // Calculate size: header + endPts + instructionLen + flags + coordinates
  const totalPoints = glyph.contours.reduce((s, c) => s + c.length, 0)
  // Generous estimate
  const w = new BinaryWriter(10 + glyph.contours.length * 2 + 2 + totalPoints * 5 + 4)

  // Header
  w.i16(glyph.contours.length)  // numberOfContours
  w.i16(glyph.xMin)
  w.i16(glyph.yMin)
  w.i16(glyph.xMax)
  w.i16(glyph.yMax)

  // endPtsOfContours
  let ptIdx = -1
  for (const contour of glyph.contours) {
    ptIdx += contour.length
    w.u16(ptIdx)
  }

  // Instructions
  w.u16(0) // instructionLength = 0

  // Flatten points
  const allPts = glyph.contours.flat()

  // Encode flags and coordinates
  // All our points are on-curve. Use simple delta encoding.
  const flags: number[] = []
  const xDeltas: number[] = []
  const yDeltas: number[] = []

  let prevX = 0, prevY = 0
  for (const pt of allPts) {
    const dx = pt.x - prevX
    const dy = pt.y - prevY
    prevX = pt.x
    prevY = pt.y

    let flag = 0x01 // ON_CURVE_POINT

    // X coordinate flags
    if (dx === 0) {
      flag |= 0x10 // X_IS_SAME (repeat previous, i.e., delta=0)
    } else if (dx >= -255 && dx <= 255) {
      flag |= 0x02 // X_SHORT_VECTOR
      if (dx > 0) flag |= 0x10 // positive
    }

    // Y coordinate flags
    if (dy === 0) {
      flag |= 0x20 // Y_IS_SAME
    } else if (dy >= -255 && dy <= 255) {
      flag |= 0x04 // Y_SHORT_VECTOR
      if (dy > 0) flag |= 0x20 // positive
    }

    flags.push(flag)
    xDeltas.push(dx)
    yDeltas.push(dy)
  }

  // Write flags (no RLE for simplicity)
  for (const f of flags) w.u8(f)

  // Write x coordinates
  for (let i = 0; i < allPts.length; i++) {
    const dx = xDeltas[i]
    if (dx === 0) continue // X_IS_SAME, nothing written
    if (flags[i] & 0x02) {
      w.u8(Math.abs(dx)) // short vector
    } else {
      w.i16(dx)
    }
  }

  // Write y coordinates
  for (let i = 0; i < allPts.length; i++) {
    const dy = yDeltas[i]
    if (dy === 0) continue
    if (flags[i] & 0x04) {
      w.u8(Math.abs(dy))
    } else {
      w.i16(dy)
    }
  }

  return w.bytes()
}

export function trueTypeTables(glyphs: OutlineGlyph[], variable: boolean, scale: number) {
  const loca = new BinaryWriter(4 * (glyphs.length + 1))
  let length = 0
  let maxPoints = 0, maxContours = 0, maxComponents = 0
  const records = glyphs.map((g, i) => {
    loca.u32(length)
    const points = g.contours.reduce((n, c) => n + c.length, 0)
    maxPoints = Math.max(maxPoints, points)
    maxContours = Math.max(maxContours, g.contours.length)
    maxComponents = Math.max(maxComponents, g.pixels.length)
    const bytes = variable ? variableGlyph(g, i, scale) : encodeGlyf(g)
    length += Math.ceil(bytes.length / 4) * 4
    return bytes
  })
  loca.u32(length)
  const glyf = new BinaryWriter(length)
  for (const record of records) {
    for (const b of record) glyf.u8(b)
    glyf.pad(4)
  }
  if (variable) {
    maxPoints = pixelPointCount
    maxContours = 1
  }
  if (maxPoints > 65535 || maxContours > 32767 || maxComponents * pixelPointCount > 65535)
    throw new Error('Glyph exceeds the TrueType outline limit')
  const maxp = new BinaryWriter(32)
  maxp.fixed(1)
  maxp.u16(glyphs.length)
  maxp.u16(maxPoints)
  maxp.u16(maxContours)
  maxp.u16(maxComponents * pixelPointCount)
  maxp.u16(maxComponents)
  maxp.u16(1) // maxZones
  maxp.u16(0) // maxTwilightPoints
  maxp.u16(0) // maxStorage
  maxp.u16(1) // maxFunctionDefs
  maxp.u16(0) // maxInstructionDefs
  maxp.u16(2) // maxStackElements
  maxp.u16(0) // maxSizeOfInstructions (no per-glyph instructions)
  maxp.u16(maxComponents)
  maxp.u16(variable ? 1 : 0)
  const tables = [
    // The source is already grid-aligned. Without a font program FreeType
    // may auto-hint the pixel components as if they were Latin stems.
    // Function 0 sets INSTCTRL selector 1 (inhibit grid fitting) from prep.
    { tag: 'fpgm', data: Uint8Array.of(0xb0, 0, 0x2c, 0xb1, 1, 1, 0x8e, 0x2d) },
    { tag: 'prep', data: Uint8Array.of(0xb0, 0, 0x2b) }, // PUSHB 0, CALL
    { tag: 'glyf', data: glyf.bytes() },
    { tag: 'loca', data: loca.bytes() },
    { tag: 'maxp', data: maxp.bytes() },
  ]
  if (variable) tables.push({ tag: 'gvar', data: buildGvar(glyphs.length, scale) })
  return tables
}
