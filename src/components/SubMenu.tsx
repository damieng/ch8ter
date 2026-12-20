import { useId, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { ComponentChildren } from 'preact'
import { Button } from './Controls'
import { flyoutPosition } from './popupPosition'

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
  const flyoutRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const button = trigger.current
    const el = flyoutRef.current
    if (!open || !el || !button) return
    // A fixed flyout escapes the scrolling popup's clip while staying inside
    // its DOM for hover, keyboard focus and outside-click handling.
    const popup = button.closest('.control-popup')
    const position = () => {
      const { left, top } = flyoutPosition(button.getBoundingClientRect(),
        el.offsetWidth, el.offsetHeight, window.innerWidth, window.innerHeight)
      el.style.left = left + 'px'
      el.style.top = top + 'px'
    }
    position()
    popup?.addEventListener('scroll', position)
    return () => popup?.removeEventListener('scroll', position)
  }, [open])

  return (
    <div
      onMouseEnter={() => {
        // Move focus out of any sibling flyout when switching rows by mouse.
        trigger.current?.focus({ preventScroll: true })
        setOpen(true)
      }}
      onMouseLeave={() => {
        // Only keyboard focus inside the flyout should keep it open.
        if (!flyoutRef.current?.contains(document.activeElement)) setOpen(false)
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
          class="control-popup fixed w-max min-w-44 overflow-y-auto"
          style={{ maxHeight: 'calc(100vh - 16px)' }}
        >
          {children}
        </div>
      )}
    </div>
  )
}
