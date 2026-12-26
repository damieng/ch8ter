// The backdrop that stands for transparency behind color glyphs.

// Grey enough for white glyphs to stand out, light enough not to weigh on dark ones
const DARK = '#a8afbc'
const LIGHT = '#bbc1cc'

/** CSS background with four checks to the element, so one editor cell never reads as a filled pixel. */
export const CHECKER_CSS = `repeating-conic-gradient(${LIGHT} 0 25%, ${DARK} 0 50%)`

const tiles = new Map<number, HTMLCanvasElement>()

/** Canvas fill with checks of `square` canvas pixels. */
export function checkerPattern(ctx: CanvasRenderingContext2D, square: number): CanvasPattern | string {
  let tile = tiles.get(square)
  if (!tile) {
    tile = document.createElement('canvas')
    tile.width = tile.height = square * 2
    const t = tile.getContext('2d')
    if (!t) return DARK
    t.fillStyle = DARK
    t.fillRect(0, 0, tile.width, tile.height)
    t.fillStyle = LIGHT
    t.fillRect(square, 0, square, square)
    t.fillRect(0, square, square, square)
    tiles.set(square, tile)
  }
  return ctx.createPattern(tile, 'repeat') ?? DARK
}
