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
        <div class="py-1 px-3 flex items-center gap-2">
          <input
            type="range" aria-label="Zoom"
            min={min}
            max={max}
            value={value}
            onInput={(e) => onChange(parseInt((e.target as HTMLInputElement).value))}
            class="w-40"
          />
          <span class="text-sm whitespace-nowrap">{value * 100}%</span>
        </div>
      )}
    </Dropdown>
  )
}
