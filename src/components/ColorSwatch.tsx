import { ColorField } from './Fields'
import { ArrowLeftRight } from 'lucide-preact'
import type { COLOR_SYSTEMS } from '../colorSystems'
import { Button, MenuHeading } from './Controls'
import { Dropdown, Select } from './Dropdown'

export function ColorIcon({ fg, bg }: { fg: string; bg: string }) {
  return (
    <span class="relative inline-block w-5 h-4">
      <span class="absolute w-3.5 h-3 rounded-sm border border-gray-400 right-0 bottom-0" style={{ background: bg }} />
      <span class="absolute w-3.5 h-3 rounded-sm border border-gray-400 left-0 top-0" style={{ background: fg }} />
    </span>
  )
}

export function ColorSwatch({ fg, bg, palette, systems, systemIdx, onFgPick, onBgPick, onSystemChange }: {
  fg: string
  bg: string
  palette?: string[]
  systems: typeof COLOR_SYSTEMS
  systemIdx: number
  onFgPick: (c: string) => void
  onBgPick: (c: string) => void
  onSystemChange: (idx: number) => void
}) {
  function picker(label: string, value: string, pick: (color: string) => void) {
    if (!palette) return <ColorField label={label} value={value} onChange={pick} />
    return (
      <div>
        <MenuHeading>{label}</MenuHeading>
        <div data-surface="row" class="grid gap-1" style={{ gridTemplateColumns: `repeat(${Math.min(8, palette.length)}, 1fr)` }}>
          {palette.map((color, i) => (
            <Button key={i} intent="swatch" label={`${label} ${i + 1}, ${color}`}
              pressed={i === palette.indexOf(value)} onClick={() => pick(color)}>
              <span style={{ backgroundColor: color }} />
            </Button>
          ))}
        </div>
      </div>
    )
  }

  return (
    <Dropdown label="Foreground / Background colors" icon={<ColorIcon fg={fg} bg={bg} />} iconOnly>
      {() => (
        <div class="flex flex-col gap-2 p-2">
          <div class="flex gap-1" data-surface="row">
            <Select grow label="Color system" value={systemIdx} onChange={onSystemChange}
              options={systems.map((s, i) => ({ value: i, label: s.name }))} />
            <Button label="Swap foreground/background" icon={<ArrowLeftRight />}
              onClick={() => { onFgPick(bg); onBgPick(fg) }} />
          </div>
          {picker('Foreground', fg, onFgPick)}
          {picker('Background', bg, onBgPick)}
        </div>
      )}
    </Dropdown>
  )
}
