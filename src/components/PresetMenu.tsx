import { useRef, useState } from 'preact/hooks'
import { createPortal } from 'preact/compat'
import { Button, MenuHeading, MenuItem, MenuSeparator } from './Controls'
import { DialogActions, DialogHeader } from './DialogHeader'
import { DialogOverlay } from './DialogOverlay'
import { Dropdown } from './Dropdown'
import { SubMenu } from './SubMenu'
import { TextField, submitFields } from './Fields'

const MAX_NAME = 48

interface Props<T extends { name: string }> {
  /** Menu button. */
  label: string
  /** What one is called in the menu, such as Preset. */
  noun: string
  /** What one is called in dialog titles, when that says more. */
  title?: string
  align?: 'left' | 'right'
  /** Presets that come with the app, under their own heading. */
  builtIn?: T[]
  load: () => T[]
  save: (name: string) => T[]
  remove: (name: string) => T[]
  onApply: (preset: T) => void
  onSaved?: (preset: T) => void
  detail?: (preset: T) => string
  /** Where saved ones can be used. */
  hint: string
  deleteFrom: string
}

/** A menu of named settings, with dialogs to save and delete them. */
export function PresetMenu<T extends { name: string }>({
  label, noun, title: longNoun = noun, align, builtIn = [], load, save, remove, onApply, onSaved, detail, hint, deleteFrom,
}: Props<T>) {
  const host = useRef<HTMLDivElement>(null)
  const [presets, setPresets] = useState(load)
  const [action, setAction] = useState<'save' | 'delete' | null>(null)
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const find = (list: T[]) => list.find(p => p.name.toLowerCase() === name.trim().toLowerCase())
  const existing = find(presets)
  const deleting = action === 'delete'
  const title = `${deleting ? 'Delete' : 'Save'} ${longNoun}`
  const nameError = name.trim().length > MAX_NAME ? `Use up to ${MAX_NAME} characters`
    : !name.trim() ? 'Enter a name'
    : find(builtIn) ? 'That name comes with Ch8ter' : undefined

  function closeDialog() {
    setAction(null)
    setError('')
  }

  function commit() {
    try {
      const next = deleting ? remove(name) : save(name)
      setPresets(next)
      const saved = find(next)
      if (!deleting && saved) onSaved?.(saved)
      closeDialog()
    } catch {
      setError(`Could not update ${label.toLowerCase()}. Check the settings and available browser storage.`)
    }
  }

  const items = (list: T[], close: () => void) => list.map(p => (
    <MenuItem key={p.name} shortcut={detail?.(p)} onSelect={() => { close(); onApply(p) }}>
      <span class="max-w-60 truncate">{p.name}</span>
    </MenuItem>
  ))

  return (
    <div ref={host}>
      <Dropdown label={label} align={align}>
        {close => <>
          {builtIn.length > 0 && <MenuHeading>Built In</MenuHeading>}
          {items(builtIn, close)}
          {builtIn.length > 0 && presets.length > 0 && <MenuHeading>Saved</MenuHeading>}
          {items(presets, close)}
          {builtIn.length + presets.length > 0 && <MenuSeparator />}
          <MenuItem onSelect={() => {
            close()
            const form = host.current?.closest('form')
            if (form && !form.checkValidity()) {
              form.querySelector<HTMLElement>('input:invalid')?.focus()
              return
            }
            setName('')
            setAction('save')
          }}>{`Save ${noun}...`}</MenuItem>
          {presets.length > 0 && <SubMenu label={`Delete ${noun}`}>
            {presets.map(p => (
              <MenuItem key={p.name} onSelect={() => { close(); setName(p.name); setAction('delete') }}>
                <span class="max-w-60 truncate">{p.name}</span>
              </MenuItem>
            ))}
          </SubMenu>}
        </>}
      </Dropdown>
      {/* Keep the form outside the one of the surrounding dialog. */}
      {action && createPortal(
        <DialogOverlay label={title} onClose={closeDialog}>
          <form noValidate onSubmit={submitFields(commit)} class="bg-white rounded-lg shadow-2xl border border-gray-300 flex flex-col gap-3 w-96">
            <DialogHeader title={title} />
            <div class="px-4 text-sm flex flex-col gap-2">
              {deleting ? <p class="break-words">Delete “{name}” from {deleteFrom}?</p> : <>
                <TextField label="Name" value={name} onChange={setName} error={nameError} />
                {existing
                  ? <p class="break-words">Replace “{existing.name}” with the current settings?</p>
                  : <p class="text-xs text-gray-500">{hint}</p>}
              </>}
              {error && <p role="alert" class="text-red-600">{error}</p>}
            </div>
            <DialogActions>
              <Button onClick={closeDialog}>Cancel</Button>
              <Button type="submit" intent={deleting ? 'danger' : 'primary'} disabled={!deleting && !!nameError}>
                {deleting ? 'Delete' : existing ? 'Replace' : 'Save'}
              </Button>
            </DialogActions>
          </form>
        </DialogOverlay>, document.body,
      )}
    </div>
  )
}
