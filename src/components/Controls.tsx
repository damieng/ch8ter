import type { ComponentChildren, JSX, Ref } from 'preact'
import { ChevronDown, ChevronRight, ChevronUp } from 'lucide-preact'

type Surface = 'workspace' | 'font' | 'preview' | 'glyph-tools' | 'glyph-transforms' |
  'status' | 'title' | 'row' | 'popup' | 'dialog' | 'desktop' | 'glyph-grid'

export function ControlGroup({ surface, label, layout, end, children }: {
  surface?: Surface
  label: string
  layout?: 'settings' | 'tools' | 'paint'
  end?: boolean
  children: ComponentChildren
}) {
  return (
    <div role="group" aria-label={label} data-surface={surface} data-layout={layout}
      data-end={end || undefined} class="control-group">
      {children}
    </div>
  )
}

export function ExternalLink({ href }: { href: string }) {
  return <a class="control-link" href={href} target="_blank" rel="noopener noreferrer">{href}</a>
}

export function ControlDivider() {
  return <span aria-hidden="true" class="control-divider" />
}

type NativeButton = JSX.ButtonHTMLAttributes<HTMLButtonElement>
type ButtonProps = Pick<NativeButton, 'id' | 'role' | 'tabIndex' | 'aria-describedby' | 'aria-invalid' |
  'aria-selected' | 'aria-current' | 'aria-haspopup' | 'disabled' | 'onClick' | 'onMouseDown' | 'onPointerDown' |
  'onPointerEnter' | 'onPointerLeave' | 'onFocus' | 'onBlur' | 'onKeyDown' | 'type' | 'title'> & {
  buttonRef?: Ref<HTMLButtonElement>
  grow?: boolean
  intent?: 'neutral' | 'primary' | 'danger' | 'quiet' | 'menu' | 'link' | 'tile' | 'swatch' | 'desktop' | 'handle'
  pressed?: boolean
  applied?: boolean
  expanded?: boolean
  controls?: string
  indicator?: 'down' | 'right' | 'up'
  icon?: ComponentChildren
}

// Icon-only commands must have an accessible name.
type NamedButton = ButtonProps & (
  | { label: string; children?: ComponentChildren }
  | { label?: string; children: ComponentChildren }
)

function Indicator({ direction = 'down' }: { direction?: 'down' | 'right' | 'up' }) {
  const Icon = direction === 'right' ? ChevronRight : direction === 'up' ? ChevronUp : ChevronDown
  return <Icon class="control-indicator" aria-hidden="true" />
}

export function Button({ intent = 'neutral', pressed, applied, expanded, controls, indicator,
  icon, label, buttonRef, grow, children, type = 'button', title, ...props }: NamedButton) {
  return (
    <button {...props} ref={buttonRef} type={type} class="control" data-intent={intent} data-grow={grow || undefined}
      data-square={icon && !children && !indicator ? '' : undefined} data-applied={applied || undefined}
      aria-label={label} title={title ?? label} aria-pressed={pressed} aria-expanded={expanded}
      aria-controls={expanded ? controls : undefined}>
      {icon && <span class="control-icon" aria-hidden="true">{icon}</span>}
      {children}
      {indicator && <Indicator direction={indicator} />}
    </button>
  )
}

export function MenuSeparator() {
  return <div class="control-separator" role="separator" />
}

export function MenuHeading({ children }: { children: ComponentChildren }) {
  return <div class="control-option-group">{children}</div>
}

/** Menu items side by side, each with a picture. */
export function MenuTiles({ children }: { children: ComponentChildren }) {
  return <div class="control-tiles">{children}</div>
}

export function MenuItem({ children, onSelect, onPoint, shortcut, selected, label, pressed, title, icon, tile }: {
  pressed?: boolean
  /** Has a picture above its name, for a place in MenuTiles. */
  tile?: boolean
  title?: string
  icon?: ComponentChildren
  selected?: boolean
  label?: string
  children: ComponentChildren
  onSelect: () => void
  /** Told when the pointer or keyboard focus arrives, and when it leaves. */
  onPoint?: (on: boolean) => void
  shortcut?: string
}) {
  return (
    <Button intent={tile ? 'tile' : 'menu'} {...onPoint && {
      onPointerEnter: () => onPoint(true),
      onPointerLeave: () => onPoint(false),
      // Opening a menu with the pointer also focuses its first item, which nobody pointed at
      onFocus: (e: JSX.TargetedFocusEvent<HTMLButtonElement>) => { if (e.currentTarget.matches(':focus-visible')) onPoint(true) },
      onBlur: () => onPoint(false),
    }} onClick={onSelect} label={label} pressed={pressed} title={title} icon={icon}
      role={selected === undefined ? undefined : 'option'}
      tabIndex={selected === undefined ? undefined : -1} aria-selected={selected}>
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
