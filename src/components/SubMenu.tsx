import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { ComponentChildren } from 'preact'
import { ChevronRight } from 'lucide-preact'

const EDGE = 8 // keep the flyout this far inside the viewport

/**
 * A menu row that opens a flyout of further items beside it. Opens on hover
 * (and on click, for touch); lives inside a Dropdown's popup, so the popup's
 * click-outside handling already treats the flyout as part of the menu.
 * A tall flyout slides up to stay on screen, and scrolls if it is still too tall.
 */
export function SubMenu({ label, children }: { label: string; children: ComponentChildren }) {
  const [open, setOpen] = useState(false)
  const [shift, setShift] = useState(0)
  const flyoutRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    if (!open) { setShift(0); return }
    const el = flyoutRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    // Measured at the unshifted position, so the overshoot is exact
    const overshoot = rect.bottom + shift - (window.innerHeight - EDGE)
    const next = overshoot > 0 ? Math.min(overshoot, Math.max(0, rect.top + shift - EDGE)) : 0
    if (next !== shift) setShift(next)
  }, [open, shift])

  return (
    <div
      class="relative"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        class={`flex items-center w-full px-3 py-1.5 text-left hover:bg-blue-50 rounded ${open ? 'bg-blue-50' : ''}`}
        onClick={() => setOpen(!open)}
      >
        {label}
        <ChevronRight size={14} class="ml-auto" />
      </button>
      {open && (
        <div
          ref={flyoutRef}
          class="absolute left-full top-0 -ml-1 w-max min-w-44 bg-white border border-gray-300 rounded shadow-lg py-1 overflow-y-auto"
          style={{ marginTop: -4 - shift, maxHeight: `calc(100vh - ${EDGE * 2}px)` }}
        >
          {children}
        </div>
      )}
    </div>
  )
}
