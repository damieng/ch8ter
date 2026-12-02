import { useState } from 'preact/hooks'
import type { ComponentChildren } from 'preact'
import { ChevronRight } from 'lucide-preact'

/**
 * A menu row that opens a flyout of further items beside it. Opens on hover
 * (and on click, for touch); lives inside a Dropdown's popup, so the popup's
 * click-outside handling already treats the flyout as part of the menu.
 */
export function SubMenu({ label, children }: { label: string; children: ComponentChildren }) {
  const [open, setOpen] = useState(false)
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
        <div class="absolute left-full top-0 -ml-1 -mt-1 w-44 bg-white border border-gray-300 rounded shadow-lg py-1">
          {children}
        </div>
      )}
    </div>
  )
}
