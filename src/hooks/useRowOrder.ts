import type { JSX } from 'preact'
import type { StateUpdater, Dispatch } from 'preact/hooks'
import { useRef, useState } from 'preact/hooks'

/**
 * Reorder a list of rows by dragging a handle, or with the arrow keys on it.
 * Rows are the direct children of `listRef` and carry their id in `data-row`.
 */
export function useRowOrder<T extends { id: number }>(setRows: Dispatch<StateUpdater<T[]>>) {
  const listRef = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState<number | null>(null)

  function move(id: number, to: number) {
    setRows(list => {
      const index = Math.max(0, Math.min(to, list.length - 1))
      const row = list.find(r => r.id === id)
      if (!row || list[index] === row) return list
      const next = list.filter(r => r !== row)
      next.splice(index, 0, row)
      return next
    })
  }

  function startDrag(id: number, e: PointerEvent) {
    if (e.button !== 0) return
    setDragging(id)
    // On the window, as reordering moves the handle in the page and would drop a capture
    const drag = new AbortController()
    const { signal } = drag
    const stop = (up: PointerEvent) => {
      if (up.pointerId !== e.pointerId) return
      drag.abort()
      setDragging(null)
    }
    window.addEventListener('pointermove', moved => {
      if (moved.pointerId !== e.pointerId || !listRef.current) return
      const others = Array.from(listRef.current.children).filter(el => el.getAttribute('data-row') !== String(id))
      move(id, others.filter(el => {
        const { top, height } = el.getBoundingClientRect()
        return top + height / 2 < moved.clientY
      }).length)
    }, { signal })
    window.addEventListener('pointerup', stop, { signal })
    window.addEventListener('pointercancel', stop, { signal })
  }

  function moveByKey(id: number, index: number, e: JSX.TargetedKeyboardEvent<HTMLButtonElement>) {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    e.preventDefault()
    const handle = e.currentTarget
    move(id, index + (e.key === 'ArrowUp' ? -1 : 1))
    // Moving the row in the page drops its focus
    requestAnimationFrame(() => handle.focus())
  }

  /** Props for the button that moves a row. */
  const handleProps = (id: number, index: number) => ({
    title: 'Drag to reorder, or use the up and down arrow keys',
    onPointerDown: (e: PointerEvent) => startDrag(id, e),
    onKeyDown: (e: JSX.TargetedKeyboardEvent<HTMLButtonElement>) => moveByKey(id, index, e),
  })

  return { listRef, dragging, handleProps }
}
