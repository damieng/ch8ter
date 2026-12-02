// Pure placement for Arrange Windows: a cascade, and tiled layouts.

export type ArrangeMode = 'cascade' | 'tile' | 'tile-horizontal' | 'tile-vertical'

export interface Rect { x: number; y: number; w: number; h: number }

// --- Cascade ---

export const CASCADE_STEP = 30

export interface CascadeArea {
  /** Where the first window's top-left goes. */
  startX: number
  startY: number
  viewW: number
  viewH: number
}

/**
 * Top-left positions for `count` windows, each offset down and right from the
 * last. When a step would push the title bar too near the bottom or right edge
 * the cascade starts over, nudged sideways so a fresh run isn't hidden exactly
 * behind the previous one.
 */
export function cascadePositions(count: number, area: CascadeArea): { x: number; y: number }[] {
  const roomX = Math.floor((area.viewW - 300 - area.startX) / CASCADE_STEP)
  const roomY = Math.floor((area.viewH - 150 - area.startY) / CASCADE_STEP)
  const steps = Math.max(1, Math.min(roomX, roomY) + 1)
  const out: { x: number; y: number }[] = []
  for (let k = 0; k < count; k++) {
    const run = Math.floor(k / steps)
    const n = k % steps
    out.push({
      x: area.startX + n * CASCADE_STEP + run * (CASCADE_STEP / 2),
      y: area.startY + n * CASCADE_STEP,
    })
  }
  return out
}

// --- Tiling ---

export const TILE_GAP = 8
/** Below these a tile is too small to use, so a strip layout falls back to a grid. */
const MIN_TILE_W = 200
const MIN_TILE_H = 140

function gridTiles(count: number, area: Rect): Rect[] {
  const cols = Math.ceil(Math.sqrt(count))
  const rows = Math.ceil(count / cols)
  const cellH = (area.h - TILE_GAP * (rows - 1)) / rows
  const out: Rect[] = []
  for (let r = 0; r < rows; r++) {
    // The last row may be short: its tiles share the full width
    const inRow = r === rows - 1 ? count - cols * (rows - 1) : cols
    const cellW = (area.w - TILE_GAP * (inRow - 1)) / inRow
    for (let c = 0; c < inRow; c++) {
      out.push({
        x: Math.round(area.x + c * (cellW + TILE_GAP)),
        y: Math.round(area.y + r * (cellH + TILE_GAP)),
        w: Math.round(cellW),
        h: Math.round(cellH),
      })
    }
  }
  return out
}

/**
 * Rectangles that exactly fill `area` with `count` windows, in order.
 * - tile: a grid, as square as it can be
 * - tile-horizontal: each window full width, stacked top to bottom (Windows MDI)
 * - tile-vertical: each window full height, side by side (Windows MDI)
 * Strip layouts fall back to the grid when the strips would be unusably thin.
 */
export function tileRects(count: number, area: Rect, mode: Exclude<ArrangeMode, 'cascade'>): Rect[] {
  if (count <= 0) return []
  if (mode === 'tile-horizontal') {
    const h = (area.h - TILE_GAP * (count - 1)) / count
    if (count === 1 || h >= MIN_TILE_H) {
      return Array.from({ length: count }, (_, i) => ({
        x: area.x, y: Math.round(area.y + i * (h + TILE_GAP)), w: area.w, h: Math.round(h),
      }))
    }
  } else if (mode === 'tile-vertical') {
    const w = (area.w - TILE_GAP * (count - 1)) / count
    if (count === 1 || w >= MIN_TILE_W) {
      return Array.from({ length: count }, (_, i) => ({
        x: Math.round(area.x + i * (w + TILE_GAP)), y: area.y, w: Math.round(w), h: area.h,
      }))
    }
  }
  return gridTiles(count, area)
}
