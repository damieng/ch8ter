// Pure placement for Arrange Windows: a classic cascade.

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
