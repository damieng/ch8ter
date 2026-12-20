// PNG bitmap font import — detection and glyph extraction

import { bpr, setBit } from '../bitUtils'

export interface PngImportSettings {
  scale: number
  glyphWidth: number
  glyphHeight: number
  /** Spacing is measured in PNG pixels, independent of glyph scaling. */
  gapX: number
  gapY: number
  borderX: number
  borderY: number
}

export interface PngImportResult {
  fontData: Uint8Array
  glyphWidth: number
  glyphHeight: number
  startChar: number
  glyphCount: number
  populated: Set<number>
}

// Get ImageData from a loaded image
export function imageToData(img: HTMLImageElement): ImageData {
  const c = document.createElement('canvas')
  c.width = img.naturalWidth
  c.height = img.naturalHeight
  const ctx = c.getContext('2d')!
  ctx.drawImage(img, 0, 0)
  return ctx.getImageData(0, 0, c.width, c.height)
}

// Check if the image has significant transparency (background is transparent)
function hasTransparentBackground(data: ImageData): boolean {
  const w = data.width, h = data.height
  const stride = Math.max(1, Math.floor(Math.sqrt(w * h / 10000)))
  let transparent = 0, total = 0
  for (let y = 0; y < h; y += stride) {
    for (let x = 0; x < w; x += stride) {
      total++
      if (data.data[(y * w + x) * 4 + 3] < 128) transparent++
    }
  }
  return transparent > total * 0.2
}

// Find the most common opaque color in the image (= background for an opaque font sheet).
function getBackgroundColor(data: ImageData): [number, number, number] {
  const w = data.width, h = data.height
  const counts = new Map<string, { r: number; g: number; b: number; count: number }>()
  const stride = Math.max(1, Math.floor(Math.sqrt(w * h / 10000)))

  for (let y = 0; y < h; y += stride) {
    for (let x = 0; x < w; x += stride) {
      const i = (y * w + x) * 4
      if (data.data[i + 3] < 128) continue
      const r = data.data[i], g = data.data[i + 1], b = data.data[i + 2]
      const key = `${r >> 4},${g >> 4},${b >> 4}`
      const entry = counts.get(key)
      if (entry) { entry.r += r; entry.g += g; entry.b += b; entry.count++ }
      else counts.set(key, { r, g, b, count: 1 })
    }
  }

  let best = { r: 255, g: 255, b: 255, count: 0 }
  for (const v of counts.values()) if (v.count > best.count) best = v
  if (best.count === 0) return [255, 255, 255]
  return [Math.round(best.r / best.count), Math.round(best.g / best.count), Math.round(best.b / best.count)]
}

// Is this pixel foreground (part of a glyph)?
function isForeground(data: ImageData, x: number, y: number, transparentBg: boolean, bg: [number, number, number]): boolean {
  if (x < 0 || x >= data.width || y < 0 || y >= data.height) return false
  const i = (y * data.width + x) * 4
  const a = data.data[i + 3]
  if (transparentBg) {
    // Transparent background: any opaque pixel is foreground
    return a >= 128
  }
  // Opaque background: foreground = not matching background color
  if (a < 128) return false
  const r = data.data[i], g = data.data[i + 1], b = data.data[i + 2]
  return Math.abs(r - bg[0]) + Math.abs(g - bg[1]) + Math.abs(b - bg[2]) >= 120
}

// Is this pixel background? (inverse of isForeground, used for border/gap detection)
function isBackground(data: ImageData, x: number, y: number, bg: [number, number, number]): boolean {
  if (x < 0 || x >= data.width || y < 0 || y >= data.height) return true
  const i = (y * data.width + x) * 4
  const a = data.data[i + 3]
  if (a < 128) return true
  const r = data.data[i], g = data.data[i + 1], b = data.data[i + 2]
  return Math.abs(r - bg[0]) + Math.abs(g - bg[1]) + Math.abs(b - bg[2]) < 120
}

// Check if an entire row is background
function isUniformRow(data: ImageData, y: number, bg: [number, number, number]): boolean {
  for (let x = 0; x < data.width; x++) {
    if (!isBackground(data, x, y, bg)) return false
  }
  return true
}

// Check if an entire column is background
function isUniformCol(data: ImageData, x: number, bg: [number, number, number]): boolean {
  for (let y = 0; y < data.height; y++) {
    if (!isBackground(data, x, y, bg)) return false
  }
  return true
}

// Detect border: count uniform rows/cols from edges
// Only counts as border if both edges match AND it's a small fraction of the image.
// A simple font PNG with no border has glyphs starting at edge — we must not
// mistake empty glyph rows (like space char) for border.
function detectBorder(data: ImageData, bg: [number, number, number]): { borderX: number; borderY: number } {
  // Cap border at 10% of each dimension — real borders are small
  const maxBorderY = Math.floor(data.height * 0.1)
  const maxBorderX = Math.floor(data.width * 0.1)

  let borderYTop = 0
  for (let y = 0; y < Math.min(data.height, maxBorderY + 1); y++) {
    if (isUniformRow(data, y, bg)) borderYTop++
    else break
  }
  let borderYBottom = 0
  for (let y = data.height - 1; y >= Math.max(0, data.height - maxBorderY - 1); y--) {
    if (isUniformRow(data, y, bg)) borderYBottom++
    else break
  }
  // Only count border if both sides have some, and take the smaller
  let borderY = Math.min(borderYTop, borderYBottom)
  if (borderY > maxBorderY) borderY = 0

  let borderXLeft = 0
  for (let x = 0; x < Math.min(data.width, maxBorderX + 1); x++) {
    if (isUniformCol(data, x, bg)) borderXLeft++
    else break
  }
  let borderXRight = 0
  for (let x = data.width - 1; x >= Math.max(0, data.width - maxBorderX - 1); x--) {
    if (isUniformCol(data, x, bg)) borderXRight++
    else break
  }
  let borderX = Math.min(borderXLeft, borderXRight)
  if (borderX > maxBorderX) borderX = 0

  return { borderX, borderY }
}

// Detect grid separator gaps by finding uniform row/col runs within the content area
function detectGap(data: ImageData, bg: [number, number, number], borderX: number, borderY: number): { gapX: number; gapY: number } {
  const contentW = data.width - borderX * 2
  const contentH = data.height - borderY * 2

  // Scan columns for vertical gap lines
  function findGapSize(horizontal: boolean): number {
    const len = horizontal ? contentW : contentH
    const start = horizontal ? borderX : borderY

    // Find runs of uniform lines after the first content
    let inContent = false
    let gapStart = -1
    const gaps: number[] = []

    for (let i = 0; i < len; i++) {
      const pos = start + i
      const uniform = horizontal
        ? isUniformCol(data, pos, bg)
        : isUniformRow(data, pos, bg)

      if (!uniform) {
        if (gapStart >= 0 && inContent) {
          gaps.push(i - gapStart)
        }
        gapStart = -1
        inContent = true
      } else if (inContent && gapStart < 0) {
        gapStart = i
      }
    }
    if (gapStart >= 0 && inContent) gaps.push(len - gapStart)

    if (gaps.length < 2) return 0
    // Find most common gap size
    const freq = new Map<number, number>()
    for (const g of gaps) freq.set(g, (freq.get(g) ?? 0) + 1)
    let bestGap = 0, bestCount = 0
    for (const [g, c] of freq) if (c > bestCount) { bestGap = g; bestCount = c }
    return bestGap
  }

  return { gapX: findGapSize(true), gapY: findGapSize(false) }
}

// Pixel colour as a comparable key; every transparent pixel is the same colour.
function colourKey(data: ImageData, x: number, y: number): number {
  const i = (y * data.width + x) * 4
  if (data.data[i + 3] < 128) return -1
  return (data.data[i] << 16) | (data.data[i + 1] << 8) | data.data[i + 2]
}

/** Keep the menu bounded for truecolor sheets. Pick can sample any other pixel. */
export function pngPalette(data: ImageData): number[] {
  const colors = new Set<number>()
  for (let y = 0; y < data.height; y++) {
    for (let x = 0; x < data.width; x++) {
      colors.add(colourKey(data, x, y))
      if (colors.size > 256) break
    }
    if (colors.size > 256) break
  }
  // Transparency counts as one background, never as selectable ink.
  if (colors.size <= 2) return []
  colors.delete(-1)
  return [...colors].slice(0, 256)
}

/** Read the source, not the zoomed canvas with its grid and checkerboard. */
export function pngColorAt(data: ImageData, x: number, y: number): number | null {
  if (x < 0 || y < 0 || x >= data.width || y >= data.height) return null
  const color = colourKey(data, Math.floor(x), Math.floor(y))
  return color === -1 ? null : color
}

export function hasPngColor(data: ImageData, color: number): boolean {
  for (let y = 0; y < data.height; y++) {
    for (let x = 0; x < data.width; x++) {
      if (colourKey(data, x, y) === color) return true
    }
  }
  return false
}

// Detect integer upscaling: the largest s for which every s x s block of the
// content area is one flat colour. Antialiased or 1px-outlined art fails this
// at once, so it only fires on sheets that really were enlarged.
function detectScale(data: ImageData, bg: [number, number, number], borderX: number, borderY: number, transparentBg: boolean): number {
  const w = data.width - borderX * 2
  const h = data.height - borderY * 2
  let anyInk = false
  scan:
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (isForeground(data, borderX + x, borderY + y, transparentBg, bg)) { anyInk = true; break scan }
    }
  }
  if (!anyInk) return 1

  for (let s = 8; s >= 2; s--) {
    const bw = Math.floor(w / s), bh = Math.floor(h / s)
    if (bw < 2 || bh < 2) continue
    let flat = true
    blocks:
    for (let by = 0; by < bh; by++) {
      for (let bx = 0; bx < bw; bx++) {
        const x0 = borderX + bx * s, y0 = borderY + by * s
        const ref = colourKey(data, x0, y0)
        for (let dy = 0; dy < s; dy++) {
          for (let dx = 0; dx < s; dx++) {
            if (colourKey(data, x0 + dx, y0 + dy) !== ref) { flat = false; break blocks }
          }
        }
      }
    }
    if (flat) return s
  }
  return 1
}

/** A glyph cell pitch found along one axis. */
interface Pitch { cell: number; gap: number; cuts: number }

/**
 * Find the cell pitch along one axis by laying candidate grids over the sheet
 * and seeing how many lit pixels each one cuts through.
 *
 * `mask` is the sheet at font-pixel resolution (1 = ink). For a candidate pitch
 * P the grid lines sit between pixels P, 2P, 3P... A line that falls between
 * glyphs touches no strokes; a line through the middle of glyphs cuts many (a
 * lit pixel on both sides of it). So the right pitch scores a "cut rate" near
 * zero, a pitch that is too small slices through glyphs, and too large merely
 * lumps several glyphs per cell.
 *
 * A few cuts are legitimate (box-drawing and block characters run into their
 * neighbours), so the rate is compared with the sheet's overall stroke
 * stickiness, and any pitch close to the best is accepted, taking the smallest.
 * Where P does not divide the length, the shortfall is a gap between cells (the
 * last cell has no gap after it), and those gap columns must be entirely blank.
 *
 * Returns null when there is too little ink to judge.
 */
function detectPitch(mask: Uint8Array, width: number, height: number, horizontal: boolean): Pitch | null {
  const len = horizontal ? width : height
  const across = horizontal ? height : width
  const at = (p: number, o: number) => (horizontal ? mask[o * width + p] : mask[p * width + o])

  // Per line: ink on it, and (for the boundary between p-1 and p) pixel pairs
  // that are lit on both sides / on either side.
  const ink = new Float64Array(len)
  const both = new Float64Array(len)
  const either = new Float64Array(len)
  for (let p = 0; p < len; p++) {
    for (let o = 0; o < across; o++) {
      const cur = at(p, o)
      ink[p] += cur
      if (p > 0) {
        const prev = at(p - 1, o)
        if (prev && cur) both[p]++
        if (prev || cur) either[p]++
      }
    }
  }
  let totalBoth = 0, totalEither = 0
  for (let p = 1; p < len; p++) { totalBoth += both[p]; totalEither += either[p] }
  if (totalEither < 20) return null
  const stickiness = totalBoth / totalEither
  if (stickiness < 0.05) return null // isolated dots: nothing to measure strokes with

  interface Candidate { pitch: number; gap: number; cuts: number; cellInk: number[] }
  const candidates: Candidate[] = []
  for (let pitch = 3; pitch <= len / 2; pitch++) {
    const cells = Math.ceil(len / pitch)
    const gap = cells * pitch - len
    if (cells < 3 || gap > Math.min(4, pitch - 2)) continue

    let cuts = 0
    let ok = true
    if (gap > 0) {
      // Every cell but the last ends in `gap` columns that must be empty
      for (let k = 0; k < cells - 1 && ok; k++) {
        for (let g = 1; g <= gap; g++) if (ink[(k + 1) * pitch - g] > 0) { ok = false; break }
      }
    } else {
      let b = 0, e = 0
      for (let p = pitch; p < len; p += pitch) { b += both[p]; e += either[p] }
      cuts = e > 0 ? b / e / stickiness : 0
    }
    if (!ok) continue

    const cellInk: number[] = []
    for (let k = 0; k < cells; k++) {
      let n = 0
      for (let p = k * pitch; p < Math.min(len, (k + 1) * pitch); p++) n += ink[p]
      cellInk.push(n)
    }
    candidates.push({ pitch, gap, cuts, cellInk })
  }
  if (candidates.length === 0) return null

  const best = Math.min(...candidates.map(c => c.cuts))
  const accepted = candidates.filter(c => c.cuts <= Math.min(0.3, best + 0.15))
  if (accepted.length === 0) return null
  let pick = accepted[0] // ascending pitch: smallest first

  // Glyphs narrower than half the real cell make half-size grids look clean
  // too. Those give themselves away: of every m consecutive cells only one ever
  // has any ink (the others hold just the odd overhang).
  const lopsided = (small: Candidate, m: number): boolean => {
    const share = new Array<number>(m).fill(0)
    small.cellInk.forEach((n, k) => { share[k % m] += n })
    const top = Math.max(...share)
    return top > 0 && share.filter(n => n > top * 0.15).length === 1
  }
  for (;;) {
    const bigger = accepted.find(c =>
      c.pitch > pick.pitch && c.pitch % pick.pitch === 0 && c.pitch / pick.pitch <= 4 &&
      lopsided(pick, c.pitch / pick.pitch))
    if (!bigger) break
    pick = bigger
  }
  return { cell: pick.pitch - pick.gap, gap: pick.gap, cuts: pick.cuts }
}

// The sheet at font-pixel resolution as an ink mask (1 = foreground)
function inkMask(data: ImageData, bg: [number, number, number], transparentBg: boolean, scale: number): { mask: Uint8Array; width: number; height: number } {
  const width = Math.floor(data.width / scale)
  const height = Math.floor(data.height / scale)
  const mask = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (isForeground(data, x * scale, y * scale, transparentBg, bg)) mask[y * width + x] = 1
    }
  }
  return { mask, width, height }
}

function cropMask(mask: Uint8Array, width: number, x0: number, y0: number, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) out.set(mask.subarray((y0 + y) * width + x0, (y0 + y) * width + x0 + w), y * w)
  return out
}

/**
 * Pitch along one axis, allowing for a border. Blank edge rows/columns are
 * ambiguous: a real margin, or just empty glyphs or side bearing (control
 * characters often leave the whole first row of cells blank). Try every border
 * up to the blank run and keep whichever grid cuts through fewer strokes,
 * preferring the smaller border unless another is clearly better.
 */
function detectAxis(
  mask: Uint8Array, width: number, height: number, horizontal: boolean, border: number,
): { pitch: Pitch; border: number } | null {
  let best: { pitch: Pitch; border: number } | null = null
  for (let b = 0; b <= border; b++) {
    const w = horizontal ? width - b * 2 : width
    const h = horizontal ? height : height - b * 2
    if (w < 6 || h < 6) continue
    const sub = b === 0 ? mask : cropMask(mask, width, horizontal ? b : 0, horizontal ? 0 : b, w, h)
    const pitch = detectPitch(sub, w, h, horizontal)
    if (!pitch) continue
    const size = pitch.cell + pitch.gap
    const prev = best && best.pitch.cell + best.pitch.gap
    // Clearly cleaner wins; so does an equally clean but finer grid (a border
    // that misaligns the cells can only find coarser ones that skip the strokes)
    const similar = !!best && pitch.cuts <= best.pitch.cuts + 0.05
    if (!best || pitch.cuts < best.pitch.cuts - 0.05 || (similar && size < prev!)) best = { pitch, border: b }
  }
  return best
}

// Auto-detect all import settings from image data
export function autoDetect(data: ImageData): PngImportSettings {
  const bg = getBackgroundColor(data)
  const transparentBg = hasTransparentBackground(data)
  const edge = detectBorder(data, bg)
  let scale = detectScale(data, bg, 0, 0, transparentBg)
  if (scale === 1 && (edge.borderX > 0 || edge.borderY > 0)) scale = detectScale(data, bg, edge.borderX, edge.borderY, transparentBg)

  const { mask, width, height } = inkMask(data, bg, transparentBg, scale)
  const horizontal = detectAxis(mask, width, height, true, Math.floor(edge.borderX / scale))
  const vertical = detectAxis(mask, width, height, false, Math.floor(edge.borderY / scale))

  // When an axis can't be measured, fall back on the old edge-and-gap scan
  const borderX = horizontal ? horizontal.border * scale : edge.borderX
  const borderY = vertical ? vertical.border * scale : edge.borderY
  const contentW = data.width - borderX * 2
  const contentH = data.height - borderY * 2
  const legacy = horizontal && vertical ? null : detectGap(data, bg, borderX, borderY)

  let glyphWidth = 8, glyphHeight = 8
  let gapX = 0, gapY = 0

  if (horizontal) {
    glyphWidth = horizontal.pitch.cell
    gapX = horizontal.pitch.gap * scale
  } else {
    const scaledW = contentW / scale
    gapX = legacy!.gapX
    if (legacy!.gapX > 0) {
      const segs: number[] = []
      let segStart = -1
      for (let x = 0; x < contentW; x++) {
        const uniform = isUniformCol(data, borderX + x, bg)
        if (!uniform) { if (segStart < 0) segStart = x }
        else if (segStart >= 0) { segs.push(x - segStart); segStart = -1 }
      }
      if (segStart >= 0) segs.push(contentW - segStart)
      if (segs.length > 0) glyphWidth = Math.round(segs[0] / scale)
    } else {
      for (const cols of [32, 16, 24, 20, 8]) {
        if (scaledW % cols === 0) { glyphWidth = scaledW / cols; break }
      }
    }
  }

  if (vertical) {
    glyphHeight = vertical.pitch.cell
    gapY = vertical.pitch.gap * scale
  } else {
    const scaledH = contentH / scale
    gapY = legacy!.gapY
    if (legacy!.gapY > 0) {
      const segs: number[] = []
      let segStart = -1
      for (let y = 0; y < contentH; y++) {
        const uniform = isUniformRow(data, borderY + y, bg)
        if (!uniform) { if (segStart < 0) segStart = y }
        else if (segStart >= 0) { segs.push(y - segStart); segStart = -1 }
      }
      if (segStart >= 0) segs.push(contentH - segStart)
      if (segs.length > 0) glyphHeight = Math.round(segs[0] / scale)
    } else {
      for (const rows of [8, 6, 12, 16, 4, 3]) {
        if (scaledH % rows === 0) { glyphHeight = scaledH / rows; break }
      }
    }
  }

  return {
    scale,
    glyphWidth: Math.max(1, glyphWidth),
    glyphHeight: Math.max(1, glyphHeight),
    gapX,
    gapY,
    borderX,
    borderY,
  }
}

export function pngCellSize(s: PngImportSettings) {
  const glyphW = s.glyphWidth * s.scale
  const glyphH = s.glyphHeight * s.scale
  return { glyphW, glyphH, cellW: glyphW + s.gapX, cellH: glyphH + s.gapY }
}

// Calculate how many glyphs fit with given settings
export function calcGridSize(imgW: number, imgH: number, s: PngImportSettings): { cols: number; rows: number; total: number } {
  const { cellW, cellH } = pngCellSize(s)
  const contentW = imgW - s.borderX * 2 + s.gapX
  const contentH = imgH - s.borderY * 2 + s.gapY
  const cols = Math.max(0, Math.floor(contentW / cellW))
  const rows = Math.max(0, Math.floor(contentH / cellH))
  return { cols, rows, total: cols * rows }
}

// Extract glyphs from image data using given settings
export function extractGlyphs(data: ImageData, settings: PngImportSettings, mapping?: string, inkColor: number | null = null): PngImportResult {
  const { scale, glyphWidth, glyphHeight, borderX, borderY } = settings
  const { cellW, cellH } = pngCellSize(settings)
  const { cols, rows, total } = calcGridSize(data.width, data.height, settings)

  const rowBytes = bpr(glyphWidth)
  const bpg = glyphHeight * rowBytes
  const fontData = new Uint8Array(total * bpg)
  const populated = new Set<number>()

  const transparentBg = inkColor === null && hasTransparentBackground(data)
  const bg = inkColor === null ? getBackgroundColor(data) : null

  // Space detection: find first all-empty glyph
  let spaceIndex = -1

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const idx = row * cols + col
      const px = borderX + col * cellW
      const py = borderY + row * cellH
      let hasPixels = false

      for (let y = 0; y < glyphHeight; y++) {
        for (let x = 0; x < glyphWidth; x++) {
          // Sample center of scaled pixel
          const sx = px + Math.floor((x + 0.5) * scale)
          const sy = py + Math.floor((y + 0.5) * scale)

          const foreground = bg ? isForeground(data, sx, sy, transparentBg, bg) : colourKey(data, sx, sy) === inkColor

          if (foreground) {
            setBit(fontData, idx * bpg + y * rowBytes, x)
            hasPixels = true
          }
        }
      }

      if (hasPixels) {
        populated.add(idx)
      } else if (spaceIndex < 0) {
        spaceIndex = idx
      }
    }
  }

  // Start char. A sheet with room for a whole character set and nothing at cell
  // 32 (where the space belongs) runs from character 0; its first blank cell is
  // just NUL. Otherwise take the first blank cell to be the space.
  const fullSet = total >= 256 && !populated.has(32)
  const startChar = fullSet ? 0 : spaceIndex >= 0 ? 32 - spaceIndex : 32

  // Explicit cell→character mapping: cell i becomes the i-th character of
  // `mapping` (by code point); cells beyond the text are dropped.
  if (mapping && mapping.length > 0) {
    const codes = [...mapping].map(ch => ch.codePointAt(0) ?? 0)
    if (codes.length > 0) {
      const minCode = Math.min(...codes)
      const span = Math.max(...codes) - minCode + 1
      const mapped = new Uint8Array(span * bpg)
      const mappedPopulated = new Set<number>()
      const count = Math.min(total, codes.length)
      for (let i = 0; i < count; i++) {
        const slot = codes[i] - minCode
        mapped.set(fontData.subarray(i * bpg, i * bpg + bpg), slot * bpg)
        if (populated.has(i)) mappedPopulated.add(slot)
      }
      return {
        fontData: mapped,
        glyphWidth,
        glyphHeight,
        startChar: minCode,
        glyphCount: span,
        populated: mappedPopulated,
      }
    }
  }

  return {
    fontData,
    glyphWidth,
    glyphHeight,
    startChar: Math.max(0, startChar),
    glyphCount: total,
    populated,
  }
}
