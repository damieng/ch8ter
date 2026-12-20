import { indexError, parseTuple } from './glyphFields'
import { TextField, submitFields } from '../components/Fields'
import { Button } from '../components/Controls'
import { useState } from 'preact/hooks'
import { type FontInstance, glyphCount, markDirty, markPropertiesDirty } from '../store'
import type { GlyphMeta } from '../fileFormats/bdfParser'
import { DialogOverlay } from '../components/DialogOverlay'
import { DialogHeader, DialogActions } from '../components/DialogHeader'

interface Props {
  font: FontInstance
  glyphIdx: number
  onClose: () => void
}

export function GlyphPropertiesDialog({ font, glyphIdx, onClose }: Props) {
  const gc = glyphCount(font)
  const charCode = font.startChar.value + glyphIdx
  const existing = font.glyphMeta.value?.[glyphIdx] ?? null

  const existingCharIdx = font.charIndex?.value?.[glyphIdx]
  const [name, setName] = useState(existing?.name ?? '')
  const [swidth, setSwidth] = useState(existing?.swidth ? existing.swidth.join(' ') : '')
  const [dwidth, setDwidth] = useState(existing?.dwidth ? existing.dwidth.join(' ') : '')
  const [bbx, setBbx] = useState(existing?.bbx ? existing.bbx.join(' ') : '')
  const [charIdx, setCharIdx] = useState(existingCharIdx != null ? String(existingCharIdx) : '')
  const scalable = parseTuple(swidth, 2)
  const device = parseTuple(dwidth, 2)
  const bounds = parseTuple(bbx, 4)
  const charIdxError = indexError(charIdx, font.charIndex?.value ?? [], glyphIdx, font.startChar.value)

  function handleSave() {
    if (charIdxError || scalable === null || device === null || bounds === null) return
    const gm: GlyphMeta = {}
    if (name.trim()) gm.name = name.trim()
    if (scalable) gm.swidth = scalable
    if (device) gm.dwidth = device
    if (bounds) gm.bbx = bounds

    const arr = font.glyphMeta.value ? [...font.glyphMeta.value] : new Array(gc).fill(null)
    while (arr.length < gc) arr.push(null)
    arr[glyphIdx] = Object.keys(gm).length > 0 ? gm : null
    font.glyphMeta.value = arr

    // Save charIndex
    let charIdxChanged = false
    if (font.charIndex) {
      const idxArr = [...font.charIndex.value]
      while (idxArr.length <= glyphIdx) idxArr.push(undefined)
      const next = charIdx.trim() !== '' ? Number(charIdx) : undefined
      charIdxChanged = next !== idxArr[glyphIdx]
      idxArr[glyphIdx] = next
      font.charIndex.value = idxArr
    }

    if (charIdxChanged) markPropertiesDirty(font)
    else markDirty(font)
    onClose()
  }

  const label = charCode >= 32 && charCode < 127
    ? `"${String.fromCharCode(charCode)}" (U+${charCode.toString(16).toUpperCase().padStart(4, '0')})`
    : `U+${charCode.toString(16).toUpperCase().padStart(4, '0')}`

  return (
    <DialogOverlay onClose={onClose} label="Glyph Properties">
      <form noValidate onSubmit={submitFields(handleSave)} class="bg-gray-50 rounded-lg shadow-2xl border border-gray-300 flex flex-col min-w-[350px] max-w-[450px]">
        <DialogHeader title={`Glyph Properties — ${label}`} onClose={onClose} />
        <div class="flex flex-col gap-2 px-5 pt-4 pb-3 [--label-width:5rem]">
          <TextField label="NAME" technical value={name} onChange={setName} placeholder="e.g. A, space, uni00E9" />
          <TextField label="SWIDTH" technical value={swidth} onChange={setSwidth} placeholder="x y"
            error={scalable === null ? 'Enter two numbers separated by spaces.' : undefined} />
          <TextField label="DWIDTH" technical value={dwidth} onChange={setDwidth} placeholder="x y"
            error={device === null ? 'Enter two numbers separated by spaces.' : undefined} />
          <TextField label="BBX" technical value={bbx} onChange={setBbx} placeholder="w h offX offY"
            error={bounds === null ? 'Enter four numbers separated by spaces.' : undefined} />
          <TextField label="INDEX" technical value={charIdx} onChange={setCharIdx} placeholder="Original byte index"
            error={charIdxError} />
        </div>
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button intent="primary" type="submit">Save</Button>
        </DialogActions>
      </form>
    </DialogOverlay>
  )
}
