import { NumberField } from './Fields'

interface Props {
  label: string
  w: number
  h: number
  onW: (v: number) => void
  onH: (v: number) => void
  min?: number
  max?: number
}

export function SizeField({ label, w, h, onW, onH, min = 0, max = 999 }: Props) {
  return (
    <fieldset class="field-size">
      <legend>{label}</legend>
      <div class="field-line">
        <NumberField label={label + ' horizontal'} hideLabel value={w} min={min} max={max} onChange={onW} />
        <span aria-hidden="true">×</span>
        <NumberField label={label + ' vertical'} hideLabel value={h} min={min} max={max} onChange={onH} />
      </div>
    </fieldset>
  )
}
