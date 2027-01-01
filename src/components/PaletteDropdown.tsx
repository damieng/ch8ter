import { useState } from 'preact/hooks'
import { createPortal } from 'preact/compat'
import { PaletteIcon } from './icons'
import { download } from '../download'
import { ErrorDialog } from '../dialogs/ErrorDialog'
import { PALETTE_EXTENSIONS, PALETTE_WRITERS, readPalette } from '../fileFormats/paletteFiles'
import { type FontColor, rgbaFromHex } from '../fontColor'
import { execUseSwatches, paletteColors } from '../palette'
import { baseName } from '../fontLoad'
import type { FontInstance } from '../store'
import { SYSTEM_PALETTES, isSystemPalette, samplePalette, sameSwatches } from '../systemPalettes'
import { MenuHeading, MenuItem, MenuSeparator } from './Controls'
import { Dropdown } from './Dropdown'
import { pickFile } from './Fields'
import { Patch } from './Patch'
import { SubMenu } from './SubMenu'

/** Colors shown beside each name. */
const SAMPLE = 8

/** Choose the palette that a color font is drawn from. */
export function PaletteDropdown({ font, color }: { font: FontInstance; color: FontColor }) {
  const [error, setError] = useState<string | null>(null)
  const { swatches } = color
  const saved = paletteColors(color)

  async function load(file: File) {
    try {
      execUseSwatches(font, readPalette(file.name, new Uint8Array(await file.arrayBuffer())))
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <Dropdown label="Palette" iconOnly icon={<PaletteIcon />} title={swatches ? `Palette: ${swatches.name}` : 'Palette'}
      extra={error !== null && createPortal(
        <ErrorDialog title="Failed to load palette" message={error} onClose={() => setError(null)} />,
        document.body,
      )}>
      {close => <>
        <MenuItem pressed={!swatches} title="Draw in any color"
          onSelect={() => { execUseSwatches(font, null); close() }}>Any Color</MenuItem>
        <MenuSeparator />
        <MenuItem title="Colors the font has change to the nearest in the palette"
          onSelect={() => { close(); pickFile(PALETTE_EXTENSIONS, load) }}>Load Palette...</MenuItem>
        {saved.length > 0 && <SubMenu label="Save Palette">
          {PALETTE_WRITERS.map(({ label, extension, write }) => (
            <MenuItem key={extension} shortcut={extension} onSelect={() => {
              const name = swatches?.name ?? baseName(font.fileName.value)
              download(new Blob([write({ name, colors: saved })], { type: 'text/plain' }), name.replace(/[\\/:*?"<>|]+/g, '-') + extension)
              close()
            }}>{label}</MenuItem>
          ))}
        </SubMenu>}
        <MenuSeparator />
        <MenuHeading>Changes colors to the nearest match</MenuHeading>
        {(swatches && !isSystemPalette(swatches) ? [swatches, ...SYSTEM_PALETTES] : SYSTEM_PALETTES).map(s => (
          <MenuItem key={s.name} pressed={!!swatches && sameSwatches(s, swatches)}
            onSelect={() => { execUseSwatches(font, s); close() }}>
            {s.name}
            <span class="palette-sample">
              {samplePalette(s, SAMPLE).map(c => <Patch key={c} entry={{ rgba: rgbaFromHex(c) }} />)}
            </span>
          </MenuItem>
        ))}
      </>}
    </Dropdown>
  )
}
