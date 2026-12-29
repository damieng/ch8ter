import { useRef, useEffect, useId, useLayoutEffect } from 'preact/hooks'
import { createContext, type ComponentChildren } from 'preact'
import { closeOpenMenus } from './openMenus'

/** Links the shared title to its dialog and gives its ✕ the same close action as Escape. */
export const DialogContext = createContext({ titleId: '', onClose: () => {} })

interface Props {
  children: ComponentChildren
  onClose: () => void
  label?: string
}

/** Registration order of open dialogs; only the last (topmost) one may
 *  react to Escape. Multiple overlays can stack (e.g. drag-drop while a
 *  dialog is open), and document listeners all receive the event. */
const dialogStack: object[] = []

/** Whether any dialog is open. Its plain text can't take focus, so a key pressed there comes from the page. */
export const isDialogOpen = () => dialogStack.length > 0

const focusableSelector = 'button:enabled, [href], input:enabled:not([type="radio"]:not(:checked)), select:enabled, textarea:enabled, [tabindex]:not([tabindex="-1"])'

export function DialogOverlay({ children, onClose, label }: Props) {
  const titleId = useId()
  const overlayRef = useRef<HTMLDivElement>(null)
  const previousFocus = useRef<Element | null>(null)
  // Keep the callback in a ref so the mount effect runs exactly once —
  // call sites pass inline arrows, which would otherwise tear down and
  // re-run this effect (re-focusing, re-registering) on every parent render.
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  // Before paint, and before the effect below records which element had focus.
  useLayoutEffect(closeOpenMenus, [])

  useEffect(() => {
    previousFocus.current = document.activeElement

    const token = {}
    dialogStack.push(token)

    // Focus the first focusable element inside the dialog
    const overlay = overlayRef.current
    if (overlay) {
      // The ✕ should not take initial focus away from the dialog's own controls.
      const focusables = [...overlay.querySelectorAll<HTMLElement>(focusableSelector)]
      const focusable = overlay.querySelector<HTMLElement>('input.field-input:enabled, textarea:not([readonly])') ??
        focusables.find(el => !el.closest('[data-surface="title"]')) ?? focusables[0]
      focusable?.focus()
    }

    function onKeyDown(e: KeyboardEvent) {
      if (dialogStack[dialogStack.length - 1] !== token || e.defaultPrevented) return
      if (e.key === 'Escape') {
        e.stopPropagation()
        onCloseRef.current()
        return
      }

      // Trap focus within the dialog
      if (e.key === 'Tab' && overlay) {
        const focusables = overlay.querySelectorAll<HTMLElement>(focusableSelector)
        if (focusables.length === 0) return
        const first = focusables[0]
        const last = focusables[focusables.length - 1]
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }

    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      const idx = dialogStack.indexOf(token)
      if (idx >= 0) dialogStack.splice(idx, 1)
      // Restore focus to the element that was focused before the dialog opened
      if (previousFocus.current instanceof HTMLElement) {
        previousFocus.current.focus()
      }
    }
  }, [])

  return (
    <div
      ref={overlayRef}
      class="fixed inset-0 bg-black/40 flex items-center justify-center z-[100000]"
      data-surface="dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-label={label}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <DialogContext.Provider value={{ titleId, onClose }}>{children}</DialogContext.Provider>
    </div>
  )
}
