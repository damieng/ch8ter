import type { ComponentChildren } from 'preact'
import { useContext } from 'preact/hooks'
import { DialogTitleId } from './DialogOverlay'
import { TitleBar } from './TitleBar'
import { Button } from './Controls'
import { X } from 'lucide-preact'

interface Props {
  title: string
  /** When set, shows the ✕ close button in the title bar (viewer/action
   *  dialogs only — form dialogs close via their footer buttons). */
  onClose?: () => void
}

/**
 * Shared dialog title bar: blue bar with a Title Case title and an
 * optional ✕ close button.
 */
export function DialogHeader({ title, onClose }: Props) {
  return (
    <TitleBar kind="dialog" title={{ text: title }} headingId={useContext(DialogTitleId)}>
      {onClose && <Button label="Close" icon={<X />} onClick={onClose} />}
    </TitleBar>
  )
}

export function AlertTitle({ children, error, page }: { children: ComponentChildren; error?: boolean; page?: boolean }) {
  const Heading = page ? 'h1' : 'h2'
  return <Heading class="alert-title" id={useContext(DialogTitleId) || undefined} data-error={error}>{children}</Heading>
}

export function DialogActions({ children, plain }: { children: ComponentChildren; plain?: boolean }) {
  return <footer class="dialog-actions" data-plain={plain || undefined}>{children}</footer>
}
