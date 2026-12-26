import type { Swatches } from '../fontColor'
import { paletteLayout } from '../systemPalettes'
import { Button } from './Controls'

/** Every color of a palette, to choose one. Large machine palettes show a column of shades for each hue. */
export function PaletteChips({ swatches, label = swatches.name, current, onPick }: {
  swatches: Swatches
  label?: string
  current?: string
  onPick: (color: string) => void
}) {
  const lists = paletteLayout(swatches)
  const chips = (colors: string[]) => colors.map(color => (
    <Button key={color} intent="swatch" pressed={color === current} label={color.toUpperCase()} onClick={() => onPick(color)}>
      <span style={{ backgroundColor: color }} />
    </Button>
  ))
  return lists.length > 1
    ? <div class="palette-columns" role="group" aria-label={label}>{lists.map((list, i) => <div key={i}>{chips(list)}</div>)}</div>
    : <div class="palette-machine" role="group" aria-label={label}>{chips(lists[0])}</div>
}
