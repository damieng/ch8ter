import { useEffect, useState } from 'preact/hooks'
import { signal } from '@preact/signals'
import { ArrowLeftRight, Magnet, Pipette } from 'lucide-preact'
import { type Paint, type PaintButton, cssColor, rgbaFromHex, snapColor } from '../fontColor'
import { type Oklch, MAX_CHROMA, oklchFromRgba, rgbaFromOklch } from '../oklch'
import { colorsByUse, swapPaint } from '../palette'
import { colorLabel } from '../splitFont'
import { IS_MAC, modKey } from '../shortcuts'
import { type FontInstance, buttonPaint } from '../store'
import { snapMixed, snapsMixed } from '../systemPalettes'
import { Button, ControlGroup, MenuHeading, MenuSeparator } from './Controls'
import { Dropdown } from './Dropdown'
import { RangeField } from './Fields'
import { PaletteChips } from './PaletteChips'
import { Patch } from './Patch'

/** The button whose color the next click on any pixel grid sets, while the eyedropper is on. */
export const picking = signal<{ font: FontInstance; button: PaintButton } | null>(null)

/** Where the sliders start when the button erases, as that has no color of its own. */
const START: Oklch = { ...oklchFromRgba(rgbaFromHex('#dc2626')), a: 0 }

const STOPS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]

/** A track showing the color that each position of a slider would give. */
function track(at: (position: number) => Oklch): string {
  return `linear-gradient(to right, ${STOPS.map(i => cssColor(rgbaFromOklch(at(i / 12)))).join(', ')})`
}

/** Colors to choose for one mouse button: those of the font, any other by slider, or one from a pixel. */
function PaintPanel({ font, button, close }: { font: FontInstance; button: PaintButton; close: () => void }) {
  const color = font.color.value!
  const paint = buttonPaint(font, button)
  // The sliders keep what was asked for, as rounding to a palette color would make them creep
  const [draft, setDraft] = useState<{ paint: Paint; value: Oklch } | null>(null)
  const entry = typeof paint === 'number' ? color.palette[paint] : paint
  const value = draft && draft.paint === font.paint[button].value ? draft.value
    : paint === 0 ? START : oklchFromRgba(entry.rgba)
  const solid = { ...value, a: 1 }
  const { swatches } = color
  const snapped = paint === 0 || entry.text ? null : snapColor(color, entry)

  function choose(next: Paint, slid?: Oklch) {
    font.paint[button].value = next
    setDraft(slid ? { paint: next, value: slid } : null)
  }

  function slide(change: Partial<Oklch>) {
    // Changing the color of an eraser makes it a brush
    const next = { ...value, ...paint === 0 && !('a' in change) ? { a: 1 } : {}, ...change }
    const text = !!entry.text && 'a' in change
    const rgba = text ? ((entry.rgba & ~255) | Math.round(next.a * 255)) >>> 0 : snapMixed(color, rgbaFromOklch(next))
    choose((rgba & 255) === 0 ? 0 : text ? { rgba, text } : { rgba }, next)
  }

  return (
    <div class="palette-panel" data-surface="row">
      <div class="palette-top">
        <div class="palette-recent" role="group" aria-label="Recent colors">
          {[0, ...colorsByUse(font)].map(i => (
            <Button key={i} intent="swatch" pressed={i === paint}
              label={i === 0 ? 'Transparent (erase)' : colorLabel(color, i)}
              onClick={() => { choose(i); close() }}>
              <Patch entry={color.palette[i]} />
            </Button>
          ))}
        </div>
        <Button label="Pick from a pixel in any pixel editor (Escape cancels)" icon={<Pipette />}
          onClick={() => { picking.value = { font, button }; close() }} />
      </div>
      {swatches && snapsMixed(swatches) && <MenuHeading>Mixed colors snap to {swatches.name}</MenuHeading>}
      {swatches && !snapsMixed(swatches) && <>
        <MenuHeading>{swatches.name}</MenuHeading>
        <PaletteChips swatches={swatches} current={entry.text || (entry.rgba & 255) < 255 ? undefined : cssColor(entry.rgba).slice(0, 7)}
          onPick={hex => { choose({ rgba: rgbaFromHex(hex) }); close() }} />
      </>}
      <MenuSeparator />
      <RangeField label="Lightness" showLabel min={0} max={100} value={Math.round(value.l * 100)}
        formatted={`${Math.round(value.l * 100)}%`} track={track(p => ({ ...solid, l: p }))}
        onChange={v => slide({ l: v / 100 })} />
      <RangeField label="Chroma" showLabel min={0} max={MAX_CHROMA * 1000} value={Math.round(value.c * 1000)}
        formatted={value.c.toFixed(3)} track={track(p => ({ ...solid, c: p * MAX_CHROMA }))}
        onChange={v => slide({ c: v / 1000 })} />
      <RangeField label="Hue" showLabel min={0} max={360} value={Math.round(value.h)}
        formatted={`${Math.round(value.h)}°`} track={track(p => ({ ...solid, h: p * 360 }))}
        onChange={v => slide({ h: v })} />
      <RangeField label="Opacity" showLabel min={0} max={100} value={Math.round(value.a * 100)}
        formatted={`${Math.round(value.a * 100)}%`} track={track(p => ({ ...value, a: p }))}
        onChange={v => slide({ a: v / 100 })} />
      <div class="palette-snap">
        <Button icon={<Magnet />} label="Snap to Palette" disabled={!snapped || snapped.rgba === entry.rgba}
          title={`Snap to the nearest color in ${swatches ? swatches.name : 'the font'}`}
          onClick={() => choose({ rgba: snapped!.rgba })} />
      </div>
    </div>
  )
}

function ColorButton({ font, button, label }: { font: FontInstance; button: PaintButton; label: string }) {
  const paint = buttonPaint(font, button)
  const target = picking.value
  return (
    <Dropdown label={label} iconOnly align="right" applied={target?.font === font && target.button === button}
      icon={<Patch entry={typeof paint === 'number' ? font.color.value!.palette[paint] : paint} />}>
      {close => <PaintPanel font={font} button={button} close={close} />}
    </Dropdown>
  )
}

/** The colors that the left and right mouse buttons draw with. */
export function PaintColors({ font }: { font: FontInstance }) {
  useEffect(() => {
    const cancel = (e: KeyboardEvent) => { if (e.key === 'Escape') picking.value = null }
    document.addEventListener('keydown', cancel)
    return () => {
      document.removeEventListener('keydown', cancel)
      if (picking.value?.font === font) picking.value = null
    }
  }, [font])
  return (
    <ControlGroup label="Drawing colors" layout="paint">
      <ColorButton font={font} button="left" label="Left button color" />
      <Button intent="quiet" label="Swap left and right colors" icon={<ArrowLeftRight />} onClick={() => swapPaint(font)} />
      <ColorButton font={font} button="right" label="Right button color" />
    </ControlGroup>
  )
}

/** Whether the keys held make a click pick a color. On a Mac only Option does, as Ctrl+click is the right button. */
export function holdsEyedropper(e: Pick<MouseEvent, 'ctrlKey' | 'shiftKey' | 'altKey'>, mac = IS_MAC): boolean {
  return e.altKey || !mac && e.ctrlKey && !e.shiftKey
}

/** Whether the keys held make every tool erase. */
export function holdsEraser(e: Pick<MouseEvent, 'ctrlKey' | 'metaKey' | 'shiftKey'>, mac = IS_MAC): boolean {
  return modKey(e, mac) && e.shiftKey
}

/** Give a mouse button the color of a pixel, which can be in another font. A transparent pixel makes it erase. */
export function pickPaint(font: FontInstance, button: PaintButton, source: FontInstance, index: number) {
  font.paint[button].value = font === source || index === 0 ? index
    : source.color.value?.palette[index] ?? { rgba: 0xff, text: true }
}
