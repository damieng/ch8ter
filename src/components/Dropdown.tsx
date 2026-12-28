import { useId, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { Fragment, type ComponentChildren, type JSX } from 'preact'
import { createPortal } from 'preact/compat'
import { useClickOutside } from '../hooks/useClickOutside'
import { POPUP_Z } from '../windowStack'
import { Button, MenuHeading, MenuItem } from './Controls'
import { trackOpenMenu } from './openMenus'
import { popupPosition } from './popupPosition'

interface Selection {
  name: string
  grow?: boolean
  trigger: Pick<JSX.ButtonHTMLAttributes<HTMLButtonElement>, 'id' | 'disabled' | 'aria-describedby' | 'aria-invalid'>
}

interface Props {
  label: string
  icon?: ComponentChildren
  selection?: Selection
  iconOnly?: boolean
  applied?: boolean
  title?: string
  align?: 'left' | 'right'
  children: (close: () => void) => ComponentChildren
  /** Dialogs outlive the popup that opened them. */
  extra?: ComponentChildren
}

const focusable = 'button:enabled, input:enabled, textarea:enabled, a[href]'

export function Dropdown({ label, icon, iconOnly, applied, title, align, children, extra, selection }: Props) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const button = useRef<HTMLButtonElement>(null)
  const popup = useRef<HTMLDivElement>(null)
  const search = useRef({ prefix: '', time: 0 })
  useClickOutside([button, popup], () => setOpen(false))

  function close() {
    setOpen(false)
    button.current?.focus({ preventScroll: true })
  }

  useLayoutEffect(() => {
    const panel = popup.current
    if (!open || !panel || !button.current) return
    search.current = { prefix: '', time: 0 }
    const anchor = button.current
    if (selection) panel.style.minWidth = anchor.offsetWidth + 'px'
    function position() {
      if (!panel) return
      const { top, left, maxHeight } = popupPosition(anchor.getBoundingClientRect(),
        panel.offsetWidth, panel.scrollHeight + 2, window.innerWidth, window.innerHeight, align)
      panel.style.left = left + 'px'
      panel.style.top = top + 'px'
      panel.style.maxHeight = maxHeight + 'px'
      // Unclipped popups allow a nested flyout to extend past the panel.
      panel.style.overflowY = panel.scrollHeight > panel.clientHeight ? 'auto' : 'visible'
    }
    position()
    const observer = new ResizeObserver(position)
    observer.observe(anchor)
    observer.observe(panel)
    const initial = panel.querySelector<HTMLElement>('[aria-selected="true"]') ?? panel.querySelector<HTMLElement>(focusable)
    initial?.focus({ preventScroll: true })
    if (selection) initial?.scrollIntoView({ block: 'nearest' })
    window.addEventListener('resize', close)
    const untrack = trackOpenMenu(() => {
      // The dialog returns focus on closing, so move it off the menu that is about to go.
      if (panel.contains(document.activeElement)) anchor.focus({ preventScroll: true })
      setOpen(false)
    })
    return () => {
      untrack()
      observer.disconnect()
      window.removeEventListener('resize', close)
    }
  }, [open, align])

  function navigate(e: JSX.TargetedKeyboardEvent<HTMLDivElement>) {
    const options = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="option"]'))
    const current = options.indexOf(document.activeElement as HTMLElement)
    let next = current
    if (e.key === 'ArrowDown') next = Math.min(current + 1, options.length - 1)
    else if (e.key === 'ArrowUp') next = Math.max(current - 1, 0)
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = options.length - 1
    else if (e.key.length === 1 && e.key !== ' ' && !e.altKey && !e.ctrlKey && !e.metaKey) {
      const last = search.current
      const prefix = (e.timeStamp - last.time < 600 ? last.prefix : '') + e.key.toLowerCase()
      search.current = { prefix, time: e.timeStamp }
      next = options.findIndex(option => option.textContent?.toLowerCase().startsWith(prefix))
    } else return
    e.preventDefault()
    e.stopPropagation()
    options[next]?.focus()
  }

  return (
    <>
      <Button {...selection?.trigger} buttonRef={button} expanded={open} controls={id} applied={applied}
        icon={icon} label={selection?.name ?? (iconOnly ? label : undefined)} title={title}
        role={selection ? 'combobox' : undefined} aria-haspopup={selection ? 'listbox' : undefined}
        grow={selection?.grow}
        onKeyDown={e => {
          if (selection && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
            e.preventDefault()
            e.stopPropagation()
            setOpen(true)
          }
        }}
        indicator="down" onClick={() => setOpen(!open)}>
        {!iconOnly && <span class="control-value">{label}</span>}
      </Button>
      {open && createPortal(
        <div ref={popup} id={id} role={selection ? 'listbox' : 'group'} aria-label={selection?.name ?? label} data-surface="popup"
          class="control-popup fixed w-max" style={{ zIndex: POPUP_Z }}
          onKeyDown={e => {
            if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              close()
            } else if (e.key === 'Tab') {
              // Let Tab continue from the trigger at the edge of the body portal.
              const items = e.currentTarget.querySelectorAll(focusable)
              if (selection || e.target === items[e.shiftKey ? 0 : items.length - 1]) close()
            } else if (selection) navigate(e)
          }}>
          {children(close)}
        </div>,
        // A picker inside a panel (e.g. Color system) belongs to that
        // panel for outside clicks, focus return and Escape handling.
        button.current?.closest('.control-popup') ?? document.body,
      )}
      {extra}
    </>
  )
}

type SelectProps<T> = Selection['trigger'] & {
  label: string
  icon?: ComponentChildren
  grow?: boolean
  value: T
  options: readonly { value: T; label: string; group?: string }[]
  onChange: (value: T) => void
}

/** A value picker uses the same Button, indicator, popup and menu rows as commands. */
export function Select<T extends string | number>({ label, value, options, onChange, icon, grow, ...trigger }: SelectProps<T>) {
  const current = options.find(option => option.value === value)
  return (
    <Dropdown label={current?.label ?? label} title={label} icon={icon}
      selection={{ name: label, grow, trigger: { ...trigger, disabled: trigger.disabled || !options.length } }}>
      {close => options.map((option, index) => (
        <Fragment key={option.value}>
          {option.group && option.group !== options[index - 1]?.group &&
            <MenuHeading>{option.group}</MenuHeading>}
          <MenuItem selected={option.value === value}
            label={option.group && option.group !== option.label ? `${option.group}, ${option.label}` : undefined}
            onSelect={() => {
              if (value !== option.value) onChange(option.value)
              close()
            }}>
            {option.label}
          </MenuItem>
        </Fragment>
      ))}
    </Dropdown>
  )
}
