import type { ComponentChildren, JSX, Ref } from 'preact'
import { useId, useLayoutEffect, useRef, useState } from 'preact/hooks'

// Use native constraints without the browser's transient validation bubble.
export function submitFields(apply: () => void) {
  return (event: JSX.TargetedEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    if (form.checkValidity()) apply()
    else form.querySelector<HTMLElement>('input:invalid, textarea:invalid, select:invalid')?.focus()
  }
}

interface LabelProps {
  label: string
  hideLabel?: boolean
  unit?: string
  hint?: string
  hintAsTooltip?: boolean
}

export function Field({ label, hideLabel, unit, hint, hintAsTooltip, error, children }: LabelProps & {
  error?: string
  children: (props: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }) => ComponentChildren
}) {
  const id = useId()
  const describedBy = [unit && id + '-unit', hint && id + '-hint', error && id + '-error'].filter(Boolean).join(' ')
  return (
    <div class="field">
      <label class={hideLabel ? 'sr-only' : 'field-label'} for={id}>{label}</label>
      <div class="field-body">
        <div class="field-line">
          {children({ id, 'aria-describedby': describedBy || undefined, 'aria-invalid': error ? true : undefined })}
          {unit && <span class="field-unit" id={id + '-unit'}>{unit}</span>}
        </div>
        {hint && <div class="field-hint" role={hintAsTooltip ? 'tooltip' : undefined} id={id + '-hint'}>{hint}</div>}
        {error && <div class="field-error" role="alert" id={id + '-error'}>{error}</div>}
      </div>
    </div>
  )
}

export function TextField({ value, onChange, error, technical, placeholder, onEnter, ...label }: LabelProps & {
  value: string
  onChange: (value: string) => void
  error?: string
  technical?: boolean
  placeholder?: string
  onEnter?: () => void
}) {
  const [touched, setTouched] = useState(false)
  return (
    <Field {...label} error={touched ? error : undefined}>
      {attrs => <input {...attrs} type="text" class="field-input" data-technical={technical || undefined}
        spellcheck={technical ? false : undefined} placeholder={placeholder} value={value}
        ref={node => node?.setCustomValidity(error ?? '')}
        onBlur={() => setTouched(true)} onInvalid={() => setTouched(true)}
        onInput={e => { setTouched(true); onChange(e.currentTarget.value) }}
        onKeyDown={e => {
          if (onEnter && e.key === 'Enter' && !e.isComposing) {
            e.preventDefault()
            onEnter()
          }
        }} />}
    </Field>
  )
}

// Compact messages keep adjacent controls in place in a settings row.
export function integerError(value: number, min?: number, max?: number) {
  if (Number.isNaN(value)) return 'Required'
  if (!Number.isSafeInteger(value)) return 'Whole numbers only'
  if (min !== undefined && value < min) return `Min ${min}`
  if (max !== undefined && value > max) return `Max ${max}`
  return ''
}

export function NumberField({ value, onChange, min, max, ...label }: LabelProps & {
  value: number
  onChange: (value: number) => void
  min?: number
  max?: number
}) {
  // The native editor owns incomplete drafts (including a lone minus).
  // Only replace a draft when the caller supplies a different value.
  const input = useRef<HTMLInputElement>(null)
  const [touched, setTouched] = useState(false)
  const [message, setMessage] = useState('')

  function validate(node: HTMLInputElement) {
    const error = node.validity.badInput ? 'Incomplete number' : integerError(node.valueAsNumber, min, max)
    node.setCustomValidity(error)
    setMessage(error)
    return !error
  }

  useLayoutEffect(() => {
    const node = input.current!
    if (node.valueAsNumber !== value) node.value = String(value)
  }, [value])
  useLayoutEffect(() => {
    const node = input.current!
    // A change of bounds (e.g. switching Set to Offset) can make a
    // previously invalid draft usable without a new input event.
    if (validate(node) && node.valueAsNumber !== value) onChange(node.valueAsNumber)
  }, [value, min, max])
  const digits = max === undefined ? 7 : Math.max(3, String(min ?? 0).length, String(max).length)
  return (
    <Field {...label} error={touched ? message : undefined}>
      {attrs => <input {...attrs} ref={input} class="field-input" type="number" required
        min={min} max={max} step={1}
        style={{ '--digits': digits }}
        onKeyDown={e => { if (e.key === 'Enter') setTouched(true) }}
        onBlur={() => setTouched(true)} onInvalid={() => setTouched(true)}
        onInput={e => {
          const node = e.currentTarget
          setTouched(true)
          if (validate(node)) onChange(node.valueAsNumber)
        }} />}
    </Field>
  )
}

export function CheckboxField({ label, detail, checked, disabled, onChange }: {
  label: string
  /** Shown at the end of the row, such as a count. */
  detail?: string
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <label class="field-option">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={e => onChange(e.currentTarget.checked)} />
      {label}
      {detail && <span class="field-detail">{detail}</span>}
    </label>
  )
}

export function RadioGroup<T extends string>({ label, options, value, onChange }: {
  label: string
  options: { id: T; label: string; disabled?: boolean }[]
  value: T
  onChange: (value: T) => void
}) {
  const name = useId()
  return (
    <fieldset class="field-options">
      <legend>{label}</legend>
      {options.map(option => (
        <label class="field-option" key={option.id}>
          <input type="radio" name={name} checked={value === option.id} disabled={option.disabled}
            onChange={() => onChange(option.id)} />
          {option.label}
        </label>
      ))}
    </fieldset>
  )
}

export function RangeField({ label, showLabel, value, min, max, step, formatted, track, onChange, onPointerUp }: {
  label: string
  showLabel?: boolean
  value: number
  min: number
  max: number
  step?: number
  formatted: string
  /** CSS image to draw as the slider's track. */
  track?: string
  onChange: (value: number) => void
  onPointerUp?: () => void
}) {
  const id = useId()
  return (
    <div class="field-range">
      {showLabel && <label for={id}>{label}</label>}
      <input id={id} type="range" aria-label={label} aria-valuetext={formatted}
        data-track={track ? '' : undefined} style={track ? { '--track': track } : undefined}
        min={min} max={max} step={step} value={value} onInput={e => onChange(e.currentTarget.valueAsNumber)}
        onPointerUp={onPointerUp} />
      <output for={id}>{formatted}</output>
    </div>
  )
}

/** A dial for a direction, in degrees clockwise from straight up. */
export function AngleField({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  const input = useRef<HTMLInputElement>(null)

  function point(e: JSX.TargetedPointerEvent<HTMLDivElement>) {
    const { left, top, width, height } = e.currentTarget.getBoundingClientRect()
    const x = e.clientX - left - width / 2
    const y = e.clientY - top - height / 2
    if (!x && !y) return
    const angle = Math.round(Math.atan2(x, -y) * 180 / Math.PI)
    // The straight and diagonal directions are easy to hit
    const main = Math.round(angle / 45) * 45
    onChange(((Math.abs(angle - main) <= 5 ? main : angle) + 360) % 360)
  }

  return (
    <div class="field-dial" style={{ '--angle': `${value}deg` }} title="Drag to turn"
      onPointerDown={e => {
        if (e.button !== 0) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        input.current?.focus()
        point(e)
      }}
      onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) point(e) }}>
      <input ref={input} type="range" aria-label={label} aria-valuetext={`${value}°`} min={0} max={359} value={value}
        onInput={e => onChange(e.currentTarget.valueAsNumber)}
        onKeyDown={e => {
          const turn = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 15, PageDown: -15 }[e.key]
          if (!turn) return
          // A slider would stop at the ends rather than go around
          e.preventDefault()
          onChange((value + turn + 360) % 360)
        }} />
    </div>
  )
}

/** A square pad with a handle to drag from the middle, for a direction and a distance in whole steps at once. */
export function OffsetField({ label, x, y, max, formatted, onChange }: {
  label: string
  x: number
  y: number
  /** Farthest step to each side. */
  max: number
  formatted: string
  onChange: (x: number, y: number) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const limit = (n: number) => Math.max(-max, Math.min(max, Math.round(n)))
  function move(nextX: number, nextY: number) {
    const [toX, toY] = [limit(nextX), limit(nextY)]
    if (toX !== x || toY !== y) onChange(toX, toY)
  }

  function point(e: JSX.TargetedPointerEvent<HTMLDivElement>) {
    const { left, top, width, height } = e.currentTarget.getBoundingClientRect()
    const cells = 2 * max + 1
    move((e.clientX - left - width / 2) / width * cells, (e.clientY - top - height / 2) / height * cells)
  }

  return (
    <div class="field-offset" data-dense={max > 4 || undefined} style={{ '--x': x, '--y': y, '--cells': 2 * max + 1 }} title="Drag to a side"
      onPointerDown={e => {
        if (e.button !== 0) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        input.current?.focus()
        point(e)
      }}
      onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) point(e) }}>
      <input ref={input} type="range" aria-label={label} aria-valuetext={formatted} min={-max} max={max} value={x}
        onInput={e => move(e.currentTarget.valueAsNumber, y)}
        onKeyDown={e => {
          const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
          if (!by) return
          // A slider would use all four keys for the one direction
          e.preventDefault()
          move(x + by[0], y + by[1])
        }} />
    </div>
  )
}

/** Width of a handle on the bar of `StopsField`. */
const HANDLE = 24

/** Where the handle for a place on the bar is, in the viewport. */
export function handleRect(bar: HTMLElement, at: number) {
  const { left, top, bottom, width } = bar.getBoundingClientRect()
  const start = left + (width - HANDLE) * at / 100
  return { left: start, right: start + HANDLE, top, bottom }
}

/** CSS image of bands of color, which change where the handles say they do. */
export function bandTrack(colors: string[]) {
  const place = (n: number) => `calc(${HANDLE / 2}px + (100% - ${HANDLE}px) * ${n / colors.length})`
  // The bar runs on under the handles at both ends
  return `linear-gradient(90deg, ${colors.map((c, n) =>
    `${c} ${n ? place(n) : '0%'} ${n < colors.length - 1 ? place(n + 1) : '100%'}`).join(', ')})`
}

/** A bar with a handle to drag for each color. Clicking a handle opens it, and pressing the bar between them adds one. */
export function StopsField({ label, stops, selected, open, track, barRef, onSelect, onOpen, onMove, onAdd }: {
  label: string
  stops: { color: string; at: number }[]
  selected: number
  /** Whether the selected color is open. */
  open: boolean
  /** CSS image to draw as the bar, from `bandTrack`. */
  track: string
  barRef: Ref<HTMLDivElement>
  onSelect: (index: number) => void
  /** `again` when it was the selected one already. */
  onOpen: (index: number, again: boolean) => void
  onMove: (index: number, at: number) => void
  /** Left out when there is no room for more. */
  onAdd?: (at: number) => void
}) {
  // What the last press on a handle did, as a drag ends in a click too
  const press = useRef({ again: false, moved: false })
  return (
    <div ref={barRef} class="field-stops" role="group" aria-label={label} style={{ '--track': track, '--thumb': `${HANDLE}px` }}
      title={onAdd ? 'Click a color to change it, or between them to add one' : 'Click a color to change it'} data-full={onAdd ? undefined : ''}
      // Leaves the focus to whatever adding a color opens
      onMouseDown={e => { if (e.target === e.currentTarget) e.preventDefault() }}
      onPointerDown={e => {
        if (e.button !== 0 || e.target !== e.currentTarget || !onAdd) return
        const { left, width } = e.currentTarget.getBoundingClientRect()
        onAdd(Math.max(0, Math.min(100, Math.round((e.clientX - left - HANDLE / 2) / (width - HANDLE) * 100))))
      }}>
      {stops.map(({ color, at }, i) => (
        <input key={i} type="range" aria-label={`Position of color ${i + 1}`} aria-valuetext={`${at}%, ${color}`} aria-haspopup="true"
          data-selected={i === selected || undefined} data-open={(open && i === selected) || undefined} style={{ '--stop': color }} min={0} max={100} value={at}
          onFocus={() => onSelect(i)}
          onPointerDown={() => {
            press.current = { again: i === selected, moved: false }
            onSelect(i)
          }}
          onClick={() => { if (!press.current.moved) onOpen(i, press.current.again) }}
          onKeyDown={e => {
            if (e.key !== 'Enter' && e.key !== ' ') return
            e.preventDefault()
            onOpen(i, false)
          }}
          onInput={e => {
            press.current.moved = true
            onMove(i, e.currentTarget.valueAsNumber)
          }} />
      ))}
    </div>
  )
}

export function ColorField({ label, value, showValue, disabled, onChange }: {
  label: string
  value: string
  /** Has the color code beside it, for a row that has the label already. */
  showValue?: boolean
  disabled?: boolean
  onChange: (value: string) => void
}) {
  return (
    <label class="field-option">
      <input class="field-input" type="color" title={label} aria-label={showValue ? label : undefined} value={value}
        disabled={disabled} onInput={e => onChange(e.currentTarget.value)} />
      {showValue ? <span data-technical>{value}</span> : label}
    </label>
  )
}

export function CodeArea({ label, value }: { label: string; value: string }) {
  return <textarea aria-label={label} class="field-input" data-technical readOnly spellcheck={false}
    value={value} onClick={e => e.currentTarget.select()} />
}

// The canvas owns the visuals. The textarea provides native selection, paste and IME.
export function CanvasTextInput({ label, inputRef, onInput, onKeyDown, onFocus, onBlur }: {
  label: string
  inputRef: Ref<HTMLTextAreaElement>
  onInput: () => void
  onKeyDown?: (e: KeyboardEvent) => void
  onFocus: () => void
  onBlur: () => void
}) {
  return <textarea ref={inputRef} class="canvas-text-input" aria-label={label}
    onInput={onInput} onKeyDown={onKeyDown} onFocus={onFocus} onBlur={onBlur} />
}

// A fresh file input lets the user pick the same file again after cancelling or editing.
export function pickFile(accept: string, onPick: (file: File) => void) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = accept
  input.onchange = () => {
    const file = input.files?.[0]
    if (file) onPick(file)
  }
  input.click()
}
