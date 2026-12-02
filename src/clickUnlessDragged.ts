// A button in a draggable title bar: pressing it and dragging the window moves
// the window, and must not count as clicking the button. The press point is
// kept at module scope so a re-render between press and release can't lose it.

/** How far the pointer may travel between press and release and still be a click. */
export const DRAG_THRESHOLD = 4

let pressAt: { x: number; y: number } | null = null

export function notePress(e: { clientX: number; clientY: number }) {
  pressAt = { x: e.clientX, y: e.clientY }
}

/** True when this click is the end of a drag rather than a deliberate click. */
export function wasDragged(e: { clientX: number; clientY: number }): boolean {
  const start = pressAt
  pressAt = null
  return start != null && Math.hypot(e.clientX - start.x, e.clientY - start.y) >= DRAG_THRESHOLD
}
