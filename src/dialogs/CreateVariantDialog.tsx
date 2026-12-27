import type { ComponentChildren } from 'preact'
import { useEffect, useId, useMemo, useRef, useState } from 'preact/hooks'
import { Eye, EyeOff, GripVertical, Plus, X } from 'lucide-preact'
import { glyphCodeForChar } from '../charsets'
import { checkerPattern } from '../checkerboard'
import { Button, Choice, ControlGroup, MenuItem } from '../components/Controls'
import { DialogActions, DialogHeader } from '../components/DialogHeader'
import { DialogOverlay } from '../components/DialogOverlay'
import { Dropdown } from '../components/Dropdown'
import { CheckboxField, ColorField, NumberField, RangeField, submitFields } from '../components/Fields'
import { PresetMenu } from '../components/PresetMenu'
import { type HorizontalAlign, type RenderedVariant, createVariant, renderVariant, variantFileName, variantSuffix } from '../createVariants'
import { entryStyle } from '../fontColor'
import { useRowOrder } from '../hooks/useRowOrder'
import {
  type Recipe, type RecipeSettings, BUILT_IN_RECIPES, EMPTY_RECIPE, MAX_RECIPE_STEPS,
  deleteRecipe, loadRecipes, recipeOptions, recipeSettings, saveRecipe,
} from '../recipes'
import { type FontInstance, bytesPerGlyph, glyphCount } from '../store'
import { type Part, type Step, LIMITS, STEP_LABELS, STEP_TYPES, describeStep, missingPart, newStep } from '../variantSteps'

const SAMPLE_LINES = ['ABCDEGHKMR', 'abcdefghij', '0123456789']
const LINE_LENGTH = 10
/** Larger fonts preview only the sample, as drawing every glyph for each change would lag. */
const DRAW_ALL_UP_TO = 512
/** Rows the preview leaves for a taller cell, so that the settings under it seldom move. */
const ROOM_TO_GROW = 4
const TEXT = '#1e293b'
const ALIGNMENTS: { value: HorizontalAlign; label: string }[] = [
  { value: 'left', label: 'Left' }, { value: 'center', label: 'Center' }, { value: 'right', label: 'Right' },
]

/** Glyphs to preview, line by line. Symbol fonts may have no letters, so they show their first shapes. */
function sampleGlyphs(font: FontInstance): number[][] {
  const count = glyphCount(font)
  const size = bytesPerGlyph(font)
  const inked = (g: number) => g >= 0 && g < count && font.fontData.value.subarray(g * size, (g + 1) * size).some(b => b > 0)
  const lines = SAMPLE_LINES
    .map(line => Array.from(line, ch => glyphCodeForChar(ch, font.charset.value) - font.startChar.value).filter(inked))
    .filter(line => line.length)
  if (lines.length) return lines
  const first: number[] = []
  for (let g = 0; g < count && first.length < LINE_LENGTH; g++) if (inked(g)) first.push(g)
  return first.length ? [first] : []
}

/** `lines` holds positions in the variant's list of glyphs. */
function VariantPreview({ variant, lines, scale }: { variant: RenderedVariant; lines: number[][]; scale: number }) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const { width: w, height: h, palette } = variant
    const lineHeight = h + 1
    const placed = lines.flatMap((line, row) => {
      let x = 0
      return line.map(i => {
        const at = { glyph: variant.glyphs[i], x, y: row * lineHeight }
        x += at.glyph.advance
        return at
      })
    })
    canvas.width = Math.max(1, ...placed.map(({ x }) => x + w)) * scale
    canvas.height = (lines.length * lineHeight - 1) * scale
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = palette ? checkerPattern(ctx, 4) : '#e2e8f0'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    const styles = palette?.map(entry => entryStyle(entry, TEXT))
    for (const { glyph, x, y } of placed) {
      glyph.px.forEach((p, i) => {
        if (!p) return
        ctx.fillStyle = styles?.[p] ?? TEXT
        ctx.fillRect((x + i % w) * scale, (y + Math.floor(i / w)) * scale, scale, scale)
      })
    }
  }, [variant, lines, scale])

  if (!lines.length) return <p class="text-sm text-gray-500">This font has no shapes to preview</p>
  return <canvas ref={ref} class="block" role="img" aria-label="Preview of the variant" style={{ imageRendering: 'pixelated' }} />
}

function Row({ label, disabled, children }: { label: string; disabled?: boolean; children: ComponentChildren }) {
  return (
    <fieldset class="field" disabled={disabled}>
      <span class="field-label">{label}</span>
      <div class="field-body flex flex-wrap items-start gap-2">{children}</div>
    </fieldset>
  )
}

/** A row of choices where one is always picked. */
function Choices<T extends string | number | boolean | null>({ label, value, options, onChange }: {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  const name = useId()
  return (
    <ControlGroup label={label}>
      {options.map(option => (
        <Choice key={String(option.value)} name={name} checked={option.value === value} onChange={() => onChange(option.value)}>
          {option.label}
        </Choice>
      ))}
    </ControlGroup>
  )
}

/** A color of its own, or the one of the shape next to it. */
function InkRow({ color, fallback, onChange }: { color: string | null; fallback: string; onChange: (color: string | null) => void }) {
  const [last, setLast] = useState(color ?? fallback)
  return (
    <Row label="Color">
      <ColorField label="Custom" value={color ?? last} disabled={color === null} onChange={hex => { setLast(hex); onChange(hex) }} />
      <CheckboxField label="Same as shape" checked={color === null} onChange={same => onChange(same ? null : last)} />
    </Row>
  )
}

const PARTS: { value: Part; label: string }[] = [
  { value: 'letter', label: 'Letter' }, { value: 'outline', label: 'Outline' }, { value: 'shadow', label: 'Shadow' },
]

function StepFields({ step, fraction, onChange }: { step: Step; fraction: boolean; onChange: (step: Step) => void }) {
  switch (step.type) {
    case 'weight': return <>
      {(['x', 'y'] as const).map(axis => {
        const value = fraction ? step[axis] : Math.round(step[axis])
        return (
          <Row key={axis} label={axis === 'x' ? 'Across' : 'Up'}>
            <RangeField label={axis === 'x' ? 'Across' : 'Up'} {...LIMITS.weight} step={fraction ? 0.25 : 1} value={value}
              formatted={`${value} px`} onChange={n => onChange({ ...step, [axis]: n })} />
          </Row>
        )
      })}
    </>
    case 'slant': return (
      <Row label="Angle">
        <RangeField label="Angle" {...LIMITS.degrees} value={step.degrees} formatted={`${step.degrees}°`}
          onChange={degrees => onChange({ ...step, degrees })} />
      </Row>
    )
    case 'outline': return <>
      <Row label="Shape">
        <Choices label="Shape" value={step.keep} onChange={keep => onChange({ ...step, keep })}
          options={[{ value: true, label: 'Keep' }, { value: false, label: 'Outline Only' }]} />
      </Row>
      <InkRow color={step.color} fallback="#f59e0b" onChange={color => onChange({ ...step, color })} />
    </>
    case 'shadow': return <>
      {(['x', 'y'] as const).map(axis => (
        <Row key={axis} label={axis === 'x' ? 'Right' : 'Down'}>
          <RangeField label={axis === 'x' ? 'Right' : 'Down'} {...LIMITS.offset} value={step[axis]}
            formatted={`${step[axis]} px`} onChange={n => onChange({ ...step, [axis]: n })} />
        </Row>
      ))}
      <Row label="Style">
        <CheckboxField label="Solid up to the shape" checked={step.solid} onChange={solid => onChange({ ...step, solid })} />
      </Row>
      <InkRow color={step.color} fallback="#64748b" onChange={color => onChange({ ...step, color })} />
    </>
    case 'gradient': return <>
      <Row label="Fill">
        <Choices label="Fill" value={step.part} options={PARTS} onChange={part => onChange({ ...step, part })} />
      </Row>
      <Row label="Colors">
        <ColorField label="Top" value={step.from} onChange={from => onChange({ ...step, from })} />
        <ColorField label="Bottom" value={step.to} onChange={to => onChange({ ...step, to })} />
      </Row>
      <Row label="Bands">
        <RangeField label="Bands" {...LIMITS.bands} value={step.bands} formatted={String(step.bands)}
          onChange={bands => onChange({ ...step, bands })} />
      </Row>
      <Row label="Spread">
        <Choices label="Spread" value={step.span} onChange={span => onChange({ ...step, span })}
          options={[{ value: 'capitals', label: 'Capital Height' }, { value: 'glyph', label: 'Each Glyph' }]} />
      </Row>
    </>
  }
}

/** Shown steps have no `hidden` at all, so that showing one again matches its recipe. */
function toggleStep({ hidden, ...step }: Step): Step {
  return hidden ? step as Step : { ...step, hidden: true } as Step
}

interface StepRow {
  id: number
  step: Step
}

export function CreateVariantDialog({ font, onClose }: { font: FontInstance; onClose: () => void }) {
  const wasProportional = font.spacing.value === 'proportional'
  const nextId = useRef(0)
  const stepsId = useId()
  const [rows, setRows] = useState<StepRow[]>([])
  const [openId, setOpenId] = useState<number | null>(null)
  const [result, setResult] = useState<Omit<RecipeSettings, 'steps'>>(EMPTY_RECIPE)
  const [recipe, setRecipe] = useState<Recipe | null>(null)
  const { listRef, dragging, handleProps } = useRowOrder(setRows)

  const settings = useMemo(() => recipeSettings({ ...result, steps: rows.map(row => row.step) }), [result, rows])
  const options = useMemo(() => recipeOptions(font, settings), [font, settings])
  // The variant is only named after a recipe while it is exactly that recipe
  const name = recipe && JSON.stringify(recipeSettings(recipe)) === JSON.stringify(settings) ? recipe.name : ''
  const changed = !!variantSuffix(font, options)
  // Part of a pixel can only be drawn as a translucent one
  const fraction = result.antialias && result.color !== false
  const toMonospace = wasProportional && result.spacing === 'monospace'

  const { glyphs, lines, all } = useMemo(() => {
    const sample = sampleGlyphs(font)
    const count = glyphCount(font)
    if (count <= DRAW_ALL_UP_TO) return { glyphs: Array.from({ length: count }, (_, g) => g), lines: sample, all: true }
    let position = 0
    return { glyphs: sample.flat(), lines: sample.map(line => line.map(() => position++)), all: false }
  }, [font])
  const variant = useMemo(() => renderVariant(font, options, glyphs), [font, options, glyphs])
  const size = all ? `, with ${variant.width}×${variant.height} cells` : ''
  // From the source alone, so that changing an option never changes the zoom
  const scale = Math.max(1, Math.min(4, Math.floor(340 / (LINE_LENGTH * font.glyphWidth.value))))

  const change = (patch: Partial<typeof result>) => setResult(old => ({ ...old, ...patch }))
  const changeStep = (id: number, step: Step) => setRows(list => list.map(row => row.id === id ? { id, step } : row))

  function addStep(step: Step) {
    const id = nextId.current++
    setRows(list => [...list, { id, step }])
    setOpenId(id)
  }

  function applyRecipe(chosen: Recipe) {
    const { steps, ...rest } = recipeSettings(chosen)
    setRows(steps.map(step => ({ id: nextId.current++, step })))
    setResult(rest)
    setRecipe(chosen)
    setOpenId(null)
  }

  function handleCreate() {
    if (!changed) return
    createVariant(font, options, name)
    onClose()
  }

  return (
    <DialogOverlay onClose={onClose} label="Create Variant">
      <form noValidate onSubmit={submitFields(handleCreate)}
        class="bg-white rounded-lg shadow-2xl border border-gray-300 flex flex-col w-[860px]">
        <DialogHeader title="Create Variant" />
        {/* The dialog is centered, so its height stays the same for as many changes as possible */}
        <div class="p-5 flex flex-wrap items-start content-start gap-5 min-h-[450px] shrink-0 [--label-width:4.5rem]">
          <div class="flex flex-col gap-3 flex-1 basis-[360px] min-w-0">
            <PresetMenu label="Recipes" noun="Recipe" builtIn={BUILT_IN_RECIPES}
              load={loadRecipes} save={title => saveRecipe(title, settings)} remove={deleteRecipe}
              onApply={applyRecipe} onSaved={setRecipe}
              hint="Keeps these steps and settings in this browser, for use with any font." deleteFrom="your saved recipes" />
            {rows.length === 0 && <p class="text-sm text-gray-500">Pick a recipe, or add steps. They are drawn in order.</p>}
            <div ref={listRef} class={`flex flex-col gap-2 empty:hidden ${dragging === null ? '' : 'select-none'}`}>
              {rows.map(({ id, step }, i) => {
                const label = STEP_LABELS[step.type]
                const isOpen = openId === id
                const missing = missingPart(settings.steps, i)
                return (
                  <div key={id} data-row={id} class={`border border-gray-200 p-1 ${dragging === id ? 'bg-blue-100' : ''}`}>
                    <ControlGroup surface="row" label={`Step ${i + 1}, ${label}`}>
                      <Button intent="handle" icon={<GripVertical />} label={`Move step ${i + 1} of ${rows.length}`}
                        disabled={rows.length < 2} {...handleProps(id, i)} />
                      <Button intent="quiet" grow expanded={isOpen} controls={`${stepsId}-${id}`} indicator={isOpen ? 'up' : 'down'}
                        onClick={() => setOpenId(isOpen ? null : id)}>
                        <span class={step.hidden ? 'line-through' : ''}>{label}</span>
                        <span class="flex-1 min-w-0 truncate text-left text-xs text-gray-500">{describeStep(options.steps?.[i] ?? step)}</span>
                      </Button>
                      <Button icon={step.hidden ? <EyeOff /> : <Eye />} label={`${step.hidden ? 'Show' : 'Hide'} ${label}`}
                        onClick={() => changeStep(id, toggleStep(step))} />
                      <Button icon={<X />} label={`Remove ${label}`} onClick={() => setRows(list => list.filter(row => row.id !== id))} />
                    </ControlGroup>
                    {isOpen && <div id={`${stepsId}-${id}`} class="flex flex-col gap-1 px-2 py-2">
                      <StepFields step={step} fraction={fraction} onChange={next => changeStep(id, next)} />
                    </div>}
                    {missing && !step.hidden && <p class="px-2 pb-1 text-xs text-gray-600">No {missing} is drawn before this step, so it has nothing to fill.</p>}
                  </div>
                )
              })}
            </div>
            {rows.length < MAX_RECIPE_STEPS && <div>
              <Dropdown label="Add Step" icon={<Plus />}>
                {close => STEP_TYPES.map(type => (
                  <MenuItem key={type} onSelect={() => { close(); addStep(newStep(type)) }}>{STEP_LABELS[type]}</MenuItem>
                ))}
              </Dropdown>
            </div>}
          </div>
          <div class="flex flex-col gap-3 flex-1 basis-[360px] min-w-0">
            <div class="border border-gray-200 p-3 bg-gray-50 overflow-x-auto">
              <div style={{ minHeight: lines.length * (font.glyphHeight.value + 1 + ROOM_TO_GROW) * scale }}>
                <VariantPreview variant={variant} lines={lines} scale={scale} />
              </div>
            </div>
            <Row label="Spacing">
              <Choices label="Spacing" value={result.spacing} onChange={spacing => change({ spacing })} options={[
                { value: null, label: 'Keep' }, { value: 'monospace', label: 'Monospace' }, { value: 'proportional', label: 'Proportional' },
              ]} />
            </Row>
            {toMonospace && <>
              <NumberField label="Width" unit="px" min={1} max={Math.max(32, font.glyphWidth.value, result.width ?? 0)}
                value={result.width ?? font.glyphWidth.value} onChange={width => change({ width })} />
              <Row label="Align">
                <Choices label="Align" value={result.align} options={ALIGNMENTS} onChange={align => change({ align })} />
              </Row>
            </>}
            <Row label="Cell size">
              <CheckboxField label="Expand as necessary" checked={result.expand} onChange={expand => change({ expand })} />
            </Row>
            <Row label="Colors">
              <Choices label="Colors" value={result.color} onChange={color => change({ color })} options={[
                { value: null, label: 'Auto' }, { value: false, label: 'Mono' }, { value: true, label: 'Color' },
              ]} />
              <CheckboxField label="Anti-alias" checked={result.antialias} disabled={result.color === false}
                onChange={antialias => change({ antialias })} />
            </Row>
            <p class="text-xs text-gray-500">
              {changed
                ? `Opens as ${variantFileName(font, options, name)}${size}. ${font.fileName.value} stays open and unchanged.`
                : 'Nothing changes yet.'}
            </p>
          </div>
        </div>
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button intent="primary" type="submit" disabled={!changed}>Create</Button>
        </DialogActions>
      </form>
    </DialogOverlay>
  )
}
