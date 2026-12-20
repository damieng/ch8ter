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
    <div data-surface="title" class="px-5 py-2 bg-blue-100 border-b border-gray-300 rounded-t-lg flex items-center">
      <h2 class="font-bold text-lg flex-1">{title}</h2>
      {onClose && (
        <Button label="Close" icon={<X />} onClick={onClose} />
      )}
    </div>
  )
}
