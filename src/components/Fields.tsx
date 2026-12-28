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

export function CheckboxField({ label, checked, disabled, onChange }: {
  label: string
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <label class="field-option">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={e => onChange(e.currentTarget.checked)} />
      {label}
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

export function ColorField({ label, value, disabled, onChange }: {
  label: string
  value: string
  disabled?: boolean
  onChange: (value: string) => void
}) {
  return (
    <label class="field-option">
      <input class="field-input" type="color" title={label} value={value}
        disabled={disabled} onInput={e => onChange(e.currentTarget.value)} />
      {label}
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
