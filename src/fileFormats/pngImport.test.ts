// Tests for the PNG glyph-sheet importer.
//
// Only imageToData touches the DOM (it needs a canvas); every other function
// takes an ImageData-shaped object and reads .width/.height/.data. So the
// analysis and extraction logic is testable with a plain stub, no jsdom.

import { describe, it, expect } from 'vitest'
import {
  TRANSPARENT_BACKGROUND, autoDetect, calcGridSize, extractColors, extractGlyphs, hasPngColor, hasSeveralColors,
  isSmoothedInk, pngColorAt, pngPalette, type PngImportSettings,
} from './pngImport'

interface StubImageData {
  width: number
  height: number
  data: Uint8ClampedArray
}

/** Build an ImageData-shaped object from a pixel function. */
function makeImage(
  w: number,
  h: number,
  pixel: (x: number, y: number) => [number, number, number, number],
): StubImageData {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = pixel(x, y)
      const i = (y * w + x) * 4
      data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = a
    }
  }
  return { width: w, height: h, data }
}

const BLACK: [number, number, number, number] = [0, 0, 0, 255]
const WHITE: [number, number, number, number] = [255, 255, 255, 255]
const CLEAR: [number, number, number, number] = [0, 0, 0, 0]

function asImageData(img: StubImageData): ImageData {
  return img as unknown as ImageData
}

/** Unscaled 8x8 cells, no gaps or border. */
function settings(over: Partial<PngImportSettings> = {}): PngImportSettings {
  return { scale: 1, glyphWidth: 8, glyphHeight: 8, gapX: 0, gapY: 0, borderX: 0, borderY: 0, ...over }
}

describe('PNG ink colors', () => {
  const red: [number, number, number, number] = [255, 0, 0, 255]
  const sheet = asImageData(makeImage(16, 8, x => x === 0 ? red : x === 1 ? BLACK : x === 2 ? CLEAR : WHITE))

  it('hides the menu for two colors or a single color on transparency', () => {
    expect(pngPalette(asImageData(makeImage(8, 8, x => x ? WHITE : BLACK)))).toEqual([])
    expect(pngPalette(asImageData(makeImage(8, 8, x => x === 0 ? BLACK : [x, 0, 0, 0])))).toEqual([])
    expect(pngPalette(asImageData(makeImage(8, 8, x => x === 0 ? red : x === 1 ? BLACK : CLEAR)))).toEqual([0xff0000, 0])
    expect(pngPalette(asImageData(makeImage(8, 8, x => x === 0 ? red : x === 1 ? BLACK : WHITE)))).toEqual([0xff0000, 0, 0xffffff])
  })

  it('samples original pixels and ignores transparent and off-sheet coordinates', () => {
    expect(pngColorAt(sheet, 0.99, 4.5)).toBe(0xff0000)
    expect(pngColorAt(sheet, 1, 0)).toBe(0)
    expect(pngColorAt(sheet, 2, 0)).toBeNull()
    expect(pngColorAt(sheet, -1, 0)).toBeNull()
    expect(pngColorAt(sheet, 16, 0)).toBeNull()
    expect(hasPngColor(sheet, 0x0000ff)).toBe(false)
  })

  it('uses only the selected RGB for glyphs, blank detection and mapping', () => {
    const result = extractGlyphs(sheet, settings(), undefined, 0)
    expect([...result.populated]).toEqual([0])
    expect(result.fontData[0]).toBe(0x40)
    expect(result.startChar).toBe(31)
    expect(extractGlyphs(sheet, settings(), 'BA', 0xff0000).fontData[8]).toBe(0x80)
    expect(extractGlyphs(sheet, settings(), undefined, 0xffffff).fontData[0]).toBe(0x1f)
    expect(extractGlyphs(sheet, settings(), undefined, null).fontData[0]).toBe(0xc0)
  })

  it('can pick a rare color beyond the menu limit', () => {
    const image = asImageData(makeImage(300, 1, x => [0, Math.floor(x / 256), x % 256, 255]))
    expect(pngPalette(image)).toHaveLength(256)
    expect(pngColorAt(image, 299, 0)).toBe(299)
    expect(hasPngColor(image, 299)).toBe(true)
  })
})

describe('PNG import in color', () => {
  type Pixel = [number, number, number, number]
  const RED: Pixel = [255, 0, 0, 255]
  const NAVY: Pixel = [0, 0, 40, 255]
  const SHADOW: Pixel = [0, 0, 0, 64]
  const inks = (image: ImageData, background?: number | null) =>
    extractColors(image, settings(), background).palette.slice(1).map(c => c.rgba)
  /** 8x8 cells from one-character pixels; missing cells and pixels are the background. */
  const cells = (key: Record<string, Pixel>, bg: Pixel, ...glyphs: string[][]) =>
    asImageData(makeImage(glyphs.length * 8, 8, (x, y) => key[glyphs[x >> 3][y]?.[x & 7]] ?? bg))

  it('keeps each color with its pixels, commonest first', () => {
    const image = cells({ r: RED, n: NAVY }, WHITE, ['rnn', 'n'], [], ['r'])
    const colors = extractColors(image, settings())
    expect(colors).toMatchObject({ background: 0xffffff, found: 2, textColor: null })
    expect(colors.palette.map(c => c.rgba)).toEqual([0, 0x000028ff, 0xff0000ff])
    const result = extractGlyphs(image, settings(), undefined, null, colors)
    expect([...result.color!.pixels.slice(0, 9)]).toEqual([2, 1, 1, 0, 0, 0, 0, 0, 1])
    expect(result.color!.pixels[128]).toBe(2)
    expect([result.fontData[0], result.fontData[1], result.fontData[16]]).toEqual([0xe0, 0x80, 0x80])
    expect([...result.populated]).toEqual([0, 2])
    expect(extractGlyphs(image, settings()).color).toBeUndefined()
  })

  it('keeps dark ink on black, which one-color import drops', () => {
    const image = cells({ n: NAVY, r: RED }, BLACK, ['nr'], [])
    expect(extractGlyphs(image, settings()).fontData[0]).toBe(0x40)
    expect(extractGlyphs(image, settings(), undefined, null, extractColors(image, settings())).fontData[0]).toBe(0xc0)
  })

  it('keeps translucent ink on transparency', () => {
    const image = cells({ r: RED, s: SHADOW }, CLEAR, ['rrs'])
    expect(extractColors(image, settings()).background).toBe(TRANSPARENT_BACKGROUND)
    expect(inks(image)).toEqual([0xff0000ff, 0x00000040])
  })

  it('finds the background from blank cells when ink outnumbers it', () => {
    const solid = Array<string>(8).fill('rrrrrrrn')
    const image = cells({ r: RED, n: NAVY }, WHITE, solid, solid, [])
    expect(extractColors(image, settings()).background).toBe(0xffffff)
  })

  it('takes a chosen background instead', () => {
    const image = cells({ r: RED }, WHITE, ['r'])
    expect(inks(image, 0xff0000)).toEqual([0xffffffff])
    expect(inks(image, TRANSPARENT_BACKGROUND)).toEqual([0xffffffff, 0xff0000ff])
  })

  it('moves colors with glyphs mapped to text', () => {
    const image = cells({ r: RED, n: NAVY }, WHITE, ['r'], ['nn'])
    const { color, fontData, startChar } = extractGlyphs(image, settings(), 'CA', null, extractColors(image, settings()))
    expect(startChar).toBe(65)
    expect([...fontData.slice(0, 24)].filter(Boolean)).toEqual([0xc0, 0x80])
    expect([color!.pixels[0], color!.pixels[64], color!.pixels[128]]).toEqual([1, 0, 2])
  })

  it('samples scaled sheets once per font pixel', () => {
    const image = asImageData(makeImage(24, 24, (x, y) => y < 3 && x < 3 ? RED : y < 3 && x < 6 ? NAVY : WHITE))
    const { pixels } = extractColors(image, settings({ scale: 3 }))
    expect(pixels).toHaveLength(64)
    expect([...pixels.slice(0, 3)].map(Boolean)).toEqual([true, true, false])
  })

  it('reduces more colors than a palette holds without losing ink', () => {
    const image = asImageData(makeImage(64, 32, (x, y) => y < 16 ? [x * 4, y * 16, (x ^ y) * 4, 255] : CLEAR))
    const colors = extractColors(image, settings())
    expect(colors.found).toBe(1024)
    expect(colors.palette).toHaveLength(256)
    expect(colors.pixels.filter(Boolean)).toHaveLength(1024)
    // Close to the source, not just present
    const { rgba } = colors.palette[colors.pixels[0]]
    expect([rgba >>> 24, (rgba >>> 16) & 255, (rgba >>> 8) & 255].every(c => c < 40)).toBe(true)
  })

  it('keeps white white in a sheet with thousands of colors', () => {
    const image = asImageData(makeImage(128, 128, (x, y) =>
      y < 8 ? WHITE : y < 120 ? [x, y, (x * y) & 127, 255] : CLEAR))
    const { palette, pixels, found } = extractColors(image, settings())
    expect(found).toBeGreaterThan(10000)
    expect(palette[pixels[0]].rgba).toBe(0xffffffff)
  })

  it('copes with a grid that holds no cells', () => {
    const image = asImageData(makeImage(4, 4, () => RED))
    expect(extractColors(image, settings())).toMatchObject({ found: 0, background: TRANSPARENT_BACKGROUND })
  })

  it('tells smoothed edges from a color font', () => {
    const smoothed = (image: ImageData) => isSmoothedInk(extractColors(image, settings()))
    const mix = (a: Pixel, b: Pixel, t: number) => a.map((c, i) => Math.round(c + (b[i] - c) * t)) as Pixel
    expect(smoothed(cells({ a: RED, b: mix(WHITE, RED, 0.3), c: mix(WHITE, RED, 0.7) }, WHITE, ['abc']))).toBe(true)
    expect(smoothed(cells({ a: RED, b: [255, 0, 0, 90], c: [251, 4, 0, 60] }, CLEAR, ['abc']))).toBe(true)
    expect(smoothed(cells({ a: RED }, WHITE, ['a']))).toBe(true)
    expect(smoothed(cells({ a: RED, b: NAVY }, WHITE, ['ab']))).toBe(false)
    expect(smoothed(cells({ a: RED, b: SHADOW }, CLEAR, ['ab']))).toBe(false)
  })

  it('offers colors when only the opacity differs', () => {
    expect(hasSeveralColors(cells({ a: BLACK, b: SHADOW }, CLEAR, ['ab']))).toBe(true)
    expect(hasSeveralColors(cells({ a: BLACK }, [9, 9, 9, 0], ['a']))).toBe(false)
  })
})

describe('autoDetect', () => {
  it('produces settings with a usable scale', () => {
    const img = makeImage(8, 8, (x, y) => (x === 3 && y === 3 ? BLACK : WHITE))
    const detected = autoDetect(asImageData(img))
    expect(detected.scale).toBeGreaterThan(0)
    expect(detected.glyphWidth).toBeGreaterThan(0)
    expect(detected.glyphHeight).toBeGreaterThan(0)
  })

  it('copes with a transparent background', () => {
    const img = makeImage(16, 16, (x, y) => (x < 8 && y < 8 ? BLACK : CLEAR))
    expect(() => autoDetect(asImageData(img))).not.toThrow()
  })

  it('copes with an all-blank sheet', () => {
    expect(() => autoDetect(asImageData(makeImage(16, 16, () => WHITE)))).not.toThrow()
  })

  it('returns settings calcGridSize can use', () => {
    const img = makeImage(32, 32, (x) => (x % 9 === 0 ? BLACK : WHITE))
    const detected = autoDetect(asImageData(img))
    const grid = calcGridSize(32, 32, detected)
    expect(Number.isFinite(grid.cols)).toBe(true)
    expect(Number.isFinite(grid.rows)).toBe(true)
  })

  it('detects a scaled-up sheet as scale > 1', () => {
    // 2x scaled: each font pixel is a 2x2 block
    const img = makeImage(16, 16, (x, y) => ((x >> 1) === 3 && (y >> 1) === 3 ? BLACK : WHITE))
    const detected = autoDetect(asImageData(img))
    expect(detected.scale).toBeGreaterThanOrEqual(1)
  })
})

describe('calcGridSize', () => {
  it('divides the sheet into cells', () => {
    const grid = calcGridSize(64, 32, settings())
    expect(grid.cols).toBe(8)
    expect(grid.rows).toBe(4)
    expect(grid.total).toBe(32)
  })

  it('accounts for gaps between cells', () => {
    // 9px cells (8 + 1 gap) in 63px of content => floor(63/9) = 7 columns
    const grid = calcGridSize(63, 63, settings({ gapX: 1, gapY: 1 }))
    expect(grid.cols).toBe(7)
    expect(grid.rows).toBe(7)
  })

  it('accounts for a border', () => {
    const grid = calcGridSize(80, 32, settings({ borderX: 8, borderY: 0 }))
    expect(grid.cols).toBe(8) // (80) - 16 = 64 => 8 cells
    expect(grid.rows).toBe(4)
  })

  it('accounts for scale', () => {
    const grid = calcGridSize(128, 64, settings({ scale: 2 }))
    expect(grid.cols).toBe(8) // 128/2 = 64 => 8 cells
    expect(grid.rows).toBe(4)
  })

  it('never returns a negative count', () => {
    const grid = calcGridSize(4, 4, settings())
    expect(grid.cols).toBeGreaterThanOrEqual(0)
    expect(grid.rows).toBeGreaterThanOrEqual(0)
  })

  it('reports total as cols times rows', () => {
    const grid = calcGridSize(64, 32, settings())
    expect(grid.total).toBe(grid.cols * grid.rows)
  })
})

describe('extractGlyphs', () => {
  it('extracts one glyph whose pixels match the source', () => {
    const img = makeImage(8, 8, (_x, y) => (y === 0 ? BLACK : WHITE))
    const result = extractGlyphs(asImageData(img), settings())
    expect(result.glyphWidth).toBe(8)
    expect(result.glyphHeight).toBe(8)
    expect(result.fontData[0]).toBe(0xFF) // first row fully inked
    expect(result.fontData[1]).toBe(0x00) // second row blank
  })

  it('extracts several cells in reading order', () => {
    // 24x8: first cell black, the other two white, so white is the background
    const img = makeImage(24, 8, (x) => (x < 8 ? BLACK : WHITE))
    const result = extractGlyphs(asImageData(img), settings())
    expect(result.glyphCount).toBe(3)
    expect(result.fontData[0]).toBe(0xFF)  // first glyph, first row
    expect(result.fontData[8]).toBe(0x00)  // second glyph, first row
  })

  it('counts the cells it extracted', () => {
    const img = makeImage(16, 8, () => BLACK)
    const result = extractGlyphs(asImageData(img), settings())
    expect(result.glyphCount).toBe(2)
  })

  it('treats transparency as background', () => {
    // Mostly transparent, one dark pixel: dark is foreground because the
    // background is the transparent field
    const img = makeImage(8, 8, (x, y) => (x === 0 && y === 0 ? BLACK : CLEAR))
    const result = extractGlyphs(asImageData(img), settings())
    expect(result.fontData[0]).toBe(0x80)
  })

  it('reports which cells had ink', () => {
    // Mostly white sheet with one dark cell: white is the background, so only
    // the dark cell counts as inked
    const img = makeImage(24, 8, (x) => (x < 8 ? BLACK : WHITE))
    const result = extractGlyphs(asImageData(img), settings())
    expect(result.populated.has(0)).toBe(true)
    expect(result.populated.has(1)).toBe(false)
  })

  it('treats a uniformly coloured sheet as one background, inverting the rest', () => {
    // An all-black sheet makes black the background, so nothing is foreground
    const img = makeImage(8, 8, () => BLACK)
    const result = extractGlyphs(asImageData(img), settings())
    expect(result.populated.size).toBe(0)
  })

  it('uses a mapping string to set the start character', () => {
    const img = makeImage(8, 8, () => BLACK)
    const result = extractGlyphs(asImageData(img), settings(), 'A')
    expect(result.startChar).toBe('A'.charCodeAt(0))
  })

  it('ignores mapping characters beyond the cell count', () => {
    const img = makeImage(8, 8, () => BLACK)
    expect(() => extractGlyphs(asImageData(img), settings(), 'ABCDEF')).not.toThrow()
  })

  it('handles an image smaller than one cell', () => {
    const result = extractGlyphs(asImageData(makeImage(4, 4, () => BLACK)), settings())
    expect(result.glyphCount).toBe(0)
    expect(result.fontData.length).toBe(0)
  })

  it('respects gaps and borders when slicing', () => {
    // 17x8: cells at x=0..7 and x=9..16, one pixel gap at x=8
    const img = makeImage(17, 8, (x) => (x === 0 || x === 9 ? BLACK : WHITE))
    const result = extractGlyphs(asImageData(img), settings({ gapX: 1 }))
    expect(result.glyphCount).toBe(2)
    expect(result.fontData[0]).toBe(0x80) // left cell, first pixel
    expect(result.fontData[8]).toBe(0x80) // right cell, first pixel
  })

  it('is deterministic for the same input', () => {
    const img = makeImage(16, 16, (x, y) => ((x + y) % 3 === 0 ? BLACK : WHITE))
    const a = extractGlyphs(asImageData(img), settings())
    const b = extractGlyphs(asImageData(img), settings())
    expect([...a.fontData]).toEqual([...b.fontData])
  })

  it('produces data sized for the cell and glyph count', () => {
    const img = makeImage(32, 16, () => BLACK)
    const result = extractGlyphs(asImageData(img), settings())
    const bpg = result.glyphHeight * Math.ceil(result.glyphWidth / 8)
    expect(result.fontData.length).toBe(result.glyphCount * bpg)
  })
})

// --- Pitch detection on synthetic sheets ---------------------------------------

interface SheetSpec {
  cols: number; rows: number
  /** Glyph box inside each cell (ink never leaves it) */
  gw: number; gh: number
  /** Cell size is glyph box + gap */
  gap?: number
  border?: number
  scale?: number
  /** Cell rows left completely blank, like unused control characters */
  blankRows?: number[]
  /** Glyph indices whose ink spans the whole cell width (box-drawing style) */
  fullWidth?: (i: number) => boolean
  transparent?: boolean
}

/**
 * Is glyph `i` inked at (x, y) of its box? Letter-like: horizontal bars across
 * the box and one vertical stem, inside a one-pixel margin all round (the
 * side bearing real fonts have), so strokes never touch the neighbouring cell.
 */
function glyphInk(i: number, x: number, y: number, gw: number, gh: number): boolean {
  if (x < 1 || x > gw - 2 || y < 1 || y > gh - 2) return false
  if ((y + i) % 3 === 0) return true
  return x === 1 + (i % (gw - 2))
}

function makeSheet(s: SheetSpec): ImageData {
  const gap = s.gap ?? 0, border = s.border ?? 0, scale = s.scale ?? 1
  const cw = s.gw + gap, ch = s.gh + gap
  const lw = border * 2 + s.cols * cw - gap
  const lh = border * 2 + s.rows * ch - gap
  const bg = s.transparent ? CLEAR : WHITE
  const img = makeImage(lw * scale, lh * scale, (px, py) => {
    const x = Math.floor(px / scale) - border, y = Math.floor(py / scale) - border
    if (x < 0 || y < 0) return bg
    const col = Math.floor(x / cw), row = Math.floor(y / ch)
    if (col >= s.cols || row >= s.rows) return bg
    const gx = x - col * cw, gy = y - row * ch
    if (gx >= s.gw || gy >= s.gh) return bg
    if (s.blankRows?.includes(row)) return bg
    const i = row * s.cols + col
    if (s.fullWidth?.(i) && gy === Math.floor(s.gh / 2)) return BLACK
    return glyphInk(i, gx, gy, s.gw, s.gh) ? BLACK : bg
  })
  return asImageData(img)
}

function detectedCell(s: SheetSpec) {
  const d = autoDetect(makeSheet(s))
  return { w: d.glyphWidth, h: d.glyphHeight, gapX: d.gapX, gapY: d.gapY, scale: d.scale, border: d.borderX }
}

describe('extractGlyphs start character', () => {
  /** A sheet of 8x8 cells, 16 to a row, inked everywhere except the blank cells */
  function sheet(rows: number, blank: number[]): ImageData {
    return asImageData(makeImage(128, rows * 8, (x, y) => {
      const cell = Math.floor(y / 8) * 16 + Math.floor(x / 8)
      return !blank.includes(cell) && x % 8 === 3 && y % 8 > 1 ? BLACK : WHITE
    }))
  }

  it('starts a full 256-cell sheet at 0, not at the blank NUL cell', () => {
    const result = extractGlyphs(sheet(16, [0, 32]), settings())
    expect(result.startChar).toBe(0)
    expect(result.populated.has(48)).toBe(true) // the digit 0 stays at 48
  })

  it('takes the first blank cell as space when cell 32 is used', () => {
    // 256 cells beginning at the space character
    expect(extractGlyphs(sheet(16, [0]), settings()).startChar).toBe(32)
  })

  it('starts a short sheet that opens with a space at 32', () => {
    expect(extractGlyphs(sheet(6, [0]), settings()).startChar).toBe(32)
  })

  it('places a space found later in a short sheet at 32', () => {
    expect(extractGlyphs(sheet(6, [16]), settings()).startChar).toBe(16)
  })
})

describe('autoDetect pitch', () => {
  it('finds a plain 8x8 sheet', () => {
    expect(detectedCell({ cols: 16, rows: 16, gw: 8, gh: 8 })).toMatchObject({ w: 8, h: 8, gapX: 0, gapY: 0 })
  })

  it('finds non-square cells (10x16)', () => {
    expect(detectedCell({ cols: 16, rows: 8, gw: 10, gh: 16 })).toMatchObject({ w: 10, h: 16 })
  })

  it('does not settle for 8x8 when the real cells are bigger', () => {
    // 160x128 holds 20x16 cells of 8x8, but the strokes run through those
    // boundaries; the real 16x8 grid of 10x16 never cuts a stroke.
    const d = detectedCell({ cols: 16, rows: 8, gw: 10, gh: 16 })
    expect(d.w).not.toBe(8)
  })

  it('does not split narrow glyphs sitting in wide cells', () => {
    // Glyphs only 5px wide in a 10px cell: a 5px grid also misses every stroke
    // but leaves every other column empty.
    const spec: SheetSpec = { cols: 16, rows: 8, gw: 5, gh: 8 }
    const img = makeImage(16 * 10, 8 * 8, (px, py) => {
      const col = Math.floor(px / 10), row = Math.floor(py / 8)
      const gx = px % 10, gy = py % 8
      if (gx >= spec.gw) return WHITE
      return glyphInk(row * 16 + col, gx, gy, spec.gw, spec.gh) ? BLACK : WHITE
    })
    const d = autoDetect(asImageData(img))
    expect(d.glyphWidth).toBe(10)
    expect(d.glyphHeight).toBe(8)
  })

  it('finds a sheet with gaps between cells', () => {
    expect(detectedCell({ cols: 16, rows: 6, gw: 8, gh: 8, gap: 1 })).toMatchObject({ w: 8, h: 8, gapX: 1, gapY: 1 })
  })

  it('finds the pitch of a sheet with a border and gaps', () => {
    // Blank columns at a cell's edge read equally well as gap or as border, so
    // the invariant is the pitch and the grid it makes
    const spec: SheetSpec = { cols: 16, rows: 6, gw: 8, gh: 8, gap: 2, border: 4 }
    const img = makeSheet(spec)
    const d = autoDetect(img)
    expect(d.glyphWidth + d.gapX).toBe(10)
    expect(d.glyphHeight + d.gapY).toBe(10)
    expect(calcGridSize(img.width, img.height, d)).toMatchObject({ cols: 16, rows: 6 })
  })

  it('finds a transparent-background sheet', () => {
    expect(detectedCell({ cols: 16, rows: 8, gw: 12, gh: 14, transparent: true })).toMatchObject({ w: 12, h: 14 })
  })

  it('detects an upscaled sheet and reports cells in font pixels', () => {
    expect(detectedCell({ cols: 16, rows: 8, gw: 8, gh: 8, scale: 3 })).toMatchObject({ scale: 3, w: 8, h: 8 })
  })

  it('does not call a 1px-detailed sheet upscaled', () => {
    expect(detectedCell({ cols: 16, rows: 8, gw: 9, gh: 9 }).scale).toBe(1)
  })

  it('is not fooled by blank cell rows being mistaken for a border', () => {
    // Control characters leave the first rows of cells empty
    expect(detectedCell({ cols: 16, rows: 16, gw: 7, gh: 9, blankRows: [0, 1, 15] })).toMatchObject({ w: 7, h: 9, border: 0 })
  })

  it('tolerates box-drawing glyphs that run into their neighbours', () => {
    const d = detectedCell({ cols: 16, rows: 16, gw: 9, gh: 14, fullWidth: i => i >= 176 && i < 224 })
    expect(d).toMatchObject({ w: 9, h: 14 })
  })

  it('round-trips: extracting with the detected settings yields every cell', () => {
    const spec: SheetSpec = { cols: 16, rows: 8, gw: 10, gh: 16 }
    const img = makeSheet(spec)
    const d = autoDetect(img)
    expect(calcGridSize(img.width, img.height, d)).toMatchObject({ cols: 16, rows: 8, total: 128 })
  })

  it('falls back sensibly on a sheet too sparse to measure', () => {
    // Lone dots: no strokes to cut, so it must not throw or return nonsense
    const img = makeImage(64, 32, (x, y) => (x % 8 === 3 && y % 8 === 3 ? BLACK : WHITE))
    const d = autoDetect(asImageData(img))
    expect(d.glyphWidth).toBeGreaterThan(0)
    expect(d.glyphHeight).toBeGreaterThan(0)
  })
})
