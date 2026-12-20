/** Place a body portal against its trigger, with room for a focus ring. */
export function popupPosition(
  anchor: Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>,
  width: number, height: number, viewportWidth: number, viewportHeight: number,
  align: 'left' | 'right' = 'left',
) {
  const edge = 8
  const gap = 4
  const x = align === 'right' ? anchor.right - width : anchor.left
  const left = Math.max(edge, Math.min(x, viewportWidth - width - edge))
  const below = viewportHeight - anchor.bottom - edge - gap
  const above = anchor.top - edge - gap
  const flip = height > below && above > below
  const maxHeight = Math.max(0, flip ? above : below)
  const top = flip ? anchor.top - gap - Math.min(height, maxHeight) : anchor.bottom + gap
  return { left, top, maxHeight }
}
