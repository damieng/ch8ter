import { useId, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { ComponentChildren } from 'preact'
import { Button } from './Controls'

const EDGE = 8 // keep the flyout this far inside the viewport

/**
 * A menu row that opens a flyout of further items beside it. Opens on hover
 * (and on click, for touch); lives inside a Dropdown's popup, so the popup's
 * click-outside handling already treats the flyout as part of the menu.
 * A tall flyout slides up to stay on screen, and scrolls if it is still too tall.
 */
export function SubMenu({ label, children }: { label: string; children: ComponentChildren }) {
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [left, setLeft] = useState(false)
  const [shift, setShift] = useState(0)
  const flyoutRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    if (!open) { setShift(0); return }
    const el = flyoutRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const anchor = trigger.current!.getBoundingClientRect()
    setLeft(anchor.right + rect.width + EDGE > window.innerWidth && anchor.left > window.innerWidth - anchor.right)
    // Measured at the unshifted position, so the overshoot is exact
    const overshoot = rect.bottom + shift - (window.innerHeight - EDGE)
    const next = overshoot > 0 ? Math.min(overshoot, Math.max(0, rect.top + shift - EDGE)) : 0
    if (next !== shift) setShift(next)
  }, [open, shift])

  return (
    <div
      class="relative"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={e => {
        if (!e.currentTarget.contains(document.activeElement)) setOpen(false)
      }}
      onFocusOut={e => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false)
      }}
      onKeyDown={e => {
        if (open && (e.key === 'Escape' || e.key === 'ArrowLeft')) {
          e.preventDefault()
          e.stopPropagation()
          setOpen(false)
          trigger.current?.focus()
        }
      }}
    >
      <Button buttonRef={trigger} intent="menu" indicator="right" expanded={open} controls={id}
        onClick={() => {
          setOpen(true)
          requestAnimationFrame(() => flyoutRef.current?.querySelector('button')?.focus())
        }}>
        {label}
      </Button>
      {open && (
        <div
          ref={flyoutRef}
          id={id}
          class={`control-popup absolute top-0 w-max min-w-44 overflow-y-auto ${left ? 'right-full -mr-1' : 'left-full -ml-1'}`}
          style={{ marginTop: -4 - shift, maxHeight: `calc(100vh - ${EDGE * 2}px)` }}
        >
          {children}
        </div>
      )}
    </div>
  )
}
