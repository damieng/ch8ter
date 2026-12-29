import type { ComponentChildren, RefObject } from 'preact'
import { createPortal } from 'preact/compat'
import { useLayoutEffect, useRef } from 'preact/hooks'
import { useClickOutside } from '../hooks/useClickOutside'
import { POPUP_Z } from '../windowStack'
import { focusable } from './Dropdown'
import { trackOpenMenu } from './openMenus'
import { placePopup } from './popupPosition'

/**
 * A panel that opens from a part of a field, such as one color of a gradient, where
 * `Dropdown` opens from a button. It follows that part, and stays open for presses in `owner`.
 */
export function AnchoredPopup({ label, owner, anchor, onClose, children }: {
  label: string
  owner: RefObject<HTMLElement>
  /** Where the part is now, in the viewport. */
  anchor: () => Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>
  /** `refocus` when the focus was in the panel. */
  onClose: (refocus: boolean) => void
  children: ComponentChildren
}) {
  const popup = useRef<HTMLDivElement>(null)
  const latest = useRef({ anchor, onClose })
  latest.current = { anchor, onClose }
  useClickOutside([owner, popup], () => onClose(false))

  // After every change, as the part may have moved
  useLayoutEffect(() => placePopup(popup.current!, anchor()))
  useLayoutEffect(() => {
    const panel = popup.current!
    const observer = new ResizeObserver(() => placePopup(panel, latest.current.anchor()))
    observer.observe(panel)
    observer.observe(owner.current!)
    panel.querySelector<HTMLElement>(focusable)?.focus({ preventScroll: true })
    const closeOnResize = () => latest.current.onClose(false)
    const closeOnEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      latest.current.onClose(true)
    }
    const field = owner.current!
    window.addEventListener('resize', closeOnResize)
    panel.addEventListener('keydown', closeOnEscape)
    field.addEventListener('keydown', closeOnEscape)
    const untrack = trackOpenMenu(() => latest.current.onClose(panel.contains(document.activeElement)))
    return () => {
      untrack()
      observer.disconnect()
      window.removeEventListener('resize', closeOnResize)
      panel.removeEventListener('keydown', closeOnEscape)
      field.removeEventListener('keydown', closeOnEscape)
    }
  }, [])

  return createPortal(
    <div ref={popup} role="group" aria-label={label} data-surface="popup" class="control-popup fixed w-max" style={{ zIndex: POPUP_Z }}
      onKeyDown={e => {
        if (e.key !== 'Tab') return
        // Let Tab continue from the field at the edge of the body portal
        const items = e.currentTarget.querySelectorAll(focusable)
        if (e.target === items[e.shiftKey ? 0 : items.length - 1]) onClose(true)
      }}>
      {children}
    </div>,
    document.body,
  )
}
