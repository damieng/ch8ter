import { Button } from '../components/Controls'
import { Plus, X } from 'lucide-preact'
import { useState } from 'preact/hooks'
import type { FontContainer, ContainerMeta } from '../store'
import { DialogOverlay } from '../components/DialogOverlay'
import { DialogHeader } from '../components/DialogHeader'

interface Props {
  container: FontContainer
  onClose: () => void
  onSave: (meta: ContainerMeta) => void
}

export function ContainerPropertiesDialog({ container, onClose, onSave }: Props) {
  const meta = container.meta
  const [properties, setProperties] = useState<Record<string, string>>(() =>
    meta ? { ...meta.properties } : {},
  )
  const [newKey, setNewKey] = useState('')
  const [newVal, setNewVal] = useState('')

  function updateProp(key: string, value: string) {
    setProperties(prev => ({ ...prev, [key]: value }))
  }

  function removeProp(key: string) {
    setProperties(prev => {
      const next = { ...prev }
      delete next[key]
      return next
    })
  }

  function addProp() {
    const key = newKey.trim().toUpperCase()
    if (!key) return
    setProperties(prev => ({ ...prev, [key]: newVal }))
    setNewKey('')
    setNewVal('')
  }

  function handleSave() {
    onSave({ properties: { ...properties } })
    onClose()
  }

  const keys = Object.keys(properties).sort()

  return (
    <DialogOverlay onClose={onClose} label="Container Properties">
      <div class="bg-gray-50 rounded-lg shadow-2xl border border-gray-300 flex flex-col min-w-[400px] max-w-[500px] max-h-[80vh]">
        <DialogHeader title="Container Properties" />
        <div class="overflow-y-auto flex flex-col gap-1 min-h-0 px-5 pt-4 pb-2">
          {keys.length === 0 && (
            <p class="text-sm text-gray-400 italic">No properties. Add one below.</p>
          )}
          {keys.map(key => (
            <div key={key} data-surface="row" class="flex items-center gap-1">
              <span class="text-xs font-mono text-gray-600 w-28 shrink-0 truncate" title={key}>{key}</span>
              <input
                class="flex-1 px-2 py-0.5 border border-gray-300 rounded text-sm font-mono min-w-0"
                value={properties[key]}
                onInput={(e) => updateProp(key, (e.target as HTMLInputElement).value)}
              />
              <Button intent="quiet" icon={<X />} label={`Remove ${key}`} onClick={() => removeProp(key)} />
            </div>
          ))}
        </div>
        <div data-surface="row" class="flex items-center gap-1 px-5 py-2 border-t border-gray-200 bg-white">
          <input
            class="w-28 shrink-0 px-2 py-0.5 border border-gray-300 rounded text-sm font-mono"
            placeholder="KEY"
            value={newKey}
            onInput={(e) => setNewKey((e.target as HTMLInputElement).value)}
            onKeyDown={(e) => { if (e.key === 'Enter') addProp() }}
          />
          <input
            class="flex-1 px-2 py-0.5 border border-gray-300 rounded text-sm font-mono min-w-0"
            placeholder="Value"
            value={newVal}
            onInput={(e) => setNewVal((e.target as HTMLInputElement).value)}
            onKeyDown={(e) => { if (e.key === 'Enter') addProp() }}
          />
          <Button icon={<Plus />} label="Add property" onClick={addProp} />
        </div>
        <div class="flex justify-end gap-2 px-5 py-2 bg-gray-100 border-t border-gray-300 rounded-b-lg">
          <Button onClick={onClose}>Cancel</Button>
          <Button intent="primary" onClick={handleSave}>Save</Button>
        </div>
      </div>
    </DialogOverlay>
  )
}
