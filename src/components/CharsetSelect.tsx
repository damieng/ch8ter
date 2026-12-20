import { sortedCharsets, type Charset } from '../store'
import { Select } from './Dropdown'

interface Props {
  value: Charset
  onChange: (v: Charset) => void
}

export function CharsetSelect({ value, onChange }: Props) {
  return (
    <Select label="Codepage" value={value} onChange={onChange}
      options={sortedCharsets().map(([key, def]) => ({ value: key, label: def.label }))} />
  )
}
