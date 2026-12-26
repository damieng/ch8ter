import { useId, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { Plus, SlidersHorizontal, SwatchBook } from 'lucide-preact'
import { CHECKER_CSS } from '../checkerboard'
import { COLOR_SYSTEMS } from '../colorSystems'
import {
  type FontColor, type PaletteColor, MAX_COLORS, MAX_PALETTES, cssColor, entryStyle, isFullText, paletteSets, rgbaFromHex,
} from '../fontColor'
import {
  execAddColor, execAddColors, execAddPalette, execDefaultPalette, execMatchColors, execMergeColor, execMoveColor,
  execPaletteBackground, execRecolor, execRemoveAllColor, execRemoveColor, execRemovePalette, execFollowText,
  missingColors, paletteRoom, selectPalette,
} from '../palette'
import { colorLabel } from '../splitFont'
import { type FontInstance, CHARSETS, paintIndex } from '../store'
import { Button, Choice, ControlGroup, MenuHeading, MenuItem, MenuSeparator } from './Controls'
import { Dropdown, Select } from './Dropdown'
import { CheckboxField, ColorField, RangeField } from './Fields'
import { SubMenu } from './SubMenu'

const MACHINES = COLOR_SYSTEMS.filter(s => s.palette)
/** Pixels a swatch has to be dragged before it moves, so that a shaky click still selects. */
const DRAG_DISTANCE = 5
/** Colors shown beside each palette's name. */
const SAMPLE = 8

/** What a palette entry looks like, over the checks that stand for transparency. */
function Patch({ color, index }: { color: { palette: PaletteColor[] }; index: number }) {
  const entry = color.palette[index]
  if (index === 0) return <span class="palette-patch" style={{ background: CHECKER_CSS }} />
  if (isFullText(entry)) return <span class="palette-patch" data-text>T</span>
  const style = entryStyle(entry, '#1e293b')
  const dark = entry.text && (entry.rgba & 255) > 127
  return <span class="palette-patch" data-text={dark || undefined}
    style={{ background: `linear-gradient(${style}, ${style}), ${CHECKER_CSS}` }}>{entry.text && 'T'}</span>
}

function ColorPanel({ font, color, index, machine, setMachine, close }: {
  font: FontInstance
  color: FontColor
  index: number
  machine: number
  setMachine: (machine: number) => void
  close: () => void
}) {
  // Every change made to a color while the panel is open undoes as one step
  const session = useRef({ index, key: {} })
  if (session.current.index !== index) session.current = { index, key: {} }
  const { rgba } = color.palette[index]
  const alpha = rgba & 255
  const last = color.palette.length - 1
  const colors = [...new Set(MACHINES[machine].palette)]
  const missing = missingColors(color, colors)
  const recolor = (hex: string, a: number) =>
    execRecolor(font, index, (rgbaFromHex(hex) - 255 + a) >>> 0, session.current.key)
  const hex = cssColor(rgba).slice(0, 7)
  // An entry that follows the text color has only an opacity to change
  const followsText = !!color.palette[index].text

  return (
    <div class="palette-panel">
      <div data-surface="row" class="flex flex-col gap-2 px-2 py-1">
        {index === 0 ? <p class="px-1 text-xs">Transparent erases. Choose a color to change it.</p> : <>
          <div class="flex items-center gap-2">
            <ColorField label="Color" value={hex} disabled={followsText} onChange={value => recolor(value, alpha)} />
            <RangeField label="Opacity" min={1} max={100} value={Math.round(alpha / 2.55)}
              formatted={`${Math.round(alpha / 2.55)}%`} onChange={value => recolor(hex, Math.round(value * 2.55))} />
          </div>
          <CheckboxField label="Follow the text color" checked={followsText}
            onChange={on => execFollowText(font, index, on)} />
        </>}
        <Select label="Machine colors" value={machine} onChange={setMachine}
          options={MACHINES.map((s, i) => ({ value: i, label: s.name }))} />
        {index > 0 && !followsText && <div class="palette-machine">
          {colors.map(c => (
            <Button key={c} intent="swatch" label={`Change to ${c.toUpperCase()}`} pressed={c === hex}
              onClick={() => recolor(c, 255)}>
              <span style={{ backgroundColor: c }} />
            </Button>
          ))}
        </div>}
        <div class="flex gap-1">
          <Button disabled={!missing.length || missing.length > paletteRoom(color)}
            title="Add every machine color that the palette lacks"
            onClick={() => execAddColors(font, missing, 'Add machine colors')}>Add All</Button>
          <Button title="Change the font's colors to the nearest machine colors"
            onClick={() => execMatchColors(font, colors)}>Match Font</Button>
        </div>
      </div>
      <MenuSeparator />
      {index > 0 && last > 1 && <>
        {index > 1 && <MenuItem onSelect={() => execMoveColor(font, index, index - 1)}>Move Left</MenuItem>}
        {index < last && <MenuItem onSelect={() => execMoveColor(font, index, index + 1)}>Move Right</MenuItem>}
        <SubMenu label="Merge Into">
          <MenuHeading>Pixels change to</MenuHeading>
          {color.palette.map((_, i) => i > 0 && i !== index && (
            <MenuItem key={i} icon={<Patch color={color} index={i} />}
              onSelect={() => { execMergeColor(font, index, i); close() }}>
              {colorLabel(color, i)}
            </MenuItem>
          ))}
        </SubMenu>
        <MenuItem title="Its pixels change to the most similar color left"
          onSelect={() => { execRemoveColor(font, index); close() }}>Remove Color</MenuItem>
      </>}
      <MenuItem title="Make this a one-color font again, keeping its shapes"
        onSelect={() => { execRemoveAllColor(font); close() }}>Remove All Color</MenuItem>
    </div>
  )
}

/** Switch between a font's palettes, and add or remove them. */
function PalettesMenu({ font, color, close }: { font: FontInstance; color: FontColor; close: () => void }) {
  const sets = paletteSets(color)
  const at = color.at ?? 0
  const item = (label: string, title: string, act: () => void) =>
    <MenuItem title={title} onSelect={() => { act(); close() }}>{label}</MenuItem>
  const background = (key: 'light' | 'dark', label: string) =>
    <MenuItem pressed={!!sets[at][key]} title={`Web pages that ask for a ${key} palette get the first one marked this way`}
      onSelect={() => execPaletteBackground(font, key, !sets[at][key])}>{label}</MenuItem>
  return (
    <>
      {sets.map((set, i) => (
        <MenuItem key={i} pressed={i === at} shortcut={i === 0 && sets.length > 1 ? 'default' : undefined}
          onSelect={() => { selectPalette(font, i); close() }}>
          {`Palette ${i + 1}`}
          <span class="palette-sample">
            {set.colors.slice(1, SAMPLE + 1).map((_, n) => <Patch key={n} color={{ palette: set.colors }} index={n + 1} />)}
          </span>
        </MenuItem>
      ))}
      <MenuSeparator />
      {sets.length < MAX_PALETTES && item('New Palette', 'Copy this palette, to give the same glyphs other colors', () => execAddPalette(font))}
      {sets.length > 1 && <>
        {at > 0 && item('Make Default', 'Fonts open in their first palette', () => execDefaultPalette(font))}
        {item('Remove Palette', 'Remove the palette in use', () => execRemovePalette(font))}
        <MenuSeparator />
        {background('light', 'For Light Backgrounds')}
        {background('dark', 'For Dark Backgrounds')}
      </>}
    </>
  )
}

/** The palette of a color font: choose what to paint with, and edit the colors. */
export function PaletteStrip({ font, color }: { font: FontInstance; color: FontColor }) {
  const group = useId()
  const swatches = useRef<HTMLDivElement>(null)
  const [machine, setMachine] = useState(() =>
    Math.max(0, MACHINES.findIndex(s => s.name === CHARSETS[font.charset.value].colorSystem)))
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null)
  const current = paintIndex(font)
  const order = color.palette.map((_, i) => i)
  if (drag) order.splice(drag.to, 0, ...order.splice(drag.from, 1))

  // A picked color can be out of sight in a long palette
  useLayoutEffect(() => {
    const list = swatches.current
    const swatch = list?.children[current]?.getBoundingClientRect()
    if (!list || !swatch) return
    const view = list.getBoundingClientRect()
    if (swatch.top < view.top) list.scrollTop += swatch.top - view.top
    else if (swatch.bottom > view.bottom) list.scrollTop += swatch.bottom - view.bottom
  }, [current])

  function slotAt(target: Element | null): number {
    const list = swatches.current
    const swatch = target?.closest('.choice')
    return list && swatch ? Array.from(list.children).indexOf(swatch) : -1
  }

  function startDrag(e: PointerEvent) {
    const from = slotAt(e.target as Element)
    // Entry 0 is always transparent. Touch scrolls a long palette instead
    if (from < 1 || e.button !== 0 || e.pointerType === 'touch') return
    const ended = new AbortController()
    const { signal } = ended
    let to = from
    let moved = false
    window.addEventListener('pointermove', move => {
      if (move.pointerId !== e.pointerId) return
      moved ||= Math.hypot(move.clientX - e.clientX, move.clientY - e.clientY) > DRAG_DISTANCE
      if (!moved) return
      const slot = slotAt(document.elementFromPoint(move.clientX, move.clientY))
      if (slot > 0) to = slot
      setDrag({ from, to })
    }, { signal })
    const stop = (up: PointerEvent) => {
      if (up.pointerId !== e.pointerId) return
      ended.abort()
      setDrag(null)
      if (!moved) return
      if (up.type === 'pointerup') execMoveColor(font, from, to)
      // Letting go also clicks, which would select whichever color is there now
      const list = swatches.current
      const swallow = (click: Event) => { click.preventDefault(); click.stopPropagation() }
      list?.addEventListener('click', swallow, { capture: true })
      setTimeout(() => list?.removeEventListener('click', swallow, { capture: true }))
    }
    window.addEventListener('pointerup', stop, { signal })
    window.addEventListener('pointercancel', stop, { signal })
  }

  return (
    <ControlGroup surface="row" layout="palette" label="Palette">
      <div ref={swatches} class="palette-swatches" onPointerDown={startDrag}>
        {order.map(i => (
          <Choice key={i} swatch name={group} checked={i === current}
            label={i === 0 ? 'Transparent (erase)' : colorLabel(color, i)}
            onChange={() => { font.paintColor.value = i }}>
            <Patch color={color} index={i} />
          </Choice>
        ))}
      </div>
      <Button label={paletteRoom(color) ? 'Add color' : `The palette is full (${MAX_COLORS} colors)`} icon={<Plus />}
        disabled={!paletteRoom(color)} onClick={() => execAddColor(font)} />
      <Dropdown label="Edit color" icon={<SlidersHorizontal />} iconOnly>
        {close => <ColorPanel font={font} color={color} index={current} close={close}
          machine={machine} setMachine={setMachine} />}
      </Dropdown>
      <Dropdown label={color.sets ? `Palette ${(color.at ?? 0) + 1}` : 'Palettes'} title="Palettes"
        icon={<SwatchBook />} iconOnly={!color.sets}>
        {close => <PalettesMenu font={font} color={color} close={close} />}
      </Dropdown>
    </ControlGroup>
  )
}
