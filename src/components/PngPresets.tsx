import { useRef, useState } from 'preact/hooks'
import { createPortal } from 'preact/compat'
import { Button, MenuItem, MenuSeparator } from './Controls'
import { DialogActions, DialogHeader } from './DialogHeader'
import { DialogOverlay } from './DialogOverlay'
import { Dropdown } from './Dropdown'
import { SubMenu } from './SubMenu'
import { TextField, submitFields } from './Fields'
import {
  deletePngPreset, findPreset, loadPngPresets, savePngPreset, type PngSettings,
} from '../pngPresets'

interface Props {
  settings: PngSettings
  onApply: (preset: PngSettings) => void
}

export function PngPresets({ settings, onApply }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const [presets, setPresets] = useState(loadPngPresets)
  const [action, setAction] = useState<'save' | 'delete' | null>(null)
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const existing = findPreset(presets, name)
  const deleting = action === 'delete'
  const title = deleting ? 'Delete PNG Preset' : 'Save PNG Preset'

  function closeDialog() {
    setAction(null)
    setError('')
  }

  function commit() {
    try {
      setPresets(deleting ? deletePngPreset(name) : savePngPreset(name, settings))
      closeDialog()
    } catch {
      setError('Could not update presets. Check the settings and available browser storage.')
    }
  }

  return (
    <div ref={host}>
      <Dropdown label="Presets" align="right">
        {close => <>
          {presets.map(p => (
            <MenuItem key={p.name} shortcut={`${p.layout.glyphWidth}×${p.layout.glyphHeight} · ${p.cols} cols`}
              onSelect={() => { close(); onApply(p) }}>
              <span class="max-w-60 truncate">{p.name}</span>
            </MenuItem>
          ))}
          {presets.length > 0 && <MenuSeparator />}
          <MenuItem onSelect={() => {
            close()
            const form = host.current?.closest('form')
            if (form && !form.checkValidity()) {
              form.querySelector<HTMLElement>('input:invalid')?.focus()
              return
            }
            setName('')
            setAction('save')
          }}>Save Preset...</MenuItem>
          {presets.length > 0 && <SubMenu label="Delete Preset">
            {presets.map(p => (
              <MenuItem key={p.name} onSelect={() => { close(); setName(p.name); setAction('delete') }}>
                <span class="max-w-60 truncate">{p.name}</span>
              </MenuItem>
            ))}
          </SubMenu>}
        </>}
      </Dropdown>
      {/* Keep the preset form outside the surrounding PNG import/download form. */}
      {action && createPortal(
        <DialogOverlay label={title} onClose={closeDialog}>
          <form noValidate onSubmit={submitFields(commit)} class="bg-white rounded-lg shadow-2xl border border-gray-300 flex flex-col gap-3 w-96">
            <DialogHeader title={title} />
            <div class="px-4 text-sm flex flex-col gap-2">
              {deleting ? <p class="break-words">Delete “{name}” from PNG import and export?</p> : <>
                <TextField label="Name" value={name} onChange={setName}
                  error={name.trim().length > 48 ? 'Use up to 48 characters' : !name.trim() ? 'Enter a name' : undefined} />
                {existing
                  ? <p class="break-words">Replace “{existing.name}” with the current settings?</p>
                  : <p class="text-xs text-gray-500">Available for PNG import and export in this browser.</p>}
              </>}
              {error && <p role="alert" class="text-red-600">{error}</p>}
            </div>
            <DialogActions>
              <Button onClick={closeDialog}>Cancel</Button>
              <Button type="submit" intent={deleting ? 'danger' : 'primary'}
                disabled={!name.trim() || name.trim().length > 48}>
                {deleting ? 'Delete' : existing ? 'Replace' : 'Save'}
              </Button>
            </DialogActions>
          </form>
        </DialogOverlay>, document.body,
      )}
    </div>
  )
}
