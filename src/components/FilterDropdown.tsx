import { ChevronDown, Filter } from 'lucide-preact'
import { type FontInstance } from '../store'
import { Dropdown } from './Dropdown'

const ICON = 16

/** Choose which glyph slots the grid hides: blank ones and/or those outside the codepage range. */
export function FilterDropdown({ font, visibleCount }: { font: FontInstance; visibleCount: number }) {
  const hideEmpty = font.hideEmpty.value
  const hideOutOfRange = font.hideOutOfRange.value
  const active = hideEmpty || hideOutOfRange

  function check(label: string, checked: boolean, set: (v: boolean) => void) {
    return (
      <label class="flex items-center gap-2 w-full px-3 py-1.5 cursor-pointer hover:bg-blue-50 rounded whitespace-nowrap">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => set((e.target as HTMLInputElement).checked)}
        />
        {label}
      </label>
    )
  }

  return (
    <Dropdown
      button={<><Filter size={ICON} />{active ? `${visibleCount} shown` : 'Filter'}<ChevronDown size={14} /></>}
      buttonClass={`px-2 py-1 rounded border font-medium flex items-center gap-1 ${active ? 'bg-blue-100 border-blue-400 text-blue-700' : 'bg-white hover:bg-blue-50 border-gray-300'}`}
      title="Choose which glyphs are shown"
      popupClass="w-auto"
    >
      {() => (
        <>
          <div class="px-3 py-1 text-xs text-gray-500">Hide</div>
          {check('Empty glyphs', hideEmpty, (v) => { font.hideEmpty.value = v })}
          {check('Out of range', hideOutOfRange, (v) => { font.hideOutOfRange.value = v })}
        </>
      )}
    </Dropdown>
  )
}
