import { TextField } from '../components/Fields'
import { Button } from '../components/Controls'
import { PropertyFields } from '../components/PropertyFields'
import { useState } from 'preact/hooks'
import { type FontInstance, markPropertiesDirty } from '../store'
import type { FontMeta } from '../fileFormats/bdfParser'
import { renameMeta } from '../fileFormats/fontNames'
import { lineMetricsFor } from '../lineMetrics'
import { DialogOverlay } from '../components/DialogOverlay'
import { DialogHeader, DialogActions } from '../components/DialogHeader'

interface Props {
  font: FontInstance
  onClose: () => void
}

export function FontPropertiesDialog({ font, onClose }: Props) {
  const cell = { height: font.glyphHeight.value, baseline: font.baseline.value }
  const meta = lineMetricsFor(font.meta.value, cell)
  const [fontName, setFontName] = useState(font.fontName.value)
  const [properties, setProperties] = useState<Record<string, string>>(() =>
    meta ? { ...meta.properties } : {}
  )

  // The name is a property too in some formats, so editing either changes both
  function editName(name: string) {
    setFontName(name)
    if ('FAMILY_NAME' in properties) setProperties({ ...properties, FAMILY_NAME: name })
  }

  function editProperties(next: Record<string, string>) {
    if (next.FAMILY_NAME && next.FAMILY_NAME !== properties.FAMILY_NAME) setFontName(next.FAMILY_NAME)
    setProperties(next)
  }

  function handleSave() {
    let updated: FontMeta = {
      ...(meta || { properties: {} }),
      properties: { ...properties },
      cell,
    }
    // Sync well-known fields from properties
    updated.copyright = properties.COPYRIGHT
    updated.foundry = properties.FOUNDRY
    updated.family = properties.FAMILY_NAME
    updated.weight = properties.WEIGHT_NAME
    updated.slant = properties.SLANT
    if (properties.FONT_ASCENT) updated.fontAscent = parseInt(properties.FONT_ASCENT)
    if (properties.FONT_DESCENT) updated.fontDescent = parseInt(properties.FONT_DESCENT)
    if (fontName && fontName !== font.fontName.value) updated = renameMeta(updated, fontName)
    font.fontName.value = fontName
    font.meta.value = updated
    markPropertiesDirty(font)
    onClose()
  }

  return (
    <DialogOverlay onClose={onClose} label="Font Properties">
      <div class="bg-gray-50 rounded-lg shadow-2xl border border-gray-300 flex flex-col min-w-[400px] max-w-[500px] max-h-[80vh]">
        <DialogHeader title="Font Properties" />
        <div class="px-5 pt-4 [--label-width:7rem]">
          <TextField label="Name" value={fontName} onChange={editName} placeholder="Font name" />
        </div>
        <PropertyFields properties={properties} onChange={editProperties} />
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button intent="primary" onClick={handleSave}>Save</Button>
        </DialogActions>
      </div>
    </DialogOverlay>
  )
}
