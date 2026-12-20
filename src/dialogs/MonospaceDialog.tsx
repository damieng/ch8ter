import { NumberField, submitFields } from '../components/Fields'
import { Button, Choice, ControlGroup } from '../components/Controls'
import { useId, useState } from 'preact/hooks'
import { createPortal } from 'preact/compat'
import { type FontInstance } from '../store'
import { createMonospaceVariant } from '../createVariants'
import { DialogOverlay } from '../components/DialogOverlay'
import { DialogHeader, DialogActions } from '../components/DialogHeader'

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

  return createPortal(
    <DialogOverlay onClose={onClose} label="Create Monospace">
      <form noValidate onSubmit={submitFields(handleApply)} class="bg-white rounded-lg shadow-2xl border border-gray-300 flex flex-col min-w-[320px]">
        <DialogHeader title="Create Monospace" />
        <div class="p-5 flex flex-col gap-4">
        <div class="flex flex-col gap-3">
          <div class="flex flex-wrap items-start gap-2 [--label-width:6rem]">
            <NumberField label="Width" min={1} max={Math.max(32, font.glyphWidth.value)}
              value={width} onChange={setWidth} />
            <ControlGroup label="Width alignment">
              {(['left', 'center', 'right'] as const).map(v => (
                <Choice key={v} name={groupId + 'X'} checked={anchorX === v} onChange={() => setAnchorX(v)}>
                  {v === 'left' ? 'Left' : v === 'center' ? 'Both' : 'Right'}
                </Choice>
              ))}
            </ControlGroup>
          </div>
          <p class="text-xs text-gray-500">
            Glyph pixels will be placed within the new fixed-width cell according to the chosen alignment.
          </p>
        </div>
        </div>
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button intent="primary" type="submit">Create</Button>
        </DialogActions>
      </form>
    </DialogOverlay>,
    document.body,
  )
}
