import { NumberField, submitFields } from '../components/Fields'
import { Button, Choice, ControlGroup } from '../components/Controls'
import { useId, useState } from 'preact/hooks'
import { Ruler } from 'lucide-preact'
import { type FontInstance, resizeFont, markPropertiesDirty } from '../store'
import { DialogOverlay } from '../components/DialogOverlay'
import { DialogHeader, DialogActions } from '../components/DialogHeader'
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
  // Auto-detection replaces even an invalid draft whose last valid value
  // happens to match the detected metric.
  const [revisions, setRevisions] = useState<Record<string, number>>({})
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

  function metricRow(label: string, value: number, setValue: (v: number) => void, calc: () => number, min = -1, max = height) {
    function detect() {
      setValue(calc())
      setRevisions(prev => ({ ...prev, [label]: (prev[label] ?? 0) + 1 }))
    }
    return (
      <div data-surface="row" class="flex items-start gap-2">
        <NumberField key={`${revisions.all ?? 0}-${revisions[label] ?? 0}`} label={label}
          value={value} onChange={setValue} min={min} max={max} />
        <Button icon={<Ruler />} onClick={detect} label={`Auto-detect ${label.toLowerCase()}`} />
      </div>
    )
  }

  return (
    <DialogOverlay onClose={onClose} label="Glyph Metrics">
      <form noValidate onSubmit={submitFields(handleApply)} class="bg-white rounded-lg shadow-2xl border border-gray-300 flex flex-col min-w-[340px]">
        <DialogHeader title="Glyph Metrics" onClose={onClose} />
        <div class="p-5 flex flex-col gap-4">
        <div class="flex flex-col gap-3">
          <div class="flex flex-wrap items-start gap-2 [--label-width:6rem]">
            <NumberField label="Height" min={1} max={Math.max(32, font.glyphHeight.value)}
              value={height} onChange={setHeight} />
            <ControlGroup label="Height alignment">
              {(['top', 'center', 'bottom'] as const).map(v => (
                <Choice key={v} name={groupId + 'Y'} checked={anchorY === v} onChange={() => setAnchorY(v)}>
                  {v === 'top' ? 'Top' : v === 'center' ? 'Both' : 'Bottom'}
                </Choice>
              ))}
            </ControlGroup>
          </div>
          <div class="flex flex-wrap items-start gap-2 [--label-width:6rem]">
            <NumberField label="Width" min={1} max={Math.max(32, font.glyphWidth.value)}
              value={width} onChange={setWidth} />
            <ControlGroup label="Width alignment">
              {(['left', 'center', 'right'] as const).map(v => (
                <Choice key={v} name={groupId + 'X'} checked={anchorX === v} onChange={() => setAnchorX(v)}>
                  {v === 'left' ? 'Left' : v === 'center' ? 'Both' : 'Right'}
                </Choice>
              ))}
            </ControlGroup>
            <span class="ml-2 text-xs text-gray-500 self-center">
              Spacing:&nbsp;
              {font.spacing.value === 'proportional' ? 'Proportional (read-only)' : 'Monospace'}
            </span>
          </div>

          <hr class="border-gray-200" />

          <div class="grid sm:grid-cols-2 gap-x-6 gap-y-3 [--label-width:6rem]">
            {metricRow('Ascender', ascender, setAscender, () => calcRel(calcAscender))}
            {metricRow('Cap height', capHeight, setCapHeight, () => calcRel(calcCapHeight))}
            {metricRow('Descender', descender, setDescender, () => calcRel(calcDescender))}
            {metricRow('Numeric height', numericHeight, setNumericHeight, () => calcRel(calcNumericHeight))}
            {metricRow('Baseline', baseline, setBaseline, () => calcAbs(calcBaseline), 0,
              baseline === font.baseline.value ? Math.max(height, baseline) : height)}
            {metricRow('x-height', xHeight, setXHeight, () => calcRel(calcXHeight))}
          </div>

          <p class="text-xs text-gray-400">Set a guideline to -1 to hide it. Baseline must be 0 or higher.</p>
        </div>
        </div>
        <DialogActions>
          <Button onClick={() => {
              setRevisions(prev => ({ all: (prev.all ?? 0) + 1 }))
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
            <Button intent="primary" type="submit"
              disabled={!changed}
            >
              Apply
            </Button>
          </div>
        </DialogActions>
      </form>
    </DialogOverlay>
  )
}
