import type { JSX } from 'preact'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { GripVertical, Plus, X } from 'lucide-preact'
import { Button, ControlGroup } from '../components/Controls'
import { Select } from '../components/Dropdown'
import { CheckboxField, ColorField, RadioGroup, submitFields } from '../components/Fields'
import { SizeField } from '../components/SizeField'
import { DialogActions, DialogHeader } from '../components/DialogHeader'
import { DialogOverlay } from '../components/DialogOverlay'
import { bpr } from '../bitUtils'
import { glyphCodeForChar } from '../charsets'
import { type CombineAdvance, type CombinedFont, combineFonts, createCombinedFont } from '../combineFonts'
import { checkerPattern } from '../checkerboard'
import { drawGlyphToCtx } from '../drawGlyph'
import { rgbaFromHex } from '../fontColor'
import { CHARSETS, type Charset, type FontInstance, fonts } from '../store'

const COLORS = ['#f59e0b', '#1d4ed8', '#dc2626', '#15803d', '#9333ea', '#0891b2']
const MAX_OFFSET = 32
const PREVIEW_CHARS = 8

interface Row {
  id: number
  fontId: string
  hex: string
  followsText: boolean
  dx: number
  dy: number
}

function CombinedPreview({ combined, charset }: { combined: CombinedFont; charset: Charset }) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const { fontData, color, width: w, height: h, startChar } = combined
    const stride = bpr(w)
    const count = fontData.length / (stride * h)
    const inked = (i: number) => i >= 0 && i < count &&
      fontData.subarray(i * stride * h, (i + 1) * stride * h).some(b => b !== 0)
    let glyphs = Array.from('ABCabc12', ch => glyphCodeForChar(ch, charset) - startChar).filter(inked)
    // Symbol fonts may have no letters or digits
    if (!glyphs.length) glyphs = Array.from({ length: count }, (_, i) => i).filter(inked).slice(0, PREVIEW_CHARS)
    const scale = Math.max(1, Math.min(5, Math.floor(480 / (PREVIEW_CHARS * w)), Math.floor(160 / h)))
    canvas.width = Math.max(1, glyphs.length) * w * scale
    canvas.height = h * scale
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = checkerPattern(ctx, 4)
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = '#1e293b'
    glyphs.forEach((g, i) =>
      drawGlyphToCtx(ctx, fontData, g * stride * h, w, h, stride, i * w * scale, 0, scale, scale, color))
  }, [combined, charset])

  return <canvas ref={ref} class="block max-w-full" style={{ imageRendering: 'pixelated' }} />
}

export function CombineFontsDialog({ font: base, onClose }: { font: FontInstance; onClose: () => void }) {
  const all = fonts.value
  const nextId = useRef(2)
  const listRef = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState<number | null>(null)
  const [advance, setAdvance] = useState<CombineAdvance>('base')
  // Topmost first, the way they are listed
  const [rows, setRows] = useState<Row[]>(() => {
    const other = all.find(f => f.id !== base.id)
    // With nothing else to combine, start from a drop shadow
    const offset = other ? 0 : 1
    return [
      { id: 0, fontId: base.id, hex: COLORS[0], followsText: false, dx: 0, dy: 0 },
      { id: 1, fontId: other?.id ?? base.id, hex: COLORS[1], followsText: false, dx: offset, dy: offset },
    ]
  })

  const layers = useMemo(() => rows.flatMap(({ fontId, hex, ...row }) => {
    const font = all.find(f => f.id === fontId)
    return font ? [{ ...row, font, rgba: rgbaFromHex(hex) }] : []
  }).reverse(), [rows, all])

  const { combined, error } = useMemo(() => {
    try {
      return { combined: combineFonts(base, layers, advance), error: null }
    } catch (e) {
      return { combined: null, error: (e as Error).message }
    }
  }, [base, layers, advance])

  function update(id: number, patch: Partial<Row>) {
    setRows(list => list.map(row => row.id === id ? { ...row, ...patch } : row))
  }

  function move(id: number, to: number) {
    setRows(list => {
      const index = Math.max(0, Math.min(to, list.length - 1))
      const row = list.find(r => r.id === id)
      if (!row || list[index] === row) return list
      const next = list.filter(r => r !== row)
      next.splice(index, 0, row)
      return next
    })
  }

  function startDrag(id: number, e: PointerEvent) {
    if (e.button !== 0) return
    setDragging(id)
    // On the window, as reordering moves the handle in the page and would drop a capture
    const drag = new AbortController()
    const { signal } = drag
    const stop = (up: PointerEvent) => {
      if (up.pointerId !== e.pointerId) return
      drag.abort()
      setDragging(null)
    }
    window.addEventListener('pointermove', moved => {
      if (moved.pointerId !== e.pointerId || !listRef.current) return
      const others = Array.from(listRef.current.children).filter(el => el.getAttribute('data-layer') !== String(id))
      move(id, others.filter(el => {
        const { top, height } = el.getBoundingClientRect()
        return top + height / 2 < moved.clientY
      }).length)
    }, { signal })
    window.addEventListener('pointerup', stop, { signal })
    window.addEventListener('pointercancel', stop, { signal })
  }

  function moveByKey(id: number, index: number, e: JSX.TargetedKeyboardEvent<HTMLButtonElement>) {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    e.preventDefault()
    const handle = e.currentTarget
    move(id, index + (e.key === 'ArrowUp' ? -1 : 1))
    // Moving the row in the page drops its focus
    requestAnimationFrame(() => handle.focus())
  }

  function add() {
    const id = nextId.current++
    const unused = all.find(f => !rows.some(row => row.fontId === f.id)) ?? base
    setRows(list => [...list, {
      id, fontId: unused.id, hex: COLORS[id % COLORS.length], followsText: false, dx: 0, dy: 0,
    }])
  }

  function handleCreate() {
    if (!combined) return
    createCombinedFont(base, layers, advance)
    onClose()
  }

  const options = all.map(f => ({ value: f.id, label: f.fileName.value }))
  const charset = base.charset.value

  return (
    <DialogOverlay onClose={onClose} label="Combine Fonts">
      <form noValidate onSubmit={submitFields(handleCreate)}
        class="bg-gray-50 rounded-lg shadow-2xl border border-gray-300 flex flex-col w-[720px] max-w-[95vw] max-h-[90vh]">
        <DialogHeader title="Combine Fonts" />
        <div class="flex flex-col gap-3 px-4 py-3 text-sm min-h-0 overflow-y-auto">
          <p class="text-xs text-gray-600">
            The first font is on top. Glyphs are matched by character and lined up on the baseline.
          </p>
          <div ref={listRef} class={`flex flex-col gap-3 ${dragging === null ? '' : 'select-none'}`}>
            {rows.map((row, i) => {
              const isBase = row.id === 0
              const font = all.find(f => f.id === row.fontId)
              return (
                <div key={row.id} data-layer={row.id} class={dragging === row.id ? 'bg-blue-100' : ''}>
                  <ControlGroup surface="row" layout="settings" label={`Layer ${i + 1}`}>
                    <Button intent="handle" icon={<GripVertical />} label={`Move layer ${i + 1} of ${rows.length}`}
                      title="Drag to reorder, or use the up and down arrow keys" disabled={rows.length < 2}
                      onPointerDown={e => startDrag(row.id, e)} onKeyDown={e => moveByKey(row.id, i, e)} />
                    <Select label={isBase ? 'Base font' : 'Font'} value={row.fontId} options={options} disabled={isBase}
                      onChange={fontId => update(row.id, { fontId })} />
                    {font?.color.value ? <span class="self-center text-xs text-gray-600">Keeps its colors</span> : <>
                      <ColorField label="Color" value={row.hex} disabled={row.followsText}
                        onChange={hex => update(row.id, { hex })} />
                      <CheckboxField label="Use text color" checked={row.followsText}
                        onChange={followsText => update(row.id, { followsText })} />
                    </>}
                    <SizeField label="Offset" w={row.dx} h={row.dy} min={-MAX_OFFSET} max={MAX_OFFSET}
                      onW={dx => update(row.id, { dx })} onH={dy => update(row.id, { dy })} />
                    {!isBase && <Button label="Remove font" icon={<X />}
                      onClick={() => setRows(list => list.filter(r => r.id !== row.id))} />}
                  </ControlGroup>
                </div>
              )
            })}
          </div>
          <ControlGroup surface="row" label="Fonts">
            <Button icon={<Plus />} onClick={add}>Add Font</Button>
          </ControlGroup>
          <RadioGroup label="Advance widths" value={advance} onChange={setAdvance} options={[
            { id: 'base', label: `From ${base.fileName.value}` },
            { id: 'widest', label: 'Fit the widest font' },
          ]} />
          {combined && <div class="flex justify-center border border-gray-300 p-3">
            <CombinedPreview combined={combined} charset={charset} />
          </div>}
          <p class="text-xs text-gray-600" role="status">
            {combined && `${combined.width}×${combined.height} cell, ${CHARSETS[charset].label} codepage.`}
            {!!combined?.skipped && ` ${combined.skipped} ${combined.skipped === 1 ? 'glyph has' : 'glyphs have'} no place in this codepage and will be left out.`}
          </p>
          {error && <p class="text-sm text-red-700" role="alert">{error}</p>}
        </div>
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button intent="primary" type="submit" disabled={!combined}>Combine</Button>
        </DialogActions>
      </form>
    </DialogOverlay>
  )
}
