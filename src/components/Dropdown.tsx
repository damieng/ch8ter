import { useId, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { ComponentChildren } from 'preact'
import { createPortal } from 'preact/compat'
import { useClickOutside } from '../hooks/useClickOutside'
import { POPUP_Z } from '../windowStack'
import { Button } from './Controls'
import { popupPosition } from './popupPosition'

interface Props {
  label: string
  icon: ComponentChildren
  iconOnly?: boolean
  applied?: boolean
  title?: string
  align?: 'left' | 'right'
  children: (close: () => void) => ComponentChildren
  /** Dialogs outlive the popup that opened them. */
  extra?: ComponentChildren
}

const focusable = 'button:enabled, input:enabled, select:enabled, textarea:enabled, a[href]'

export function Dropdown({ label, icon, iconOnly, applied, title, align, children, extra }: Props) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const button = useRef<HTMLButtonElement>(null)
  const popup = useRef<HTMLDivElement>(null)
  useClickOutside([button, popup], () => setOpen(false))

  function close() {
    setOpen(false)
    button.current?.focus({ preventScroll: true })
  }

  useLayoutEffect(() => {
    const panel = popup.current
    if (!open || !panel || !button.current) return
    const anchor = button.current
    function position() {
      if (!panel) return
      const { top, left, maxHeight } = popupPosition(anchor.getBoundingClientRect(),
        panel.offsetWidth, panel.scrollHeight + 2, window.innerWidth, window.innerHeight, align)
      panel.style.left = left + 'px'
      panel.style.top = top + 'px'
      panel.style.maxHeight = maxHeight + 'px'
      // Unclipped popups allow a nested flyout to extend past the panel.
      panel.style.overflowY = panel.scrollHeight > panel.clientHeight ? 'auto' : 'visible'
    }
    position()
    const observer = new ResizeObserver(position)
    observer.observe(anchor)
    observer.observe(panel)
    panel.querySelector<HTMLElement>(focusable)?.focus({ preventScroll: true })
    window.addEventListener('resize', close)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', close)
    }
  }, [open, align])

  return (
    <>
      <Button buttonRef={button} expanded={open} controls={id} applied={applied}
        icon={icon} label={iconOnly ? label : undefined} title={title}
        indicator="down" onClick={() => setOpen(!open)}>
        {!iconOnly && label}
      </Button>
      {open && createPortal(
        <div ref={popup} id={id} role="group" aria-label={label} data-surface="popup"
          class="control-popup fixed w-max" style={{ zIndex: POPUP_Z }}
          onKeyDown={e => {
            if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              close()
            } else if (e.key === 'Tab') {
              // Let Tab continue from the trigger at the edge of the body portal.
              const items = e.currentTarget.querySelectorAll(focusable)
              if (e.target === items[e.shiftKey ? 0 : items.length - 1]) close()
            }
          }}>
          {children(close)}
        </div>,
        document.body,
      )}
      {extra}
    </>
  )
}
