import { Filter } from 'lucide-preact'
import { type FontInstance } from '../store'
import { Dropdown } from './Dropdown'

/** Choose which glyph slots the grid hides: blank ones and/or those outside the codepage range. */
export function FilterDropdown({ font, visibleCount }: { font: FontInstance; visibleCount: number }) {
  const hideEmpty = font.hideEmpty.value
  const hideOutOfRange = font.hideOutOfRange.value
  const active = hideEmpty || hideOutOfRange

  function check(label: string, checked: boolean, set: (v: boolean) => void) {
    return (
      <label class="control control-check">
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
      icon={<Filter />} label={active ? `${visibleCount} shown` : 'Filter'} applied={active}
      title="Choose which glyphs are shown"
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
