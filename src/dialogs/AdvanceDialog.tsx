import { NumberField, RadioGroup, submitFields } from '../components/Fields'
import { Button } from '../components/Controls'
// Set or offset the advance widths of the selected glyphs (or the whole
// font) as a single undoable step.

import { useState } from 'preact/hooks'
import { type FontInstance, glyphCount, glyphAdvance } from '../store'
import { execSetAdvances } from '../undoHistory'
import { DialogOverlay } from '../components/DialogOverlay'
import { DialogHeader, DialogActions } from '../components/DialogHeader'

export function AdvanceDialog({ font, onClose }: { font: FontInstance; onClose: () => void }) {
  const selection = [...font.selectedGlyphs.value].sort((x, y) => x - y)
  const scopeOptions: { id: 'selection' | 'all'; label: string; disabled?: boolean }[] = [
    { id: 'selection', disabled: !selection.length, label: `Selection (${selection.length} glyph${selection.length === 1 ? '' : 's'})` },
    { id: 'all', label: `Entire font (${glyphCount(font)} glyphs)` },
  ]
  const [scope, setScope] = useState<'selection' | 'all'>(selection.length > 0 ? 'selection' : 'all')
  const [mode, setMode] = useState<'set' | 'offset'>('set')
  const [value, setValue] = useState(0)

  function apply() {
    const indices = scope === 'all'
      ? Array.from({ length: glyphCount(font) }, (_, i) => i)
      : selection
    const updates = new Map<number, number>()
    for (const idx of indices) {
      const current = glyphAdvance(font, idx)
      updates.set(idx, mode === 'set' ? value : Math.max(1, current + value))
    }
    execSetAdvances(font, updates, mode === 'set' ? 'Set advances' : 'Offset advances')
    onClose()
  }

  return (
    <DialogOverlay onClose={onClose} label="Set advances">
      <form noValidate onSubmit={submitFields(apply)} class="bg-gray-50 rounded-lg shadow-2xl border border-gray-300 flex flex-col min-w-[360px]">
        <DialogHeader title="Set Advances" />
        <div class="flex flex-col gap-3 px-5 py-4 text-sm">
          <RadioGroup label="Scope" options={scopeOptions} value={scope} onChange={setScope} />
          <RadioGroup label="Mode" value={mode} onChange={setMode} options={[
            { id: 'set', label: 'Set every advance to' },
            { id: 'offset', label: 'Offset every advance by (± pixels)' },
          ]} />
          <NumberField label="Pixels" value={value} min={mode === 'set' ? 1 : undefined} onChange={setValue} />
          <p class="text-xs text-gray-500">
            Advances apply when the font is in proportional spacing mode. This action is undoable.
          </p>
        </div>
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button intent="primary" type="submit">Apply</Button>
        </DialogActions>
      </form>
    </DialogOverlay>
  )
}
