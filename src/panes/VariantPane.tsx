import { type ComponentChildren, type JSX, Fragment } from 'preact'
import { batch } from '@preact/signals'
import { createPortal } from 'preact/compat'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { Eye, EyeOff, GripVertical, Plus, X } from 'lucide-preact'
import { CornerIcon } from '../components/icons'
import { checkerPattern } from '../checkerboard'
import { Button, Choice, ControlGroup, MenuItem, MenuSeparator } from '../components/Controls'
import { DialogActions } from '../components/DialogHeader'
import { Dropdown } from '../components/Dropdown'
import {
  AngleField, CheckboxField, ColorField, NumberField, OffsetField, RangeField, StopsField, bandTrack, handleRect, pickFile, submitFields,
} from '../components/Fields'
import { AnchoredPopup } from '../components/AnchoredPopup'
import { PartIcon } from '../components/PartIcon'
import { PresetMenu } from '../components/PresetMenu'
import { RecipePicture } from '../components/RecipePicture'
import { type HorizontalAlign, type RenderedVariant, createVariant, renderVariant, variantFileName, variantSuffix } from '../createVariants'
import { ErrorDialog } from '../dialogs/ErrorDialog'
import { download } from '../download'
import { hexOpacity, withOpacity } from '../fontColor'
import { type DitherSize, type GradientStop, bandColors, colorAt, widestGap } from '../gradient'
import { useFontVersion } from '../hooks/useFontVersion'
import { useRowOrder } from '../hooks/useRowOrder'
import {
  type Recipe, type RecipeSettings, BUILT_IN_RECIPES, EMPTY_RECIPE, MAX_RECIPE_STEPS,
  MAX_RECENT, addRecipes, describeImport, describeRecipe, execDeleteRecipe, loadRecipes, loadUnsavedRecipes, parseRecipeFile, recipeFile, recipeOptions,
  recipeSettings, rememberRecipe, saveRecipe,
} from '../recipes'
import { historyKey } from '../shortcuts'
import { type FontInstance, glyphCount } from '../store'
import { inkColors, sampleGlyphs } from '../variantSample'
import {
  type GradientStep, type InnerStep, type Part, type ShadowStyle, type ShineStep, type Step,
  LIMITS, STEP_GROUPS, STEP_LABELS, describeFall, describeSide, describeStep, isLight, missingPart, newStep, paintsLetter,
} from '../variantSteps'

/** The zoom leaves room for about this many letters across. */
const LETTERS_ACROSS = 10
/** Larger fonts preview only this many glyphs, as drawing every one for each change would lag. */
const DRAW_ALL_UP_TO = 512
const ALIGNMENTS: { value: HorizontalAlign; label: string }[] = [
  { value: 'left', label: 'Left' }, { value: 'center', label: 'Center' }, { value: 'right', label: 'Right' },
]

/** Fills all the space it gets with letters, over and over. `order` holds positions in the variant's list of glyphs. */
function VariantPreview({ variant, order, cellWidth }: { variant: RenderedVariant; order: number[]; cellWidth: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [space, setSpace] = useState({ width: 0, height: 0 })

  useLayoutEffect(() => {
    const box = ref.current!.parentElement!
    const measure = () => setSpace(old => old.width === box.clientWidth && old.height === box.clientHeight
      ? old : { width: box.clientWidth, height: box.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => {
    const canvas = ref.current!
    canvas.width = space.width
    canvas.height = space.height
    // From the source alone, so that changing an option never changes the zoom
    const scale = Math.max(1, Math.min(4, Math.floor(space.width / (LETTERS_ACROSS * cellWidth))))
    const across = Math.floor(space.width / scale)
    const down = Math.floor(space.height / scale)
    if (!across || !down) return
    const { width: w, height: h, palette } = variant
    const colors = inkColors(variant)
    const image = new ImageData(across, down)
    const pixels = new DataView(image.data.buffer)
    let x = 0, y = 0
    for (let n = 0; order.length; n++) {
      const { px, advance } = variant.glyphs[order[n % order.length]]
      if (x && x + advance > across) {
        x = 0
        y += h
      }
      // Only whole rows, but at least one
      if (y && y + h > down) break
      px.forEach((p, i) => {
        const toX = x + i % w
        const toY = y + Math.floor(i / w)
        if (p && toX < across && toY < down) pixels.setUint32((toY * across + toX) * 4, colors[p])
      })
      x += advance
    }
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = palette ? checkerPattern(ctx, 4) : '#e2e8f0'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    const small = document.createElement('canvas')
    small.width = across
    small.height = down
    small.getContext('2d')!.putImageData(image, 0, 0)
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(small, 0, 0, across * scale, down * scale)
  }, [variant, order, cellWidth, space])

  return (
    <div class="relative flex-1 min-h-[200px] border border-gray-200 overflow-hidden">
      <canvas ref={ref} class="absolute inset-0" role="img" aria-label="Preview of the copy" />
      {order.length === 0 && <p class="absolute inset-0 p-3 text-sm text-gray-500 bg-gray-50">This font has no shapes to preview</p>}
    </div>
  )
}

function Row({ label, disabled, children }: { label: string; disabled?: boolean; children: ComponentChildren }) {
  return (
    <fieldset class="field" disabled={disabled}>
      <span class="field-label">{label}</span>
      <div class="field-body flex flex-wrap items-start gap-2">{children}</div>
    </fieldset>
  )
}

/** Fields in a drop-down, which look as they do in a window. */
function Settings({ children }: { children: ComponentChildren }) {
  return <div data-surface="dialog"><div class="flex flex-col gap-2 p-2 [--label-width:4.5rem]">{children}</div></div>
}

/** A row of choices where one is always picked. */
function Choices<T extends string | number | boolean | null>({ label, value, options, onChange }: {
  label: string
  value: T
  /** With an icon, the label is only its tooltip and name. */
  options: { value: T; label: string; icon?: ComponentChildren }[]
  onChange: (value: T) => void
}) {
  const name = useId()
  return (
    <ControlGroup label={label}>
      {options.map(option => (
        <Choice key={String(option.value)} name={name} checked={option.value === value} label={option.icon ? option.label : undefined}
          onChange={() => onChange(option.value)}>
          {option.icon ?? option.label}
        </Choice>
      ))}
    </ControlGroup>
  )
}

/** A pad to drag to a direction and a distance, with both in words beside it. */
function OffsetRow({ label, x, y, max, formatted, onChange }: {
  label: string
  x: number
  y: number
  max: number
  formatted: string
  onChange: (offset: { x: number; y: number }) => void
}) {
  return (
    <Row label={label}>
      <div class="flex items-center gap-3">
        <OffsetField label={label} x={x} y={y} max={max} formatted={formatted} onChange={(toX, toY) => onChange({ x: toX, y: toY })} />
        <span class="text-sm">{formatted}</span>
      </div>
    </Row>
  )
}

function OpacityRow({ color, disabled, onChange }: { color: string; disabled?: boolean; onChange: (color: string) => void }) {
  const percent = hexOpacity(color)
  return (
    <Row label="Opacity" disabled={disabled}>
      <RangeField label="Opacity" {...LIMITS.opacity} value={percent} formatted={`${percent}%`}
        onChange={n => onChange(withOpacity(color, n))} />
    </Row>
  )
}

/** Color inputs only know opaque colors, so the opacity stays as it was. */
const recolor = (old: string, hex: string) => withOpacity(hex, hexOpacity(old))

/** A color of its own, or the one of the shape next to it. */
function InkRow({ color, fallback, onChange }: { color: string | null; fallback: string; onChange: (color: string | null) => void }) {
  const [last, setLast] = useState(color ?? fallback)
  const shown = color ?? last
  const choose = (next: string) => { setLast(next); onChange(next) }
  return <>
    <Row label="Color">
      <ColorField label="Color" showValue value={shown.slice(0, 7)} disabled={color === null} onChange={hex => choose(recolor(shown, hex))} />
      <CheckboxField label="Same as shape" checked={color === null} onChange={same => onChange(same ? null : last)} />
    </Row>
    <OpacityRow color={shown} disabled={color === null} onChange={choose} />
  </>
}

const PARTS: { value: Part; label: string; icon: ComponentChildren }[] = [
  { value: 'letter', label: 'Letter', icon: <PartIcon part="letter" /> },
  { value: 'outline', label: 'Outline', icon: <PartIcon part="outline" /> },
  { value: 'shadow', label: 'Shadow', icon: <PartIcon part="shadow" /> },
]

function PartRow({ part, onChange, children }: { part: Part; onChange: (part: Part) => void; children?: ComponentChildren }) {
  return <Row label="Fill"><Choices label="Fill" value={part} options={PARTS} onChange={onChange} />{children}</Row>
}

const DITHERS: { value: DitherSize | null; label: string }[] = [
  { value: null, label: 'Off' }, { value: 2, label: '2×2' }, { value: 4, label: '4×4' },
]

/** Bands with straight edges have no `dither` at all, as in recipes from before there was one. */
function withDither({ dither: _, ...step }: GradientStep, dither: DitherSize | null): GradientStep {
  return dither ? { ...step, dither } : step
}

function GradientFields({ step, onChange }: { step: GradientStep; onChange: (step: Step) => void }) {
  const [picked, setPicked] = useState(0)
  const [isOpen, setOpen] = useState(false)
  const bar = useRef<HTMLDivElement>(null)
  const { stops, bands } = step
  const selected = Math.min(picked, stops.length - 1)
  const stop = stops[selected]
  const track = bandTrack(bandColors(stops, bands))
  const isFull = stops.length >= LIMITS.stops.max

  const changeStop = (index: number, patch: Partial<GradientStop>) =>
    onChange({ ...step, stops: stops.map((s, i) => i === index ? { ...s, ...patch } : s) })

  function addStop(at: number) {
    const next = [...stops, { color: colorAt(stops, at), at }]
    // Every color needs a band to be seen in
    onChange({ ...step, stops: next, bands: Math.max(bands, next.length) })
    setPicked(stops.length)
    setOpen(true)
  }

  /** `focus` is the color to go back to, if any. */
  function close(focus?: number) {
    setOpen(false)
    if (focus !== undefined) bar.current?.querySelectorAll('input')[focus]?.focus({ preventScroll: true })
  }

  return <>
    <PartRow part={step.part} onChange={part => onChange({ ...step, part })}>
      <div class="flex items-center gap-1">
        <span class="text-sm">Gradient</span>
        <AngleField label="Gradient direction" value={step.angle} onChange={angle => onChange({ ...step, angle })} />
        <NumberField label="Degrees" hideLabel unit="°" {...LIMITS.angle} value={step.angle} onChange={angle => onChange({ ...step, angle })} />
      </div>
    </PartRow>
    <Row label="Colors">
      <StopsField label="Colors" stops={stops} selected={selected} open={isOpen} track={track} barRef={bar} onSelect={setPicked}
        onOpen={(index, again) => { setPicked(index); setOpen(!(isOpen && again)) }}
        onMove={(index, at) => changeStop(index, { at })} onAdd={isFull ? undefined : addStop} />
    </Row>
    {isOpen && (
      <AnchoredPopup label={`Color ${selected + 1}`} owner={bar} anchor={() => handleRect(bar.current!, stop.at)} onClose={refocus => close(refocus ? selected : undefined)}>
        <Settings>
          <Row label="Color">
            <ColorField label="Color" showValue value={stop.color.slice(0, 7)} onChange={hex => changeStop(selected, { color: recolor(stop.color, hex) })} />
            <ControlGroup label="Add or remove">
              <Button icon={<Plus />} label="Add Color" disabled={isFull} onClick={() => addStop(widestGap(stops))} />
              <Button icon={<X />} label="Remove Color" disabled={stops.length <= LIMITS.stops.min} onClick={() => {
                onChange({ ...step, stops: stops.filter((_, i) => i !== selected) })
                const before = Math.max(0, selected - 1)
                setPicked(before)
                close(before)
              }} />
            </ControlGroup>
          </Row>
          <NumberField label="Position" unit="%" {...LIMITS.at} value={stop.at} onChange={at => changeStop(selected, { at })} />
          <OpacityRow color={stop.color} onChange={color => changeStop(selected, { color })} />
        </Settings>
      </AnchoredPopup>
    )}
    <Row label="Bands">
      <RangeField label="Bands" {...LIMITS.bands} value={bands} formatted={String(bands)} onChange={n => onChange({ ...step, bands: n })} />
    </Row>
    <Row label="Dither">
      <Choices label="Dither" value={step.dither ?? null} options={DITHERS} onChange={dither => onChange(withDither(step, dither))} />
      <CheckboxField label="Fit each glyph" checked={step.span === 'glyph'} onChange={each => onChange({ ...step, span: each ? 'glyph' : 'capitals' })} />
    </Row>
  </>
}

function InnerFields({ step, onChange }: { step: InnerStep; onChange: (step: Step) => void }) {
  const { round, size, x, y, color } = step
  return <>
    <Row label="Edges">
      <Choices label="Edges" value={round} onChange={next => onChange({ ...step, round: next })}
        options={[{ value: false, label: 'One Side' }, { value: true, label: 'All Round' }]} />
    </Row>
    {round ? (
      <Row label="Size">
        <RangeField label="Size" {...LIMITS.innerSize} value={size} formatted={`${size} px`} onChange={n => onChange({ ...step, size: n })} />
      </Row>
    ) : (
      <OffsetRow label="Side" x={x} y={y} max={LIMITS.inner.max} formatted={describeSide(x, y)}
        onChange={offset => onChange({ ...step, ...offset })} />
    )}
    <Row label="Color">
      <ColorField label="Color" showValue value={color.slice(0, 7)} onChange={hex => onChange({ ...step, color: recolor(color, hex) })} />
    </Row>
    <OpacityRow color={color} onChange={next => onChange({ ...step, color: next })} />
  </>
}

const CORNERS = [
  { value: 'Top Left', label: 'Top Left', icon: <CornerIcon />, x: -1, y: -1 }, { value: 'Top Right', label: 'Top Right', icon: <CornerIcon right />, x: 1, y: -1 },
  { value: 'Bottom Left', label: 'Bottom Left', icon: <CornerIcon bottom />, x: -1, y: 1 }, { value: 'Bottom Right', label: 'Bottom Right', icon: <CornerIcon right bottom />, x: 1, y: 1 },
] as const

function ShineFields({ step, onChange }: { step: ShineStep; onChange: (step: Step) => void }) {
  const { inset, size, glow, color } = step
  const corner = CORNERS.find(c => c.x === step.x && c.y === step.y)!
  return <>
    <Row label="Corner">
      <Choices label="Corner" value={corner.value} options={[...CORNERS]} onChange={value => {
        const { x, y } = CORNERS.find(c => c.value === value)!
        onChange({ ...step, x, y })
      }} />
    </Row>
    <Row label="Inset">
      <RangeField label="Inset" {...LIMITS.inset} value={inset} formatted={`${inset} px`} onChange={n => onChange({ ...step, inset: n })} />
    </Row>
    <Row label="Size">
      <RangeField label="Size" {...LIMITS.innerSize} value={size} formatted={`${size} px`} onChange={n => onChange({ ...step, size: n })} />
    </Row>
    <Row label="Glow">
      <RangeField label="Glow" {...LIMITS.glow} step={5} value={glow} formatted={glow ? `${glow}%` : 'Off'} onChange={n => onChange({ ...step, glow: n })} />
    </Row>
    <Row label="Color">
      <ColorField label="Color" showValue value={color.slice(0, 7)} onChange={hex => onChange({ ...step, color: recolor(color, hex) })} />
    </Row>
    <OpacityRow color={color} onChange={next => onChange({ ...step, color: next })} />
  </>
}

const SHADOW_CHOICES: { value: ShadowStyle; label: string }[] = [
  { value: 'copy', label: 'Copy' }, { value: 'solid', label: 'Solid' }, { value: 'block', label: 'Block' },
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
    case 'drip': return <>
      <Row label="Length">
        <RangeField label="Length" {...LIMITS.dripLength} value={step.length} formatted={`${step.length} px`} onChange={length => onChange({ ...step, length })} />
      </Row>
      <Row label="Width">
        <RangeField label="Width" {...LIMITS.dripWidth} value={step.width} formatted={`${step.width} px`} onChange={width => onChange({ ...step, width })} />
      </Row>
      <Row label="Amount">
        <RangeField label="Amount" {...LIMITS.amount} step={5} value={step.amount} formatted={`${step.amount}%`} onChange={amount => onChange({ ...step, amount })} />
      </Row>
      <Row label="Pattern">
        <RangeField label="Pattern" {...LIMITS.pattern} value={step.pattern} formatted={String(step.pattern)} onChange={pattern => onChange({ ...step, pattern })} />
      </Row>
      <InkRow color={step.color} fallback="#65a30d" onChange={color => onChange({ ...step, color })} />
    </>
    case 'outline': return <>
      <Row label="Shape">
        <Choices label="Shape" value={step.keep} onChange={keep => onChange({ ...step, keep })}
          options={[{ value: true, label: 'Keep' }, { value: false, label: 'Outline Only' }]} />
      </Row>
      <InkRow color={step.color} fallback="#000000" onChange={color => onChange({ ...step, color })} />
    </>
    case 'shadow': return <>
      <OffsetRow label="Offset" x={step.x} y={step.y} max={LIMITS.offset.max} formatted={describeFall(step.x, step.y)}
        onChange={offset => onChange({ ...step, ...offset })} />
      <Row label="Style">
        <Choices label="Style" value={step.style} options={SHADOW_CHOICES} onChange={style => onChange({ ...step, style })} />
      </Row>
      <InkRow color={step.color} fallback="#64748b" onChange={color => onChange({ ...step, color })} />
    </>
    case 'fill': return <>
      <PartRow part={step.part} onChange={part => onChange({ ...step, part })} />
      <Row label="Color">
        <ColorField label="Color" showValue value={step.color.slice(0, 7)} onChange={hex => onChange({ ...step, color: recolor(step.color, hex) })} />
      </Row>
      <OpacityRow color={step.color} onChange={color => onChange({ ...step, color })} />
    </>
    case 'gradient': return <GradientFields step={step} onChange={onChange} />
    case 'highlight':
    case 'shade': return <InnerFields step={step} onChange={onChange} />
    case 'shine': return <ShineFields step={step} onChange={onChange} />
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

function recentItems() {
  return loadUnsavedRecipes().map(preset => {
    const { label, ...rest } = describeRecipe(preset)
    return { preset, label: preset.name || label, ...rest }
  })
}

function exportRecipes(recipes: Recipe[]) {
  const name = recipes.length === 1 ? `${recipes[0].name.replace(/[\\/:*?"<>|]+/g, '-')}-recipe`
    : `ch8ter-recipes-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`
  download(new Blob([recipeFile(recipes)], { type: 'application/json' }), name + '.json')
}

/** Builds a variant of one font, and follows changes to it until it is created. */
export function VariantPane({ font }: { font: FontInstance }) {
  const initial = useRef(font.variant.peek() ?? { ...EMPTY_RECIPE, name: '' }).current
  const nextId = useRef(initial.steps.length)
  const stepsId = useId()
  const [rows, setRows] = useState<StepRow[]>(() => initial.steps.map((step, id) => ({ id, step })))
  const [openId, setOpenId] = useState<number | null>(null)
  const [result, setResult] = useState<Omit<RecipeSettings, 'steps'>>(initial)
  const [recipe, setRecipe] = useState<Recipe | null>(initial.name ? initial : null)
  const [tried, setTried] = useState<Recipe | null>(null)
  const [notice, setNotice] = useState<{ title: string; message: string; isError: boolean } | null>(null)
  const version = useFontVersion(font)
  const { listRef, dragging, handleProps } = useRowOrder(setRows)

  const settings = useMemo(() => recipeSettings({ ...result, steps: rows.map(row => row.step) }), [result, rows])
  const options = useMemo(() => recipeOptions(font, settings), [font, settings, version])
  // The variant is only named after a recipe while it is exactly that recipe
  const name = recipe && JSON.stringify(recipeSettings(recipe)) === JSON.stringify(settings) ? recipe.name : ''
  const from = recipe ? recipe.name : initial.from ?? ''
  // Kept with the font, so that the window is as it was after a reload. Storing it saves every font, so wait for a pause.
  useEffect(() => {
    const timer = setTimeout(() => { if (font.variant.peek()) font.variant.value = { ...settings, name, ...!name && from ? { from } : {} } }, 300)
    return () => clearTimeout(timer)
  }, [font, settings, name, from])
  const changed = !!variantSuffix(font, options)
  // Part of a pixel can only be drawn as a translucent one
  const fraction = result.antialias > 0 && result.color !== false

  const { glyphs, order, all } = useMemo(() => {
    const sample = sampleGlyphs(font)
    const count = glyphCount(font)
    if (count <= DRAW_ALL_UP_TO) return { glyphs: Array.from({ length: count }, (_, g) => g), order: sample, all: true }
    const glyphs = sample.slice(0, DRAW_ALL_UP_TO)
    return { glyphs, order: glyphs.map((_, position) => position), all: false }
  }, [font, version, glyphCount(font)])
  const variant = useMemo(() => renderVariant(font, options, glyphs), [font, options, glyphs, version])
  // A recipe pointed at in the menu only shows in the preview
  const preview = useMemo(() => tried ? renderVariant(font, recipeOptions(font, tried), glyphs) : variant, [font, tried, glyphs, variant])
  const size = all ? `, with ${variant.width}×${variant.height} cells` : ''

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

  async function importRecipes(file: File) {
    const failed = (message: string) => setNotice({ title: 'Failed to import recipes', message, isError: true })
    let found
    try {
      found = parseRecipeFile(await file.text())
    } catch (e) {
      failed((e as Error).message)
      return
    }
    try {
      setNotice({ title: 'Recipes imported', message: describeImport(addRecipes(found.recipes), found.unreadable), isError: false })
    } catch {
      failed('There is no room for them in browser storage.')
    }
  }

  /** Only takes back what was done to the recipes here. Edits to the font are for its own windows to undo. */
  function undoOnRecipes(e: JSX.TargetedKeyboardEvent<HTMLFormElement>) {
    const direction = historyKey(e)
    // Number fields undo their own typing
    if (!direction || (e.target instanceof HTMLInputElement && e.target.type === 'number')) return
    if (!font.undoHistory.next(direction)?.onRecipes) return
    e.preventDefault()
    font.undoHistory[direction]()
  }

  function handleCreate() {
    // The font can have changed since the preview was drawn
    // Every change to a font saves them all, so the copy and the closing of this window count as one
    batch(() => {
      if (!createVariant(font, recipeOptions(font, settings), name)) return
      rememberRecipe(settings, name)
      font.variant.value = null
    })
  }

  return (
    // Can take focus, so that keys pressed after a click in it don't reach the font
    <form noValidate onSubmit={submitFields(handleCreate)} data-surface="variant" tabIndex={-1}
      class="h-full flex flex-col outline-none"
      onKeyDown={e => {
        // Enter finishes a field here, as in the glyph windows, instead of creating the font
        if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault()
        undoOnRecipes(e)
      }}>
      {/* Side by side the steps scroll on their own, so that the preview stays in view */}
      <div class="@container flex-1 min-h-0">
        <div class="h-full flex flex-col overflow-auto @[720px]:flex-row @[720px]:overflow-hidden">
          <div class="flex flex-col gap-3 min-w-0 shrink-0 p-4 @[720px]:flex-1 @[720px]:overflow-auto">
            <div class="flex flex-wrap justify-between gap-2">
              <PresetMenu label="Recipes" noun="Recipe" builtIn={BUILT_IN_RECIPES}
                load={loadRecipes} save={title => saveRecipe(title, settings)} remove={title => execDeleteRecipe(font, title)}
                onApply={applyRecipe} onTry={setTried} onSaved={setRecipe} edited={name ? '' : from}
                recent={recentItems} recentTitle={`Last ${MAX_RECENT} Unsaved`} picture={recipe => <RecipePicture font={font} recipe={recipe} />}
                onNew={() => applyRecipe({ ...EMPTY_RECIPE, name: '' })}
                onImport={() => pickFile('.json,application/json', importRecipes)} onExport={exportRecipes}
                hint="Keeps these steps and settings in this browser, for use with any font." deleteFrom="your saved recipes" />
              {rows.length < MAX_RECIPE_STEPS && (
                <Dropdown label="Add Step" icon={<Plus />} align="right">
                  {close => STEP_GROUPS.map((group, i) => (
                    <Fragment key={i}>
                      {i > 0 && <MenuSeparator />}
                      {group.map(type => (
                        <MenuItem key={type} onSelect={() => { close(); addStep(newStep(type)) }}>{STEP_LABELS[type]}</MenuItem>
                      ))}
                    </Fragment>
                  ))}
                </Dropdown>
              )}
            </div>
            {rows.length === 0 && <p class="text-sm text-gray-500">Pick a recipe, or add steps. They are drawn in order.</p>}
            <div ref={listRef} class={`flex flex-col gap-2 empty:hidden ${dragging === null ? '' : 'select-none'}`}>
              {rows.map(({ id, step }, i) => {
                const label = STEP_LABELS[step.type]
                const isOpen = openId === id
                const missing = missingPart(settings.steps, i)
                const onText = isLight(step) && !missing && !font.color.value && !paintsLetter(settings.steps.slice(0, i))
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
                    {isOpen && <div id={`${stepsId}-${id}`} class="flex flex-col gap-1 px-1 py-2 [--label-width:3.5rem]">
                      <StepFields step={step} fraction={fraction} onChange={next => changeStep(id, next)} />
                    </div>}
                    {missing && !step.hidden && <p class="px-2 pb-1 text-xs text-gray-600">No {missing} is drawn before this step, so it has nothing to fill.</p>}
                    {isOpen && onText && <p class="px-2 pb-1 text-xs text-gray-600">This mixes with black, as text can have any color. Put a Color Fill before it to choose the color of the letter.</p>}
                  </div>
                )
              })}
            </div>
          </div>
          <div class="flex flex-col gap-3 min-w-0 grow p-4 pt-0 @[720px]:flex-1 @[720px]:pt-4 @[720px]:pl-0">
            <div class="flex flex-wrap gap-2">
              <Dropdown label="Spacing">
                {() => <Settings>
                  <Row label="Spacing">
                    <Choices label="Spacing" value={result.spacing} onChange={spacing => change({ spacing })} options={[
                      { value: null, label: 'Keep' }, { value: 'monospace', label: 'Monospace' }, { value: 'proportional', label: 'Proportional' },
                    ]} />
                  </Row>
                  {result.spacing === 'monospace' && <>
                    <NumberField label="Width" unit="px" min={1} max={Math.max(32, font.glyphWidth.value, result.width ?? 0)}
                      value={result.width ?? font.glyphWidth.value} onChange={width => change({ width })} />
                    <Row label="Align">
                      <Choices label="Align" value={result.align} options={ALIGNMENTS} onChange={align => change({ align })} />
                    </Row>
                  </>}
                  <Row label="Cell size">
                    <CheckboxField label="Expand as necessary" checked={result.expand} onChange={expand => change({ expand })} />
                  </Row>
                </Settings>}
              </Dropdown>
              <Dropdown label="Colors">
                {() => <Settings>
                  <Row label="Colors">
                    <Choices label="Colors" value={result.color} onChange={color => change({ color })} options={[
                      { value: null, label: 'Auto' }, { value: false, label: 'Mono' }, { value: true, label: 'Color' },
                    ]} />
                  </Row>
                  <Row label="Anti-alias" disabled={result.color === false}>
                    <RangeField label="Anti-alias" {...LIMITS.antialias} step={10} value={result.antialias}
                      formatted={result.antialias ? `${result.antialias}%` : 'Off'} onChange={antialias => change({ antialias })} />
                  </Row>
                </Settings>}
              </Dropdown>
            </div>
            <VariantPreview variant={preview} order={order} cellWidth={font.glyphWidth.value} />
          </div>
        </div>
      </div>
      <DialogActions>
        <p class="flex-1 min-w-0 break-words text-xs text-gray-600">
          {changed ? `Opens as ${variantFileName(font, options, name)}${size}.` : 'Nothing changes yet.'}
        </p>
        <Button intent="primary" type="submit" disabled={!changed}>Create Copy</Button>
      </DialogActions>
      {notice && createPortal(<ErrorDialog {...notice} onClose={() => setNotice(null)} />, document.body)}
    </form>
  )
}
