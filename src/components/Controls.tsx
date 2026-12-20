import type { ComponentChildren, JSX, Ref } from 'preact'
import { ChevronDown, ChevronRight } from 'lucide-preact'

type Surface = 'workspace' | 'font' | 'preview' | 'glyph-tools' | 'glyph-transforms' |
  'status' | 'title' | 'row' | 'popup' | 'dialog'

export function ControlGroup({ surface, label, children }: {
  surface: Surface
  label: string
  children: ComponentChildren
}) {
  return <div role="group" aria-label={label} data-surface={surface} class="control-group">{children}</div>
}

type NativeButton = JSX.ButtonHTMLAttributes<HTMLButtonElement>
type ButtonProps = Pick<NativeButton, 'disabled' | 'onClick' | 'onMouseDown' | 'onKeyDown' | 'type' | 'title'> & {
  buttonRef?: Ref<HTMLButtonElement>
  intent?: 'neutral' | 'primary' | 'danger' | 'quiet' | 'menu' | 'link'
  pressed?: boolean
  applied?: boolean
  expanded?: boolean
  controls?: string
  indicator?: 'down' | 'right'
  icon?: ComponentChildren
}

// Icon-only commands must have an accessible name.
type NamedButton = ButtonProps & (
  | { label: string; children?: ComponentChildren }
  | { label?: string; children: ComponentChildren }
)

function Indicator({ direction = 'down' }: { direction?: 'down' | 'right' }) {
  const Icon = direction === 'down' ? ChevronDown : ChevronRight
  return <Icon class="control-indicator" aria-hidden="true" />
}

export function Button({ intent = 'neutral', pressed, applied, expanded, controls, indicator,
  icon, label, buttonRef, children, type = 'button', title, ...props }: NamedButton) {
  return (
    <button {...props} ref={buttonRef} type={type} class="control" data-intent={intent}
      data-square={icon && !children && !indicator ? '' : undefined} data-applied={applied || undefined}
      aria-label={label} title={title ?? label} aria-pressed={pressed} aria-expanded={expanded}
      aria-controls={expanded ? controls : undefined}>
      {icon && <span class="control-icon" aria-hidden="true">{icon}</span>}
      {children}
      {indicator && <Indicator direction={indicator} />}
    </button>
  )
}

export function MenuItem({ children, onSelect, shortcut }: {
  children: ComponentChildren
  onSelect: () => void
  shortcut?: string
}) {
  return (
    <Button intent="menu" onClick={onSelect}>
      {children}
      {shortcut && <span class="control-shortcut">{shortcut}</span>}
    </Button>
  )
}

export function Choice({ name, checked, onChange, children, label }: {
  name: string
  checked: boolean
  onChange: () => void
  children: ComponentChildren
  label?: string
}) {
  return (
    <label class="control choice" title={label} data-square={label ? '' : undefined}>
      <input type="radio" name={name} checked={checked} onChange={onChange} aria-label={label} />
      {children}
    </label>
  )
}

type SelectProps = Pick<JSX.SelectHTMLAttributes<HTMLSelectElement>, 'value' | 'onChange' | 'children' | 'disabled'>
export function Select({ label, grow, ...props }: SelectProps & { label: string; grow?: boolean }) {
  return (
    <span class="control-field" data-grow={grow || undefined}>
      <select {...props} class="control" aria-label={label} title={label} />
      <Indicator />
    </span>
  )
}
