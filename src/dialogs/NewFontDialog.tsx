import { Field, NumberField, submitFields } from '../components/Fields'
import { Button, Choice, ControlGroup } from '../components/Controls'
import { Select } from '../components/Dropdown'
import { useId, useState } from 'preact/hooks'
import { type Charset, openFont } from '../store'
import { bpr } from '../bitUtils'
import { starterPalette } from '../palette'
import { DialogOverlay } from '../components/DialogOverlay'
import { DialogHeader, DialogActions } from '../components/DialogHeader'

const CODEPAGES: { value: Charset; label: string; startChar: number; glyphCount: number }[] = [
  { value: 'amiga', label: 'Amiga (ISO-8859-1)', startChar: 32, glyphCount: 224 },
  { value: 'cpc', label: 'Amstrad CPC', startChar: 0, glyphCount: 256 },
  { value: 'cpm', label: 'Amstrad CP/M Plus', startChar: 0, glyphCount: 256 },
  { value: 'ascii', label: 'ASCII', startChar: 32, glyphCount: 95 },
  { value: 'atari', label: 'Atari 8-bit', startChar: 0, glyphCount: 128 },
  { value: 'bbc', label: 'BBC Micro', startChar: 32, glyphCount: 96 },
  { value: 'c64', label: 'Commodore 64 Mixed Case', startChar: 0, glyphCount: 128 },
  { value: 'c64upper', label: 'Commodore 64 Uppercase / Graphics', startChar: 0, glyphCount: 128 },
  { value: 'cp437', label: 'DOS (CP437)', startChar: 0, glyphCount: 256 },
  { value: 'cp850', label: 'DOS (CP850)', startChar: 0, glyphCount: 256 },
  { value: 'cp852', label: 'DOS (CP852)', startChar: 0, glyphCount: 256 },
  { value: 'iso8859_1', label: 'ISO 8859-1 (Latin-1)', startChar: 32, glyphCount: 224 },
  { value: 'iso8859_2', label: 'ISO 8859-2 (Central European)', startChar: 32, glyphCount: 224 },
  { value: 'iso8859_3', label: 'ISO 8859-3 (South European)', startChar: 32, glyphCount: 224 },
  { value: 'iso8859_4', label: 'ISO 8859-4 (North European)', startChar: 32, glyphCount: 224 },
  { value: 'iso8859_5', label: 'ISO 8859-5 (Cyrillic)', startChar: 32, glyphCount: 224 },
  { value: 'iso8859_6', label: 'ISO 8859-6 (Arabic)', startChar: 32, glyphCount: 224 },
  { value: 'iso8859_7', label: 'ISO 8859-7 (Greek)', startChar: 32, glyphCount: 224 },
  { value: 'iso8859_8', label: 'ISO 8859-8 (Hebrew)', startChar: 32, glyphCount: 224 },
  { value: 'iso8859_9', label: 'ISO 8859-9 (Turkish)', startChar: 32, glyphCount: 224 },
  { value: 'iso8859_10', label: 'ISO 8859-10 (Nordic)', startChar: 32, glyphCount: 224 },
  { value: 'iso8859_13', label: 'ISO 8859-13 (Baltic)', startChar: 32, glyphCount: 224 },
  { value: 'iso8859_14', label: 'ISO 8859-14 (Celtic)', startChar: 32, glyphCount: 224 },
  { value: 'iso8859_15', label: 'ISO 8859-15 (Western European)', startChar: 32, glyphCount: 224 },
  { value: 'iso8859_16', label: 'ISO 8859-16 (Romanian)', startChar: 32, glyphCount: 224 },
  { value: 'msx', label: 'MSX International', startChar: 0, glyphCount: 256 },
  { value: 'sam', label: 'SAM Coupe', startChar: 32, glyphCount: 96 },
  { value: 'coco3', label: 'Tandy CoCo 3 (GIME)', startChar: 0, glyphCount: 128 },
  { value: 'win1250', label: 'Windows-1250 (Central European)', startChar: 32, glyphCount: 224 },
  { value: 'win1251', label: 'Windows-1251 (Cyrillic)', startChar: 32, glyphCount: 224 },
  { value: 'win1252', label: 'Windows-1252 / Latin-1 (Western)', startChar: 32, glyphCount: 224 },
  { value: 'win1253', label: 'Windows-1253 (Greek)', startChar: 32, glyphCount: 224 },
  { value: 'win1254', label: 'Windows-1254 (Turkish)', startChar: 32, glyphCount: 224 },
  { value: 'win1255', label: 'Windows-1255 (Hebrew)', startChar: 32, glyphCount: 224 },
  { value: 'win1256', label: 'Windows-1256 (Arabic)', startChar: 32, glyphCount: 224 },
  { value: 'win1257', label: 'Windows-1257 (Baltic)', startChar: 32, glyphCount: 224 },
  { value: 'win1258', label: 'Windows-1258 (Vietnamese)', startChar: 32, glyphCount: 224 },
  { value: 'zx', label: 'ZX Spectrum', startChar: 32, glyphCount: 96 },
]

interface Props {
  onClose: () => void
}

export function NewFontDialog({ onClose }: Props) {
  const [width, setWidth] = useState(8)
  const [height, setHeight] = useState(8)
  const [codepage, setCodepage] = useState<Charset>('ascii')
  const [inColor, setInColor] = useState(false)
  const group = useId()

  function handleCreate() {
    const cp = CODEPAGES.find(c => c.value === codepage)!
    const rowBytes = bpr(width)
    const bpg = height * rowBytes
    const data = new Uint8Array(cp.glyphCount * bpg)
    openFont(
      data, 'untitled', cp.startChar, width, height,
      {
        charset: codepage, hideEmpty: false,
        color: inColor ? { pixels: new Uint8Array(cp.glyphCount * width * height), palette: starterPalette() } : null,
      },
    )
    onClose()
  }

  return (
    <DialogOverlay onClose={onClose} label="New Font">
      <form noValidate onSubmit={submitFields(handleCreate)} class="bg-white rounded-lg shadow-2xl border border-gray-300 flex flex-col" style={{ width: 440 }}>
        <DialogHeader title="New Font" />
        <div class="p-5 flex flex-col gap-3 [--label-width:5rem]">
          <NumberField label="Width" unit="px" min={1} max={32} value={width} onChange={setWidth} />
          <NumberField label="Height" unit="px" min={1} max={64} value={height} onChange={setHeight} />
          <Field label="Codepage">
            {attrs => <Select {...attrs} label="Codepage" grow value={codepage}
              options={CODEPAGES} onChange={setCodepage} />}
          </Field>
          <div class="field">
            <span class="field-label">Colors</span>
            <div class="field-body">
              <ControlGroup label="Colors">
                <Choice name={group} checked={!inColor} onChange={() => setInColor(false)}>Mono</Choice>
                <Choice name={group} checked={inColor} onChange={() => setInColor(true)}>Color</Choice>
              </ControlGroup>
              <div class="field-hint">{inColor
                ? 'Starts with the text color and red. Add more in the pixel editor.'
                : 'One ink that takes the color of the text.'}</div>
            </div>
          </div>
        </div>
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button intent="primary" type="submit">Create</Button>
        </DialogActions>
      </form>
    </DialogOverlay>
  )
}
