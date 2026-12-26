import { bpr, getBit } from '../bitUtils'
import { cpToUnicode, isCharset } from '../charsets'
import type { FontConversionData } from '../fontLoad'
import { BinaryWriter, buildCmap, buildName, buildPost, assembleTtf } from './ttfUtils'
import { trueTypeTables } from './ttfExport'
import { buildFvar, buildStat } from './ttfVarExport'
import { cffTables } from './cffExport'
import { showPalette } from '../fontColor'
import { isGlyphEmpty } from './glyphUtils'
import { type ColorGlyph, buildColr, buildCpal, buildSvg, colorLayers } from './colorLayers'

// --- Pixel contour tracing ---

interface Pt { x: number; y: number }

function getPixelBit(data: Uint8Array, gi: number, bpr: number, bpg: number, x: number, y: number): boolean {
  return getBit(data, gi * bpg + y * bpr, x)
}

function traceGlyphContours(
  data: Uint8Array, gi: number,
  w: number, h: number, bpr: number, bpg: number,
): Pt[][] {
  const edgeMap = new Map<number, Pt[]>()
  const stride = w + 2
  const key = (x: number, y: number) => y * stride + x

  function isOn(px: number, py: number): boolean {
    if (px < 0 || px >= w || py < 0 || py >= h) return false
    return getPixelBit(data, gi, bpr, bpg, px, py)
  }

  function addEdge(fx: number, fy: number, tx: number, ty: number) {
    const k = key(fx, fy)
    let list = edgeMap.get(k)
    if (!list) { list = []; edgeMap.set(k, list) }
    list.push({ x: tx, y: ty })
  }

  // Horizontal edges
  for (let gy = 0; gy <= h; gy++) {
    for (let gx = 0; gx < w; gx++) {
      const above = isOn(gx, gy - 1)
      const below = isOn(gx, gy)
      if (above !== below) {
        if (below) addEdge(gx, gy, gx + 1, gy)
        else       addEdge(gx + 1, gy, gx, gy)
      }
    }
  }

  // Vertical edges
  for (let gx = 0; gx <= w; gx++) {
    for (let gy = 0; gy < h; gy++) {
      const left = isOn(gx - 1, gy)
      const right = isOn(gx, gy)
      if (left !== right) {
        if (left) addEdge(gx, gy, gx, gy + 1)
        else      addEdge(gx, gy + 1, gx, gy)
      }
    }
  }

  // Trace contours, preferring right turns at ambiguous junctions
  const contours: Pt[][] = []

  while (edgeMap.size > 0) {
    const firstKey = edgeMap.keys().next().value!
    const firstTargets = edgeMap.get(firstKey)!
    const start = firstTargets[0]
    const sy = Math.floor(firstKey / stride)
    const sx = firstKey - sy * stride
    const contour: Pt[] = [{ x: sx, y: sy }]

    let cx = sx, cy = sy
    let prevDx = start.x - sx, prevDy = start.y - sy

    firstTargets.splice(0, 1)
    if (firstTargets.length === 0) edgeMap.delete(firstKey)
    cx = start.x; cy = start.y

    while (cx !== sx || cy !== sy) {
      contour.push({ x: cx, y: cy })
      const k = key(cx, cy)
      const targets = edgeMap.get(k)
      if (!targets || targets.length === 0) break

      let bestIdx = 0
      if (targets.length > 1) {
        let bestScore = -1
        for (let i = 0; i < targets.length; i++) {
          const odx = targets[i].x - cx
          const ody = targets[i].y - cy
          const cross = prevDx * ody - prevDy * odx
          const dot = prevDx * odx + prevDy * ody
          let score: number
          if (cross < 0) score = 3
          else if (cross === 0 && dot > 0) score = 2
          else if (cross > 0) score = 1
          else score = 0
          if (score > bestScore) { bestScore = score; bestIdx = i }
        }
      }

      const next = targets[bestIdx]
      targets.splice(bestIdx, 1)
      if (targets.length === 0) edgeMap.delete(k)

      prevDx = next.x - cx
      prevDy = next.y - cy
      cx = next.x
      cy = next.y
    }

    if (contour.length >= 3) contours.push(contour)
  }

  // Remove collinear points
  return contours.map(c => {
    if (c.length < 3) return c
    const out: Pt[] = []
    for (let i = 0; i < c.length; i++) {
      const prev = c[(i - 1 + c.length) % c.length]
      const curr = c[i]
      const next = c[(i + 1) % c.length]
      if (curr.x - prev.x !== next.x - curr.x || curr.y - prev.y !== next.y - curr.y) {
        out.push(curr)
      }
    }
    return out.length >= 3 ? out : c
  })
}

export interface OutlineGlyph {
  sourceIndex?: number
  pixels: Pt[]
  contours: Pt[][]  // font coordinates
  xMin: number; yMin: number; xMax: number; yMax: number
  advanceWidth: number
  lsb: number
}

export type OutlineFormat = 'ttf' | 'variableTtf' | 'cff' | 'cff2' | 'variableCff2'

function character(font: FontConversionData, i: number) {
  const explicit = font.encodings?.[i]
  if (explicit != null && explicit >= 0) return explicit
  const code = font.startChar + i
  if (code < 0 || code > 0x10ffff) return -1
  return isCharset(font.detectedCharset) ? cpToUnicode(code, font.detectedCharset).codePointAt(0) ?? -1 : code
}

function emptyGlyph(advanceWidth: number): OutlineGlyph {
  return { pixels: [], contours: [], xMin: 0, yMin: 0, xMax: 0, yMax: 0, advanceWidth, lsb: 0 }
}

/** Outline of one glyph of packed pixels, in font coordinates. */
function traceGlyph(data: Uint8Array, gi: number, w: number, h: number, scale: number, ascent: number) {
  return traceGlyphContours(data, gi, w, h, bpr(w), bpr(w) * h)
    .map(c => c.map(p => ({ x: p.x * scale, y: ascent - p.y * scale })))
}

function setBounds(g: OutlineGlyph, points: Pt[], radius = 0) {
  if (!points.length) return
  g.xMin = g.yMin = 32767
  g.xMax = g.yMax = -32768
  for (const p of points) {
    g.xMin = Math.min(g.xMin, p.x - radius)
    g.xMax = Math.max(g.xMax, p.x + radius)
    g.yMin = Math.min(g.yMin, p.y - radius)
    g.yMax = Math.max(g.yMax, p.y + radius)
  }
  g.lsb = g.xMin
}

/** The stacked shapes that color one glyph, bottom first. */
export function traceColorLayers(font: FontConversionData, base: OutlineGlyph, scale: number, ascent: number) {
  const { color, glyphWidth: w, glyphHeight: h } = font
  if (!color || base.sourceIndex === undefined) return []
  return colorLayers(font, color, base.sourceIndex).map(({ index, ink, whole }) =>
    ({ index, whole, contours: traceGlyph(ink, 0, w, h, scale, ascent) }))
}

/**
 * Add a glyph for each color layer and return the tables that stack them. The
 * original glyphs stay as they are, for apps that don't draw color.
 */
function addColorLayers(font: FontConversionData, glyphs: OutlineGlyph[], scale: number, ascent: number, svg: boolean) {
  if (!font.color) return []
  // SVG drawings hold a single palette, which should be the one that COLR starts with
  const color = showPalette(font.color, 0)
  const colored: ColorGlyph[] = []
  glyphs.slice().forEach((base, glyphId) => {
    const layers = traceColorLayers(font, base, scale, ascent).map(layer => {
      if (layer.whole) return { glyphId, index: layer.index }
      // Layers must have the advance of the glyph they belong to.
      const g = emptyGlyph(base.advanceWidth)
      g.contours = layer.contours
      setBounds(g, g.contours.flat())
      glyphs.push(g)
      return { glyphId: glyphs.length - 1, index: layer.index }
    })
    if (layers.length) colored.push({ glyphId, layers })
  })
  if (glyphs.length > 65535) throw new Error('Too many color layers for outline export')
  if (!colored.length) return []
  return [
    { tag: 'COLR', data: buildColr(colored, color) },
    { tag: 'CPAL', data: buildCpal(color) },
    ...(svg ? [{ tag: 'SVG ', data: buildSvg(colored, color, id => glyphs[id].contours) }] : []),
  ]
}

/** Trace in font coordinates for compiled fonts and editable sources. */
export function buildOutlines(font: FontConversionData, mode: 'static' | 'variableTtf' | 'variableCff2' = 'static') {
  const { glyphWidth: w, glyphHeight: h, glyphCount: count, fontData: data } = font
  const variable = mode !== 'static'
  const rowBytes = bpr(w)
  // Each pixel needs an integral center. Keep the em within 16384 units
  // and every x coordinate within the signed 16-bit outline range.
  const scale = 2 * Math.min(50, Math.floor(8192 / h), Math.floor(16383 / w))
  if (!count || count + (mode === 'variableTtf' ? 2 : 1) > 65535)
    throw new Error('Too many or too few glyphs for outline export')
  if (scale < 2 || w < 1 || h < 1 || data.length !== count * rowBytes * h ||
      font.baseline < 0 || font.baseline > h)
    throw new Error('Invalid outline font dimensions or baseline')
  const unitsPerEm = h * scale
  // The editor and BDF import also allow a baseline at the bottom edge.
  const ascent = Math.min(font.baseline + 1, h) * scale
  const descent = unitsPerEm - ascent
  const fixed = font.spacingMode !== 'proportional'
  const family = (font.fontName || 'Ch8ter') + (variable ? ' Variable' : '')
  const glyphs = [emptyGlyph(w * scale)] // .notdef
  const half = scale / 2
  if (mode === 'variableTtf') {
    // The TrueType composites reference this single variable square.
    glyphs.push({ ...emptyGlyph(w * scale), xMin: -half, yMin: -half, xMax: half, yMax: half, lsb: -half })
  }
  const mapping = new Map<number, number>()
  const glyphBytes = rowBytes * h
  for (let i = 0; i < count; i++) {
    const gm = font.glyphMeta?.[i]
    // Retain intentionally blank glyphs and artwork added to previously missing slots.
    if (font.populated && !font.populated.has(i) && !gm && isGlyphEmpty(data, i * glyphBytes, glyphBytes)) continue
    const code = character(font, i)
    if (code >= 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) && !mapping.has(code))
      mapping.set(code, glyphs.length)
    const boxWidth = gm?.bbx?.[0] || w
    const width = fixed ? w : (gm?.dwidth?.[0] ?? boxWidth)
    const advance = Math.round(width * scale)
    if (advance < 0 || advance > 32767) throw new Error('Glyph advance exceeds the outline export range')
    const g = { ...emptyGlyph(advance), sourceIndex: i }
    if (variable) {
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (getBit(data, (i * h + y) * rowBytes, x))
            g.pixels.push({ x: x * scale + half, y: ascent - y * scale - half })
        }
      }
    } else {
      g.contours = traceGlyph(data, i, w, h, scale, ascent)
    }
    setBounds(g, variable ? g.pixels : g.contours.flat(), variable ? half : 0)
    glyphs.push(g)
  }
  return { glyphs, mapping, family, scale, unitsPerEm, ascent, descent, fixed }
}

/** `svg` adds the colors a second time as SVG drawings, which Adobe apps read. */
export function writeOpenType(font: FontConversionData, format: OutlineFormat, svg = false): ArrayBuffer {
  const { xHeight = 0, capHeight = 0 } = font
  const variable = format === 'variableTtf' || format === 'variableCff2'
  const trueType = format === 'ttf' || format === 'variableTtf'
  const { glyphs, mapping, family, scale, unitsPerEm, ascent, descent, fixed } =
    buildOutlines(font, variable ? format : 'static')
  const lineGap = 0
  const locaFormat = trueType ? 1 : 0
  const unicodeMap = Array.from(mapping, ([unicode, glyphId]) => ({ unicode, glyphId }))
  const ink = glyphs.filter(g => g.xMax > g.xMin)
  if (!ink.length) ink.push(glyphs[0])
  const fontXMin = Math.min(...ink.map(g => g.xMin))
  const fontXMax = Math.max(...ink.map(g => g.xMax))
  const fontYMin = Math.min(...ink.map(g => g.yMin))
  const fontYMax = Math.max(...ink.map(g => g.yMax))
  const minRight = Math.min(...ink.map(g => g.advanceWidth - g.xMax))
  const maxAdvance = Math.max(...glyphs.map(g => g.advanceWidth))
  const widths = glyphs.slice(format === 'variableTtf' ? 2 : 1).map(g => g.advanceWidth).filter(Boolean)
  const averageAdvance = Math.round(widths.reduce((a, b) => a + b, 0) / (widths.length || 1))
  // The pixels of a variable font shrink and would uncover the layers beneath,
  // so those stay in one color.
  const colorTables = variable ? [] : addColorLayers(font, glyphs, scale, ascent, svg)

  // Build hmtx table
  const hmtxWriter = new BinaryWriter(glyphs.length * 4)
  for (const g of glyphs) {
    hmtxWriter.u16(g.advanceWidth)
    hmtxWriter.i16(g.lsb)
  }
  const hmtxTable = hmtxWriter.bytes()

  // Build head table
  const now = new Date(0) // reproducible exports
  const headWriter = new BinaryWriter(54)
  headWriter.u16(1); headWriter.u16(0)   // majorVersion, minorVersion
  headWriter.fixed(1.0)                   // fontRevision
  headWriter.u32(0)                       // checksumAdjustment (filled later)
  headWriter.u32(0x5F0F3CF5)             // magicNumber
  headWriter.u16(0x000B)                  // flags (baseline at y=0, lsb at x=0, ppem=integer)
  headWriter.u16(unitsPerEm)
  headWriter.datetime(now)                // created
  headWriter.datetime(now)                // modified
  headWriter.i16(fontXMin)
  headWriter.i16(fontYMin)
  headWriter.i16(fontXMax)
  headWriter.i16(fontYMax)
  headWriter.u16(0)                       // macStyle (regular)
  headWriter.u16(8)                       // lowestRecPPEM
  headWriter.i16(2)                       // fontDirectionHint
  headWriter.i16(locaFormat)              // indexToLocFormat
  headWriter.i16(0)                       // glyphDataFormat
  const headTable = headWriter.bytes()

  // Build hhea table
  const hheaWriter = new BinaryWriter(36)
  hheaWriter.u16(1); hheaWriter.u16(0)   // majorVersion, minorVersion
  hheaWriter.i16(ascent)                  // ascender
  hheaWriter.i16(-descent)                // descender
  hheaWriter.i16(lineGap)                 // lineGap
  hheaWriter.u16(maxAdvance)              // advanceWidthMax
  hheaWriter.i16(fontXMin)                // minLeftSideBearing
  hheaWriter.i16(minRight)                // minRightSideBearing
  hheaWriter.i16(fontXMax)               // xMaxExtent
  hheaWriter.i16(1)                       // caretSlopeRise
  hheaWriter.i16(0)                       // caretSlopeRun
  hheaWriter.i16(0)                       // caretOffset
  hheaWriter.i16(0); hheaWriter.i16(0)   // reserved
  hheaWriter.i16(0); hheaWriter.i16(0)   // reserved
  hheaWriter.i16(0)                       // metricDataFormat
  hheaWriter.u16(glyphs.length)           // numberOfHMetrics
  const hheaTable = hheaWriter.bytes()

  // Build OS/2 table (version 4)
  const os2Writer = new BinaryWriter(96)
  os2Writer.u16(4)                        // version
  os2Writer.i16(averageAdvance)           // xAvgCharWidth
  os2Writer.u16(400)                      // usWeightClass (Regular)
  os2Writer.u16(5)                        // usWidthClass (Medium)
  os2Writer.u16(0)                        // fsType
  os2Writer.i16(Math.round(unitsPerEm * 0.6))  // ySubscriptXSize
  os2Writer.i16(Math.round(unitsPerEm * 0.7))  // ySubscriptYSize
  os2Writer.i16(0)                        // ySubscriptXOffset
  os2Writer.i16(Math.round(unitsPerEm * 0.14)) // ySubscriptYOffset
  os2Writer.i16(Math.round(unitsPerEm * 0.6))  // ySuperscriptXSize
  os2Writer.i16(Math.round(unitsPerEm * 0.7))  // ySuperscriptYSize
  os2Writer.i16(0)                        // ySuperscriptXOffset
  os2Writer.i16(Math.round(unitsPerEm * 0.48)) // ySuperscriptYOffset
  os2Writer.i16(Math.round(scale * 0.5)) // yStrikeoutSize
  os2Writer.i16(Math.round(ascent * 0.44)) // yStrikeoutPosition
  os2Writer.i16(0)                        // sFamilyClass
  // panose (10 bytes)
  const panose = [2, 0, 5, fixed ? 9 : 0, 0, 0, 0, 0, 0, 0]
  for (const b of panose) os2Writer.u8(b)
  // ulUnicodeRange (16 bytes) — basic Latin
  os2Writer.u32(1); os2Writer.u32(0); os2Writer.u32(0); os2Writer.u32(0)
  // achVendID
  os2Writer.tag('    ')
  os2Writer.u16(0x0040)                   // fsSelection (Regular)
  // usFirstCharIndex, usLastCharIndex
  const unicodes = unicodeMap.map(e => e.unicode)
  os2Writer.u16(Math.min(65535, ...unicodes))
  os2Writer.u16(Math.min(0xFFFF, Math.max(0, ...unicodes)))
  os2Writer.i16(ascent)                   // sTypoAscender
  os2Writer.i16(-descent)                 // sTypoDescender
  os2Writer.i16(lineGap)                  // sTypoLineGap
  os2Writer.u16(ascent)                   // usWinAscent
  os2Writer.u16(descent)                  // usWinDescent
  // ulCodePageRange (8 bytes)
  os2Writer.u32(1); os2Writer.u32(0)      // Latin 1
  os2Writer.i16(xHeight > 0 ? xHeight * scale : Math.round(ascent * 0.7))
  os2Writer.i16(capHeight > 0 ? capHeight * scale : ascent)
  os2Writer.u16(0)                        // usDefaultChar
  os2Writer.u16(0x20)                     // usBreakChar (space)
  os2Writer.u16(1)                        // usMaxContext
  const os2Table = os2Writer.bytes()

  const extraNames = variable ? [
    { id: 256, value: 'Roundness' }, { id: 257, value: 'Pixel Size' },
    { id: 258, value: 'Pixel' }, { id: 259, value: 'Printer' },
  ] : []
  const tables = trueType
    ? trueTypeTables(glyphs, variable, scale)
    : cffTables(glyphs, format, family, unitsPerEm, scale, [fontXMin, fontYMin, fontXMax, fontYMax])
  if (variable) tables.push(
    { tag: 'fvar', data: buildFvar(256, 257, [258, 259]) },
    { tag: 'STAT', data: buildStat(256, 257) },
  )
  return assembleTtf([
    ...tables,
    ...colorTables,
    { tag: 'cmap', data: buildCmap(unicodeMap) },
    { tag: 'name', data: buildName(family, 'Regular', extraNames) },
    { tag: 'post', data: buildPost(fixed) },
    { tag: 'head', data: headTable },
    { tag: 'hhea', data: hheaTable },
    { tag: 'hmtx', data: hmtxTable },
    { tag: 'OS/2', data: os2Table },
  ])
}
