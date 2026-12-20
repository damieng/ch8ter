import { TextField } from '../components/Fields'
import { Button } from '../components/Controls'
import { PropertyFields } from '../components/PropertyFields'
import { useState } from 'preact/hooks'
import { type FontInstance, markPropertiesDirty } from '../store'
import type { FontMeta } from '../fileFormats/bdfParser'
import { DialogOverlay } from '../components/DialogOverlay'
import { DialogHeader, DialogActions } from '../components/DialogHeader'

interface Props {
  font: FontInstance
  onClose: () => void
}

export function FontPropertiesDialog({ font, onClose }: Props) {
  const meta = font.meta.value
  const [fontName, setFontName] = useState(font.fontName.value)
  const [properties, setProperties] = useState<Record<string, string>>(() =>
    meta ? { ...meta.properties } : {}
  )
  function handleSave() {
    font.fontName.value = fontName
    const updated: FontMeta = {
      ...(meta || { properties: {} }),
      properties: { ...properties },
    }
    // Sync well-known fields from properties
    updated.copyright = properties.COPYRIGHT
    updated.foundry = properties.FOUNDRY
    updated.family = properties.FAMILY_NAME
    updated.weight = properties.WEIGHT_NAME
    updated.slant = properties.SLANT
    if (properties.FONT_ASCENT) updated.fontAscent = parseInt(properties.FONT_ASCENT)
    if (properties.FONT_DESCENT) updated.fontDescent = parseInt(properties.FONT_DESCENT)
    font.meta.value = updated
    markPropertiesDirty(font)
    onClose()
  }

  return (
    <DialogOverlay onClose={onClose} label="Font Properties">
      <div class="bg-gray-50 rounded-lg shadow-2xl border border-gray-300 flex flex-col min-w-[400px] max-w-[500px] max-h-[80vh]">
        <DialogHeader title="Font Properties" onClose={onClose} />
        <div class="px-5 pt-4 [--label-width:7rem]">
          <TextField label="Name" value={fontName} onChange={setFontName} placeholder="Font name" />
        </div>
        <PropertyFields properties={properties} onChange={setProperties} />
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button intent="primary" onClick={handleSave}>Save</Button>
        </DialogActions>
      </div>
    </DialogOverlay>
  )
}
