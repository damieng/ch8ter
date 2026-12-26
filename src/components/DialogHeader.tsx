import type { ComponentChildren } from 'preact'
import { useContext } from 'preact/hooks'
import { DialogContext } from './DialogOverlay'
import { TitleBar } from './TitleBar'
import { Button } from './Controls'
import { X } from 'lucide-preact'

/**
 * Shared dialog title bar: blue bar with a Title Case title and a ✕ close
 * button that runs the onClose of the surrounding DialogOverlay.
 */
export function DialogHeader({ title }: { title: string }) {
  const { titleId, onClose } = useContext(DialogContext)
  return (
    <TitleBar kind="dialog" title={{ text: title }} headingId={titleId}>
      <Button label="Close" icon={<X />} onClick={onClose} />
    </TitleBar>
  )
}

export function AlertTitle({ children, error, page }: { children: ComponentChildren; error?: boolean; page?: boolean }) {
  const Heading = page ? 'h1' : 'h2'
  return <Heading class="alert-title" id={useContext(DialogContext).titleId || undefined} data-error={error}>{children}</Heading>
}

export function DialogActions({ children, plain }: { children: ComponentChildren; plain?: boolean }) {
  return <footer class="dialog-actions" data-plain={plain || undefined}>{children}</footer>
}
