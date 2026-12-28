import { AlertTitle, DialogActions } from '../components/DialogHeader'
import { Button } from '../components/Controls'
import { DialogOverlay } from '../components/DialogOverlay'

interface Props {
  title: string
  message: string
  /** False for a plain message. */
  isError?: boolean
  onClose: () => void
}

export function ErrorDialog({ title, message, isError = true, onClose }: Props) {
  return (
    <DialogOverlay onClose={onClose} label={title}>
      <div class="bg-gray-50 rounded-lg shadow-2xl border border-gray-300 flex flex-col min-w-[300px] max-w-[450px]">
        <div class="px-5 pt-4">
          <AlertTitle error={isError || undefined}>{title}</AlertTitle>
        </div>
        <p class="text-sm text-gray-700 whitespace-pre-line break-words px-5 py-4">{message}</p>
        <DialogActions>
          <Button intent="primary" onClick={onClose}>OK</Button>
        </DialogActions>
      </div>
    </DialogOverlay>
  )
}
