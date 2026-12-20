import { RangeField } from './Fields'
import { ZoomIn } from 'lucide-preact'
import { Dropdown } from './Dropdown'

interface Props {
  value: number
  onChange: (v: number) => void
  min?: number
  max?: number
}

export function ZoomControl({ value, onChange, min = 1, max = 10 }: Props) {
  return (
    <Dropdown
      icon={<ZoomIn />} label={`${value * 100}%`} title="Zoom"
      align="right"
    >
      {() => (
        <div class="px-3">
          <RangeField label="Zoom" min={min} max={max} value={value}
            formatted={`${value * 100}%`} onChange={onChange} />
        </div>
      )}
    </Dropdown>
  )
}
