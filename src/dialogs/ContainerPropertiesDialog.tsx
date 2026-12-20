import { Button } from '../components/Controls'
import { PropertyFields } from '../components/PropertyFields'
import { useState } from 'preact/hooks'
import type { FontContainer, ContainerMeta } from '../store'
import { DialogOverlay } from '../components/DialogOverlay'
import { DialogHeader, DialogActions } from '../components/DialogHeader'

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
  function handleSave() {
    onSave({ properties: { ...properties } })
    onClose()
  }

  return (
    <DialogOverlay onClose={onClose} label="Container Properties">
      <div class="bg-gray-50 rounded-lg shadow-2xl border border-gray-300 flex flex-col min-w-[400px] max-w-[500px] max-h-[80vh]">
        <DialogHeader title="Container Properties" onClose={onClose} />
        <PropertyFields properties={properties} onChange={setProperties} />
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button intent="primary" onClick={handleSave}>Save</Button>
        </DialogActions>
      </div>
    </DialogOverlay>
  )
}
