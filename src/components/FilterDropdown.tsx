import { MenuHeading } from './Controls'
import { CheckboxField } from './Fields'
import { Filter } from 'lucide-preact'
import { type FontInstance } from '../store'
import { Dropdown } from './Dropdown'

/** Choose which glyph slots the grid hides: blank ones and/or those outside the codepage range. */
export function FilterDropdown({ font, visibleCount }: { font: FontInstance; visibleCount: number }) {
  const hideEmpty = font.hideEmpty.value
  const hideOutOfRange = font.hideOutOfRange.value
  const active = hideEmpty || hideOutOfRange

  return (
    <Dropdown
      icon={<Filter />} label={active ? `${visibleCount} shown` : 'Filter'} applied={active}
      title="Choose which glyphs are shown"
    >
      {() => (
        <>
          <MenuHeading>Hide</MenuHeading>
          <CheckboxField label="Empty glyphs" checked={hideEmpty} onChange={v => { font.hideEmpty.value = v }} />
          <CheckboxField label="Out of range" checked={hideOutOfRange} onChange={v => { font.hideOutOfRange.value = v }} />
        </>
      )}
    </Dropdown>
  )
}
