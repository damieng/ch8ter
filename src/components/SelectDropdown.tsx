import { MenuItem } from './Controls'
import { MousePointer } from 'lucide-preact'
import { type FontInstance } from '../store'
import { selectAll, selectNone, selectNumbers, selectUppercase, selectLowercase, selectSymbols, invertSelection } from '../selection'
import { Dropdown } from './Dropdown'

export function SelectDropdown({ font }: { font: FontInstance }) {
  function item(label: string, fn: () => void, shortcut?: string, close?: () => void) {
    return <MenuItem shortcut={shortcut} onSelect={() => { fn(); close?.() }}>{label}</MenuItem>
  }

  return (
    <Dropdown icon={<MousePointer />} label="Select">
      {(close) => (
        <>
          {item('All', () => selectAll(font), 'Ctrl+A', close)}
          {item('Numbers 0-9', () => selectNumbers(font), undefined, close)}
          {item('Uppercase A-Z', () => selectUppercase(font), undefined, close)}
          {item('Lowercase a-z', () => selectLowercase(font), undefined, close)}
          {item('Symbols', () => selectSymbols(font), undefined, close)}
          <div class="control-separator" />
          {item('Invert Selection', () => invertSelection(font), undefined, close)}
          {item('None', () => selectNone(font), undefined, close)}
        </>
      )}
    </Dropdown>
  )
}
