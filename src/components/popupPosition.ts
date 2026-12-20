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

/** Overlap the trigger slightly so the pointer can cross into the flyout. */
export function flyoutPosition(
  anchor: Pick<DOMRect, 'left' | 'right' | 'top'>,
  width: number, height: number, viewportWidth: number, viewportHeight: number,
) {
  const edge = 8
  const rightSpace = viewportWidth - anchor.right
  const flip = width + edge > rightSpace && anchor.left > rightSpace
  const x = flip ? anchor.left - width + 4 : anchor.right - 4
  return {
    left: Math.max(edge, Math.min(x, viewportWidth - width - edge)),
    top: Math.max(edge, Math.min(anchor.top - 4, viewportHeight - height - edge)),
  }
}
