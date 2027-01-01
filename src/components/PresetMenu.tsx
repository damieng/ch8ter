import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { createPortal } from 'preact/compat'
import { BookmarkIcon } from './icons'
import { Button, ControlGroup, MenuHeading, MenuItem, MenuSeparator, MenuTiles } from './Controls'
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
  /** Presets that come with the app, before the saved ones. */
  builtIn?: T[]
  load: () => T[]
  save: (name: string) => T[]
  remove: (name: string) => void
  onApply: (preset: T) => void
  onSaved?: (preset: T) => void
  /** Told which one to show while it is pointed at in the menu, and null after. */
  onTry?: (preset: T | null) => void
  /** The one that the current settings were before they were changed, which can be saved over. */
  edited?: string
  /** Ones used lately that aren't saved, at the end of the menu under their own heading. */
  recent?: () => { preset: T; label: string; details: string }[]
  recentTitle?: string
  detail?: (preset: T) => string
  /** Shows the presets as tiles, with this above the name, and the commands in a menu of their own. */
  picture?: (preset: T) => ComponentChildren
  /** Adds a command to start again with nothing. */
  onNew?: () => void
  /** Adds commands to share saved ones as files. */
  onImport?: () => void
  onExport?: (presets: T[]) => void
  /** Where saved ones can be used. */
  hint: string
  deleteFrom: string
}

function OnClose({ run }: { run: () => void }) {
  const latest = useRef(run)
  latest.current = run
  useEffect(() => () => latest.current(), [])
  return null
}

/** A menu of named settings, with dialogs to save and delete them. */
export function PresetMenu<T extends { name: string }>({
  label, noun, title: longNoun = noun, align, builtIn = [], load, save, remove, onApply, onSaved, onTry, edited, recent, recentTitle, detail, picture, onNew, onImport, onExport, hint, deleteFrom,
}: Props<T>) {
  const host = useRef<HTMLDivElement>(null)
  const [action, setAction] = useState<'save' | 'delete' | null>(null)
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const find = (list: T[], wanted = name) => list.find(p => p.name.toLowerCase() === wanted.trim().toLowerCase())
  const deleting = action === 'delete'
  const existing = action === 'save' ? find(load()) : undefined
  const title = `${deleting ? 'Delete' : 'Save'} ${longNoun}`
  const nameError = name.trim().length > MAX_NAME ? `Use up to ${MAX_NAME} characters`
    : !name.trim() ? 'Enter a name'
    : find(builtIn) ? 'That name comes with Ch8ter' : undefined

  function closeDialog() {
    setAction(null)
    setError('')
  }

  const failed = () => setError(`Could not update ${label.toLowerCase()}. Check the settings and available browser storage.`)

  function saveAs(target: string) {
    const saved = find(save(target), target)
    if (saved) onSaved?.(saved)
  }

  function commit() {
    try {
      if (deleting) remove(name)
      else saveAs(name)
      closeDialog()
    } catch {
      failed()
    }
  }

  function saveOver(target: string) {
    try {
      saveAs(target)
    } catch {
      // The dialog tells why, and can try again
      setName(target)
      setAction('save')
      failed()
    }
  }

  /** Whether the settings around the menu can be saved. Goes to the first that can't. */
  function checkForm() {
    const form = host.current?.closest('form')
    if (!form || form.checkValidity()) return true
    form.querySelector<HTMLElement>('input:invalid')?.focus()
    return false
  }

  // By place, as the presets are read again each time the menu is drawn
  const tried = useRef('')
  const pointAt = (place: string, preset: T) => onTry && ((on: boolean) => {
    // A press moves the focus here, which must not end what the pointer shows
    if (!on && tried.current !== place) return
    tried.current = on ? place : ''
    onTry(on ? preset : null)
  })

  const items = (list: T[], close: () => void, onSelect: (preset: T) => void) => list.map(p => (
    <MenuItem key={p.name} onSelect={() => { close(); onSelect(p) }}><span class="max-w-60 truncate leading-normal">{p.name}</span></MenuItem>
  ))

  /** Presets to apply, as rows or tiles. Read on opening the menu, as other windows change these too. */
  function choices(close: () => void) {
    const row = (preset: T, place: string, text: string, details?: string) => (
      <MenuItem key={place} tile={!!picture} title={details ?? (picture && text)} shortcut={detail?.(preset)}
        onPoint={pointAt(place, preset)} onSelect={() => { close(); onApply(preset) }}>
        {picture?.(preset)}
        <span class={picture ? 'max-w-full truncate leading-normal' : 'max-w-60 truncate leading-normal'}>{text}</span>
      </MenuItem>
    )
    const show = (rows: ComponentChildren[]) => picture ? <MenuTiles>{rows}</MenuTiles> : rows
    const named = [...builtIn, ...load()].map((preset, i) => row(preset, 'named ' + i, preset.name))
    const lately = (recent?.() ?? []).map(({ preset, label: text, details }, i) => row(preset, 'recent ' + i, text, details))
    return <>
      {onTry && <OnClose run={() => { tried.current = ''; onTry(null) }} />}
      {show(named)}
      {lately.length > 0 && <><MenuHeading>{recentTitle}</MenuHeading>{show(lately)}</>}
      {!picture && named.length + lately.length > 0 && <MenuSeparator />}
    </>
  }

  function commands(close: () => void) {
    const presets = load()
    const original = edited ? find(presets, edited) : undefined
    return <>
      {onNew && <MenuItem title="Clears the current settings" onSelect={() => { close(); onNew() }}>{`New ${noun}`}</MenuItem>}
      {original && <MenuItem title="Replaces it with the current settings" onSelect={() => { close(); if (checkForm()) saveOver(original.name) }}>
        <span class="max-w-60 truncate leading-normal">Save “{original.name}”</span>
      </MenuItem>}
      <MenuItem onSelect={() => {
        close()
        if (!checkForm()) return
        setName('')
        setAction('save')
      }}>{original ? `Save ${noun} As...` : `Save ${noun}...`}</MenuItem>
      {onImport && <MenuItem onSelect={() => { close(); onImport() }}>{`Import ${label}...`}</MenuItem>}
      {presets.length > 0 && <MenuSeparator />}
      {onExport && presets.length > 0 && <SubMenu label={`Export ${label}`}>
        {presets.length > 1 && <>
          <MenuItem onSelect={() => { close(); onExport(presets) }}>All Saved</MenuItem>
          <MenuSeparator />
        </>}
        {items(presets, close, p => onExport([p]))}
      </SubMenu>}
      {presets.length > 0 && <SubMenu label={`Delete ${noun}`}>
        {items(presets, close, p => { setName(p.name); setAction('delete') })}
      </SubMenu>}
    </>
  }

  return (
    <div ref={host}>
      {picture ? (
        <ControlGroup label={label}>
          <Dropdown label={label} align={align}>{choices}</Dropdown>
          <Dropdown label={`Manage ${label}`} icon={<BookmarkIcon />} iconOnly align={align}>{commands}</Dropdown>
        </ControlGroup>
      ) : <Dropdown label={label} align={align}>{close => <>{choices(close)}{commands(close)}</>}</Dropdown>}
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
