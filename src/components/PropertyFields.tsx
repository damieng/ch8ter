import { useState } from 'preact/hooks'
import { Plus, X } from 'lucide-preact'
import { Button } from './Controls'
import { TextField } from './Fields'

export function PropertyFields({ properties, onChange }: {
  properties: Record<string, string>
  onChange: (next: Record<string, string>) => void
}) {
  const [newKey, setNewKey] = useState('')
  const [newValue, setNewValue] = useState('')
  const keys = Object.keys(properties).sort()

  function remove(key: string) {
    const next = { ...properties }
    delete next[key]
    onChange(next)
  }

  function add() {
    const key = newKey.trim().toUpperCase()
    if (!key) return
    onChange({ ...properties, [key]: newValue })
    setNewKey('')
    setNewValue('')
  }

  return (
    <>
      <div data-surface="row" class="overflow-y-auto flex flex-col gap-1 min-h-0 px-5 py-2">
        {!keys.length && <p class="text-sm text-gray-400 italic">No properties. Add one below.</p>}
        {keys.map(key => (
          <div key={key} class="property-row">
            <TextField label={key} technical value={properties[key]}
              onChange={value => onChange({ ...properties, [key]: value })} />
            <Button intent="quiet" icon={<X />} label={`Remove ${key}`} onClick={() => remove(key)} />
          </div>
        ))}
      </div>
      <div data-surface="row" class="property-row px-5 py-2 border-t border-gray-200 bg-white">
        <TextField label="New property key" hideLabel technical placeholder="KEY"
          value={newKey} onChange={setNewKey} onEnter={add} />
        <TextField label="New property value" hideLabel technical placeholder="Value"
          value={newValue} onChange={setNewValue} onEnter={add} />
        <Button icon={<Plus />} label="Add property" onClick={add} disabled={!newKey.trim()} />
      </div>
    </>
  )
}
