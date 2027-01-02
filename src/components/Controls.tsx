import type { ComponentChildren, JSX, Ref } from 'preact'
import { ChevronDown, ChevronRight, ChevronUp } from 'lucide-preact'

type Surface = 'workspace' | 'font' | 'preview' | 'glyph-tools' | 'glyph-transforms' |
  'status' | 'title' | 'row' | 'popup' | 'dialog' | 'desktop' | 'glyph-grid'

export function ControlGroup({ surface, label, layout, end, children }: {
  surface?: Surface
  label: string
  layout?: 'settings' | 'tools' | 'paint' | 'filters'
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

export function ExternalLink({ href, children }: { href: string; children?: ComponentChildren }) {
  return <a class="control-link" href={href} target="_blank" rel="noopener noreferrer">{children ?? href}</a>
}

/** A page on another site, as a button. */
export function LinkButton({ href, title, children }: { href: string; title?: string; children: ComponentChildren }) {
  return <a class="control" href={href} title={title} target="_blank" rel="noopener noreferrer">{children}</a>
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

/** The arrow of a menu, flyout or expandable row. */
export function Indicator({ direction = 'down' }: { direction?: 'down' | 'right' | 'up' }) {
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

/** Sections of a panel, of which one shows at a time. The children are the section that is picked. */
export function Tabs<T extends string>({ id, label, value, tabs, height, onChange, children }: {
  id: string
  label: string
  value: T
  tabs: readonly { value: T; label: string }[]
  /** The same for every section, in pixels. Longer ones scroll. */
  height: number
  onChange: (value: T) => void
  children: ComponentChildren
}) {
  function handlePanelKeyDown(e: KeyboardEvent) {
    // Keys that scroll do not reach the glyph shortcuts
    if (/^(Arrow|Page|Home$|End$)/.test(e.key)) e.stopPropagation()
  }

  function handleKeyDown(e: JSX.TargetedKeyboardEvent<HTMLElement>) {
    const index = tabs.findIndex(tab => tab.value === value)
    const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: tabs.length - 1 }[e.key]
    if (next === undefined) return
    e.preventDefault()
    // The arrow keys also shift the pixels of a glyph
    e.stopPropagation()
    const to = (next + tabs.length) % tabs.length
    onChange(tabs[to].value);
    (e.currentTarget.children[to] as HTMLElement).focus()
  }

  return (
    <>
      <div role="tablist" aria-label={label} class="control-tabs" onKeyDown={handleKeyDown}>
        {tabs.map(tab => (
          <button key={tab.value} type="button" role="tab" id={`${id}-${tab.value}`} class="control-tab"
            aria-selected={tab.value === value} aria-controls={`${id}-panel`} tabIndex={tab.value === value ? 0 : -1}
            onClick={() => onChange(tab.value)}>
            {tab.label}
          </button>
        ))}
      </div>
      {/* A new element for each section, so that it starts at the top */}
      <div key={value} role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${value}`} tabIndex={0}
        class="control-tab-panel" style={{ height }} onKeyDown={handlePanelKeyDown}>
        {children}
      </div>
    </>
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
