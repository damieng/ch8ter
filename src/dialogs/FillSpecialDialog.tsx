import { useMemo, useState } from 'preact/hooks'
import { bpr, getBit } from '../bitUtils'
import { CHARSETS, type Charset } from '../charsets'
import { glyphSystems } from '../commonGlyphs'
import { execFillSpecial, missingIndices, specialGlyphs } from '../fillSpecial'
import { Button, ControlGroup } from '../components/Controls'
import { Select } from '../components/Dropdown'
import { Field } from '../components/Fields'
import { DialogActions, DialogHeader } from '../components/DialogHeader'
import { DialogOverlay } from '../components/DialogOverlay'
import type { FontInstance } from '../fontModel'
import { charName } from '../unicodeNames'

const systems = glyphSystems.map(value => ({ value, label: CHARSETS[value].label }))
  .sort((a, b) => a.label.localeCompare(b.label))

function GlyphPreview({ bitmap, width, height }: { bitmap: Uint8Array; width: number; height: number }) {
  let path = ''
  const stride = bpr(width)
  // Use integer zoom when possible so adjacent pixels appear equally wide.
  const scale = 24 / Math.max(width, height)
  const zoom = scale >= 1 ? Math.floor(scale) : scale
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (getBit(bitmap, y * stride, x)) path += `M${x} ${y}h1v1h-1Z`
  return (
    <span class="grid size-6 place-items-center" aria-hidden="true">
      <svg width={width * zoom} height={height * zoom} viewBox={`0 0 ${width} ${height}`} shape-rendering="crispEdges">
        <path d={path} fill="currentColor" />
      </svg>
    </span>
  )
}

export default function FillSpecialDialog({ font, onClose }: { font: FontInstance; onClose: () => void }) {
  const charset = font.charset.value
  const [system, setSystem] = useState<Charset>(charset)
  const options = glyphSystems.includes(charset) ? systems : [{ value: charset, label: CHARSETS[charset].label }, ...systems]
  const [selection, setSelection] = useState<Set<number> | null>(null)
  const width = font.glyphWidth.value
  const height = font.glyphHeight.value
  const matches = useMemo(() => specialGlyphs(font, system),
    [font, system, width, height, font.startChar.value, font.fontData.value])
  const selected = selection ?? missingIndices(matches)
  const letters = matches.filter(g => selected.has(g.index) && g.overlap).map(g => g.overlap)

  function toggle(index: number) {
    const next = new Set(selected)
    if (next.has(index)) next.delete(index)
    else next.add(index)
    setSelection(next)
  }

  function invertSelection() {
    setSelection(new Set(matches.filter(g => !selected.has(g.index)).map(g => g.index)))
  }

  function apply() {
    execFillSpecial(font, selection, system)
    onClose()
  }

  return (
    <DialogOverlay onClose={onClose} label="Fill Special">
      <div class="bg-gray-50 rounded-lg shadow-2xl border border-gray-300 flex flex-col w-[528px] max-w-[95vw] max-h-[90vh]">
        <DialogHeader title={`Fill Special - ${font.fontName.value}`} />
        <div class="flex flex-col gap-3 px-4 py-3 text-sm min-h-0 overflow-y-auto [--label-width:5rem]">
          <Field label="System">
            {attrs => <Select {...attrs} label="System" grow value={system} options={options}
              onChange={value => { setSystem(value); setSelection(null) }} />}
          </Field>
          {!glyphSystems.includes(system) ? (
            <p>No special glyphs are available for {CHARSETS[system].label}. Choose another system.</p>
          ) : matches.length === 0 ? (
            <p>This font does not contain any special character slots for this system.</p>
          ) : (
            <>
              <div class="field-line flex-wrap" data-surface="row">
                <span class="field-label">Select</span>
                <ControlGroup surface="row" label="Select glyphs">
                  <Button onClick={() => setSelection(new Set(matches.map(g => g.index)))}>All</Button>
                  <Button onClick={() => setSelection(null)}>Missing</Button>
                  <Button onClick={invertSelection}>Invert</Button>
                  <Button onClick={() => setSelection(new Set())}>None</Button>
                </ControlGroup>
                <span class="ml-auto" aria-live="polite">{selected.size} of {matches.length} selected</span>
              </div>
              <div key={system} role="group" aria-label="Special character slots" data-surface="glyph-grid"
                class="grid grid-cols-[repeat(auto-fill,minmax(40px,1fr))] shrink-0 gap-1 overflow-y-auto p-1 max-h-[44vh]">
                {matches.map(({ index, code, character, bitmap, occupied, overlap }) => {
                  const hex = code.toString(16).toUpperCase().padStart(2, '0')
                  const status = overlap ? ` (replaces ${overlap})` : occupied ? ' (occupied)' : ''
                  const label = `0x${hex} · ${charName(code, system) ?? character}${status}`
                  return (
                    <Button key={index} intent="tile" label={label} pressed={selected.has(index)} onClick={() => toggle(index)}>
                      <GlyphPreview bitmap={bitmap} width={width} height={height} />
                      <span class="font-mono text-xs">{hex}{occupied && '*'}</span>
                    </Button>
                  )
                })}
              </div>
            </>
          )}
        </div>
        {letters.length > 0 && <p role="status" class="px-4 pb-3 text-sm font-medium">
          This will replace {letters.join(' ')}.
        </p>}
        <DialogActions>
          {matches.length > 0 && (width !== 8 || height !== 8) && (
            <span class="mr-auto min-w-0 flex-1 text-left text-xs text-gray-600">{width < 8 || height < 8
              ? `8×8 glyphs reduced to ${Math.min(width, 8)}×${Math.min(height, 8)} to fit these cells.`
              : `Original 8×8 glyphs centered in ${width}×${height} cells.`}</span>
          )}
          <Button onClick={onClose}>Cancel</Button>
          <Button intent={letters.length ? 'danger' : 'primary'} disabled={!selected.size} onClick={apply}>
            Fill {selected.size} {selected.size === 1 ? 'Glyph' : 'Glyphs'}
          </Button>
        </DialogActions>
      </div>
    </DialogOverlay>
  )
}
