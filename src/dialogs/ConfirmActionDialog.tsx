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
        <h2 class="font-bold text-lg">{title}</h2>
        <p class="text-sm text-gray-700 whitespace-pre-line">{message}</p>
        <div class="flex flex-wrap justify-end gap-2">
          <Button onClick={onCancel}>Cancel</Button>
          {alternative && (
            <Button onClick={alternative.onSelect}>{alternative.label}</Button>
          )}
          <Button intent="danger" onClick={onConfirm}>{confirmLabel}</Button>
        </div>
      </div>
    </DialogOverlay>
  )
}
