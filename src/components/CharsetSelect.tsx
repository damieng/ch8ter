import { sortedCharsets, type Charset } from '../store'
import { Select } from './Controls'

interface Props {
  value: Charset
  onChange: (v: Charset) => void
}

export function CharsetSelect({ value, onChange }: Props) {
  return (
    <Select label="Codepage" value={value} onChange={e => onChange(e.currentTarget.value as Charset)}>
      {sortedCharsets().map(([key, def]) => (
        <option key={key} value={key}>{def.label}</option>
      ))}
    </Select>
  )
}
