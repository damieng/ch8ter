import { Button, Choice } from '../components/Controls'
import { useId, useState } from 'preact/hooks'
import { Ruler } from 'lucide-preact'
import { type FontInstance, resizeFont, markPropertiesDirty } from '../store'
import { DialogOverlay } from '../components/DialogOverlay'
import { DialogHeader } from '../components/DialogHeader'
import {
  calcBaseline, calcAscender, calcCapHeight,
  calcXHeight, calcNumericHeight, calcDescender,
} from '../charMetrics'

interface Props {
  font: FontInstance
  onClose: () => void
}

export function MetricsDialog({ font, onClose }: Props) {
  const groupId = useId()
  const [width, setWidth] = useState(font.glyphWidth.value)
  const [height, setHeight] = useState(font.glyphHeight.value)
  const [baseline, setBaseline] = useState(font.baseline.value)
  const [ascender, setAscender] = useState(font.ascender.value)
  const [capHeight, setCapHeight] = useState(font.capHeight.value)
  const [xHeight, setXHeight] = useState(font.xHeight.value)
  const [numericHeight, setNumericHeight] = useState(font.numericHeight.value)
  const [descender, setDescender] = useState(font.descender.value)
  const [anchorX, setAnchorX] = useState<'left' | 'center' | 'right'>('center')
  const [anchorY, setAnchorY] = useState<'top' | 'center' | 'bottom'>('center')

  function calcAbs(fn: (data: Uint8Array, start: number, w: number, h: number) => number) {
    return fn(font.fontData.value, font.startChar.value, font.glyphWidth.value, font.glyphHeight.value)
  }

  function calcRel(fn: (data: Uint8Array, start: number, w: number, h: number, baseline: number) => number) {
    return fn(font.fontData.value, font.startChar.value, font.glyphWidth.value, font.glyphHeight.value, baseline)
  }

  function handleApply() {
    const previousBaseline = font.baseline.value
    let appliedBaseline = baseline
    if (width !== font.glyphWidth.value || height !== font.glyphHeight.value) {
      resizeFont(font, width, height, anchorX, anchorY)
      if (baseline === previousBaseline) appliedBaseline = font.baseline.value
    }
    // Checked after any resize, which is undoable and tracks its own changes
    const metricsChanged = appliedBaseline !== font.baseline.value ||
      ascender !== font.ascender.value || capHeight !== font.capHeight.value ||
      xHeight !== font.xHeight.value || numericHeight !== font.numericHeight.value ||
      descender !== font.descender.value
    font.baseline.value = appliedBaseline
    font.ascender.value = ascender
    font.capHeight.value = capHeight
    font.xHeight.value = xHeight
    font.numericHeight.value = numericHeight
    font.descender.value = descender
    if (metricsChanged) markPropertiesDirty(font)
    onClose()
  }

  const changed = width !== font.glyphWidth.value || height !== font.glyphHeight.value ||
    baseline !== font.baseline.value || ascender !== font.ascender.value ||
    capHeight !== font.capHeight.value || xHeight !== font.xHeight.value ||
    numericHeight !== font.numericHeight.value || descender !== font.descender.value

  const metricInput = "w-14 px-2 py-1 border border-gray-300 rounded text-center text-sm"

  function metricRow(label: string, value: number, setValue: (v: number) => void, calc: () => void, min = -1) {
    return (
      <div data-surface="row" class="flex items-center gap-2">
        <span class="text-sm w-24 shrink-0">{label}</span>
        <input type="number" min={min} max={height} value={value}
          onInput={(e) => { const v = parseInt((e.target as HTMLInputElement).value); setValue(isNaN(v) ? min : v) }}
          class={metricInput} />
        <Button icon={<Ruler />} onClick={calc} label={`Auto-detect ${label.toLowerCase()}`} />
      </div>
    )
  }

  return (
    <DialogOverlay onClose={onClose} label="Glyph Metrics">
      <div class="bg-white rounded-lg shadow-2xl border border-gray-300 flex flex-col min-w-[340px]">
        <DialogHeader title="Glyph Metrics" onClose={onClose} />
        <div class="p-5 flex flex-col gap-4">
        <div class="flex flex-col gap-3">
          <div class="flex items-center gap-2">
            <span class="text-sm w-24">Height</span>
            <input
              type="number" min={1} max={32} value={height}
              onInput={(e) => setHeight(Math.max(1, Math.min(32, parseInt((e.target as HTMLInputElement).value) || 1)))}
              class={metricInput}
            />
            <div data-surface="row" class="control-group ml-1">
              {(['top', 'center', 'bottom'] as const).map(v => (
                <Choice key={v} name={groupId + 'Y'} checked={anchorY === v} onChange={() => setAnchorY(v)}>
                  {v === 'top' ? 'Top' : v === 'center' ? 'Both' : 'Bottom'}
                </Choice>
              ))}
            </div>
          </div>
          <div class="flex items-center gap-2">
            <span class="text-sm w-24">Width</span>
            <input
              type="number" min={1} max={32} value={width}
              onInput={(e) => setWidth(Math.max(1, Math.min(32, parseInt((e.target as HTMLInputElement).value) || 1)))}
              class={metricInput}
            />
            <div data-surface="row" class="control-group ml-1">
              {(['left', 'center', 'right'] as const).map(v => (
                <Choice key={v} name={groupId + 'X'} checked={anchorX === v} onChange={() => setAnchorX(v)}>
                  {v === 'left' ? 'Left' : v === 'center' ? 'Both' : 'Right'}
                </Choice>
              ))}
            </div>
            <span class="ml-2 text-xs text-gray-500">
              Spacing:&nbsp;
              {font.spacing.value === 'proportional' ? 'Proportional (read-only)' : 'Monospace'}
            </span>
          </div>

          <hr class="border-gray-200" />

          <div class="grid grid-cols-2 gap-x-6 gap-y-3">
            {metricRow('Ascender', ascender, setAscender, () => setAscender(calcRel(calcAscender)))}
            {metricRow('Cap height', capHeight, setCapHeight, () => setCapHeight(calcRel(calcCapHeight)))}
            {metricRow('Descender', descender, setDescender, () => setDescender(calcRel(calcDescender)))}
            {metricRow('Numeric height', numericHeight, setNumericHeight, () => setNumericHeight(calcRel(calcNumericHeight)))}
            {metricRow('Baseline', baseline, setBaseline, () => setBaseline(calcAbs(calcBaseline)), 0)}
            {metricRow('x-height', xHeight, setXHeight, () => setXHeight(calcRel(calcXHeight)))}
          </div>

          <p class="text-xs text-gray-400">Set to -1 to hide a guideline.</p>
        </div>

        <div class="flex items-center gap-2">
          <Button onClick={() => {
              setBaseline(calcAbs(calcBaseline))
              const bl = calcAbs(calcBaseline)
              setBaseline(bl)
              const rel = (fn: typeof calcAscender) =>
                fn(font.fontData.value, font.startChar.value, font.glyphWidth.value, font.glyphHeight.value, bl)
              setAscender(rel(calcAscender))
              setCapHeight(rel(calcCapHeight))
              setXHeight(rel(calcXHeight))
              setNumericHeight(rel(calcNumericHeight))
              setDescender(rel(calcDescender))
            }}
            title="Auto-detect all metrics from glyph data"
          >
            Recalculate All
          </Button>
          <div class="ml-auto">
            <Button intent="primary" onClick={handleApply}
              disabled={!changed}
            >
              Apply
            </Button>
          </div>
        </div>
        </div>
      </div>
    </DialogOverlay>
  )
}
