import { AlertTitle, DialogActions } from '../components/DialogHeader'
import { Button } from '../components/Controls'
import { DialogOverlay } from '../components/DialogOverlay'

interface Props {
  title: string
  message: string
  confirmLabel: string
  /** A narrower alternative to the main action, shown beside it. */
  alternative?: { label: string; onSelect: () => void }
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmActionDialog({
  title,
  message,
  confirmLabel,
  alternative,
  onConfirm,
  onCancel,
}: Props) {
  return (
    <DialogOverlay onClose={onCancel} label={title}>
      <div class="bg-white rounded-lg shadow-2xl border border-gray-300 p-5 flex flex-col gap-4 min-w-[320px] max-w-[480px]">
        <AlertTitle>{title}</AlertTitle>
        <p class="text-sm text-gray-700 whitespace-pre-line max-h-[50vh] overflow-y-auto break-words">{message}</p>
        <DialogActions plain>
          <Button onClick={onCancel}>Cancel</Button>
          {alternative && (
            <Button onClick={alternative.onSelect}>{alternative.label}</Button>
          )}
          <Button intent="danger" onClick={onConfirm}>{confirmLabel}</Button>
        </DialogActions>
      </div>
    </DialogOverlay>
  )
}
