import {
  FlipHorizontal, FlipVertical, Contrast, RotateCw, RotateCcw,
  ArrowUp, ArrowDown, ArrowLeft, ArrowRight,
} from 'lucide-preact'
import { CenterHIcon } from './CenterHIcon'
import { Button, ControlGroup } from './Controls'
import {
  type GlyphTransform, flipXBytes, flipYBytes, invertBytes, rotateCWBytes, rotateCCWBytes,
  shiftUp, shiftDown, shiftLeft, shiftRight, centerHorizontalBytes,
} from '../glyphTransforms'

const transforms = [
  [FlipHorizontal, flipXBytes, 'Flip X'],
  [FlipVertical, flipYBytes, 'Flip Y'],
  [Contrast, invertBytes, 'Invert'],
  [RotateCw, rotateCWBytes, 'Rotate CW'],
  [RotateCcw, rotateCCWBytes, 'Rotate CCW'],
  [ArrowUp, shiftUp, 'Shift Up'],
  [ArrowDown, shiftDown, 'Shift Down'],
  [ArrowLeft, shiftLeft, 'Shift Left'],
  [ArrowRight, shiftRight, 'Shift Right'],
  [CenterHIcon, centerHorizontalBytes, 'Center H'],
] as const

export function TransformButtons({ selection, apply }: {
  selection?: boolean
  apply: (transform: GlyphTransform, label: string) => void
}) {
  const actions = transforms.map(([Icon, transform, label]) => (
    <Button key={label} icon={<Icon />} label={label === 'Center H' ? 'Center horizontal' : label}
      onClick={() => apply(transform, label)} />
  ))
  return selection
    ? <div class="grid grid-cols-5 gap-1 px-2 py-1" role="group" aria-label="Transform selection">{actions}</div>
    : <ControlGroup surface="glyph-transforms" label="Transform glyph">{actions}</ControlGroup>
}
