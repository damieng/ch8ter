import { ArrowUp, ArrowDown, ArrowLeft, ArrowRight } from 'lucide-preact'
import { CenterIcon, FlipXIcon, FlipYIcon, InvertIcon, RotateCCWIcon, RotateCWIcon } from './icons'
import { Button, ControlGroup } from './Controls'
import {
  type GlyphTransform, flipXBytes, flipYBytes, invertBytes, rotateCWBytes, rotateCCWBytes,
  shiftUp, shiftDown, shiftLeft, shiftRight, centerHorizontalBytes,
} from '../glyphTransforms'

const transforms = [
  [FlipXIcon, flipXBytes, 'Flip X'],
  [FlipYIcon, flipYBytes, 'Flip Y'],
  [InvertIcon, invertBytes, 'Invert'],
  [RotateCWIcon, rotateCWBytes, 'Rotate CW'],
  [RotateCCWIcon, rotateCCWBytes, 'Rotate CCW'],
  [ArrowUp, shiftUp, 'Shift Up'],
  [ArrowDown, shiftDown, 'Shift Down'],
  [ArrowLeft, shiftLeft, 'Shift Left'],
  [ArrowRight, shiftRight, 'Shift Right'],
  [CenterIcon, centerHorizontalBytes, 'Center H'],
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
    ? <ControlGroup layout="tools" label="Transform selection">{actions}</ControlGroup>
    : <ControlGroup surface="glyph-transforms" label="Transform glyph">{actions}</ControlGroup>
}
