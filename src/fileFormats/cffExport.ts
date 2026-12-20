import type { OutlineGlyph } from './openType'
import { BinaryWriter, postScriptName } from './ttfUtils'
import { operand, variableCharString, pixelSubroutine, variationStore, horizontalVariations } from './cffVariations'

function join(...blocks: Uint8Array[]): Uint8Array {
  const result = new Uint8Array(blocks.reduce((n, b) => n + b.length, 0))
  let offset = 0
  for (const block of blocks) {
    result.set(block, offset)
    offset += block.length
  }
  return result
}

// CFF INDEX offsets are one-based. Only the count changes size in CFF2.
function index(items: Uint8Array[], v2: boolean) {
  const size = items.reduce((n, b) => n + b.length, 0)
  const width = size < 255 ? 1 : size < 65535 ? 2 : size < 16777215 ? 3 : 4
  const w = new BinaryWriter((v2 ? 4 : 2) + 1 + width * (items.length + 1) + size)
  if (v2) w.u32(items.length)
  else w.u16(items.length)
  if (items.length) {
    w.u8(width)
    let offset = 1
    for (let i = 0; i <= items.length; i++) {
      for (let j = width - 1; j >= 0; j--) w.u8(offset >>> (8 * j))
      if (i < items.length) offset += items[i].length
    }
    for (const item of items) for (const b of item) w.u8(b)
  }
  return w.bytes()
}

// Fixed-size DICT operands let us compute the offsets in two passes.
function pointer(n: number) {
  return [29, n >>> 24, n >>> 16, n >>> 8, n]
}

function fontMatrix(units: number) {
  if (units === 1000) return []
  // DICT real numbers use packed decimal nibbles, A for '.' and F to finish.
  const digits = (1 / units).toFixed(12).replace(/0+$/, '').replace('.', 'a') + 'ff'
  const real = [30]
  for (let i = 0; i + 1 < digits.length; i += 2) real.push(parseInt(digits.slice(i, i + 2), 16))
  return [...real, 139, 139, ...real, 139, 139, 12, 7]
}

function staticCharString(g: OutlineGlyph, v2: boolean) {
  const out: number[] = []
  // CFF1 carries the advance before the first operator. CFF2 uses hmtx.
  if (!v2) operand(out, g.advanceWidth)
  let x = 0, y = 0
  for (const contour of g.contours) {
    // Reverse TrueType winding for PostScript. Closing the path is implicit.
    for (let i = contour.length - 1; i >= 0; i--) {
      const p = contour[i]
      if (i === contour.length - 1) {
        operand(out, p.x - x)
        operand(out, p.y - y)
        out.push(21) // rmoveto
      } else if (p.y === y) {
        operand(out, p.x - x)
        out.push(6) // hlineto
      } else {
        operand(out, p.y - y)
        out.push(7) // vlineto
      }
      x = p.x
      y = p.y
    }
  }
  if (!v2) out.push(14) // endchar
  if (out.length > 65535) throw new Error('Glyph is too complex for a PostScript CharString')
  return Uint8Array.from(out)
}

function cff1(glyphs: OutlineGlyph[], family: string, units: number, bounds: number[]) {
  if (glyphs.length > 65535 - 390) throw new Error('Too many glyph names for CFF')
  const encoder = new TextEncoder()
  const header = Uint8Array.of(1, 0, 4, 4)
  const names = index([encoder.encode(postScriptName(family))], false)
  const strings = index(glyphs.slice(1).map((_, i) => encoder.encode('g' + (i + 1))), false)
  const globalSubrs = index([], false)
  const charset = new BinaryWriter(1 + (glyphs.length - 1) * 2)
  charset.u8(0)
  for (let i = 1; i < glyphs.length; i++) charset.u16(390 + i) // custom SIDs start at 391
  const chars = index(glyphs.map(g => staticCharString(g, false)), false)
  function top(start: number) {
    return index([Uint8Array.from([
      ...fontMatrix(units), ...bounds.flatMap(pointer), 5, // FontBBox
      ...pointer(start), 15, // charset
      ...pointer(start + charset.length), 17, // CharStrings
      139, ...pointer(start + charset.length), 18, // empty Private DICT
    ])], false)
  }
  const start = header.length + names.length + top(0).length + strings.length + globalSubrs.length
  return join(header, names, top(start), strings, globalSubrs, charset.bytes(), chars)
}

function cff2(glyphs: OutlineGlyph[], units: number, variable: boolean, scale: number) {
  const subrs = index(variable ? [pixelSubroutine(scale)] : [], true)
  const store = variable ? variationStore() : new Uint8Array()
  const chars = index(glyphs.map(g => variable ? variableCharString(g, scale) : staticCharString(g, true)), true)
  function top(fd: number, cs: number) {
    return Uint8Array.from([
      ...fontMatrix(units),
      ...pointer(fd), 12, 36, // FDArray
      ...pointer(cs), 17,
      ...(variable ? [...pointer(fd - store.length), 24] : []), // vstore
    ])
  }
  // One Font DICT serves every glyph, so FDSelect can be omitted.
  const fd = 5 + top(0, 0).length + subrs.length + store.length
  const fdArray = index([Uint8Array.from([139, ...pointer(fd), 18])], true)
  const dict = top(fd, fd + fdArray.length)
  return join(Uint8Array.of(2, 0, 5, dict.length >>> 8, dict.length), dict, subrs, store, fdArray, chars)
}

export function cffTables(glyphs: OutlineGlyph[], format: 'cff' | 'cff2' | 'variableCff2',
  family: string, units: number, scale: number, bounds: number[]) {
  const maxp = new BinaryWriter(6)
  maxp.u32(0x00005000) // maxp 0.5
  maxp.u16(glyphs.length)
  const tables = [{ tag: 'maxp', data: maxp.bytes() }]
  if (format === 'cff') tables.push({ tag: 'CFF ', data: cff1(glyphs, family, units, bounds) })
  else tables.push({ tag: 'CFF2', data: cff2(glyphs, units, format === 'variableCff2', scale) })
  if (format === 'variableCff2') tables.push({ tag: 'HVAR', data: horizontalVariations(glyphs.length) })
  return tables
}
