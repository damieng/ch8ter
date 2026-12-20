import { Button, Choice } from '../components/Controls'
import { useId, useState } from 'preact/hooks'
import { createPortal } from 'preact/compat'
import { type FontInstance } from '../store'
import { createMonospaceVariant } from '../createVariants'
import { DialogOverlay } from '../components/DialogOverlay'
import { DialogHeader } from '../components/DialogHeader'

interface Props {
  font: FontInstance
  onClose: () => void
}

export function MonospaceDialog({ font, onClose }: Props) {
  const groupId = useId()
  const [width, setWidth] = useState(font.glyphWidth.value)
  const [anchorX, setAnchorX] = useState<'left' | 'center' | 'right'>('center')

  function handleApply() {
    createMonospaceVariant(font, width, anchorX)
    onClose()
  }

  const metricInput = "w-14 px-2 py-1 border border-gray-300 rounded text-center text-sm"

  return createPortal(
    <DialogOverlay onClose={onClose} label="Create Monospace">
      <div class="bg-white rounded-lg shadow-2xl border border-gray-300 flex flex-col min-w-[320px]">
        <DialogHeader title="Create Monospace" />
        <div class="p-5 flex flex-col gap-4">
        <div class="flex flex-col gap-3">
          <div class="flex items-center gap-2">
            <span class="text-sm w-24 shrink-0">Width</span>
            <input
              type="number" min={1} max={32} value={width}
              onInput={(e) => setWidth(Math.max(1, Math.min(32, parseInt((e.target as HTMLInputElement).value) || 1)))}
              class={metricInput}
            />
            <div data-surface="row" class="control-group ml-1">
              {(['left', 'center', 'right'] as const).map(v => (
                <Choice key={v} name={groupId + 'X'} checked={anchorX === v} onChange={() => setAnchorX(v)}>
                  {v === 'left' ? 'Left' : v === 'center' ? 'Both' : 'Right'}
                </Choice>
              ))}
            </div>
          </div>
          <p class="text-xs text-gray-500">
            Glyph pixels will be placed within the new fixed-width cell according to the chosen alignment.
          </p>
        </div>

        <div class="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button intent="primary" onClick={handleApply}>Create</Button>
        </div>
        </div>
      </div>
    </DialogOverlay>,
    document.body,
  )
}
