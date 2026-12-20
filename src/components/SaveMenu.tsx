import { History } from 'lucide-preact'
import { MenuHeading, MenuItem, MenuSeparator } from './Controls'
import { SubMenu } from './SubMenu'

// The writer key identifies the format even when several share a file extension.
const formats = {
  ch8: ['Raw Bitmap', '.ch8'],
  bdf: ['BDF', '.bdf'],
  draw: ['Draw', '.draw'],
  yaff: ['YAFF', '.yaff'],
  atari8: ['Atari 8-Bit', '.fnt'],
  fnt: ['Atari ST', '.fnt'],
  bbc: ['BBC Micro', '.bbc'],
  amiga: ['Amiga Font', '.lha'],
  '64c': ['C64', '.64c'],
  geos: ['C64 GEOS', '.cvt'],
  com: ['CP/M Plus', '.com'],
  cpi: ['DOS Code Page', '.cpi'],
  ega: ['EGA/VGA', '.com'],
  windows: ['Windows Font', '.fnt'],
  fon: ['Windows Library', '.fon'],
  psf: ['Linux PSF2', '.psf'],
  psf1: ['Linux PSF1', '.psf'],
  pcf: ['X11 PCF', '.pcf'],
  pdb: ['Palm OS', '.pdb'],
  fzx: ['ZX Spectrum FZX', '.fzx'],
  tap: ['ZX Spectrum Tape', '.tap'],
} as const

type Format = keyof typeof formats
const recentKey = 'ch8ter-recent-save-formats'
const recentLimit = 2

function readRecent(): Format[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(recentKey) ?? '[]')
    if (!Array.isArray(stored)) return []
    const valid = stored.filter((key): key is Format => typeof key === 'string' && Object.hasOwn(formats, key))
    return [...new Set(valid)].slice(0, recentLimit)
  } catch {
    return []
  }
}

function remember(key: Format, recent: Format[]) {
  const next = [key, ...recent.filter(other => other !== key)].slice(0, recentLimit)
  try {
    localStorage.setItem(recentKey, JSON.stringify(next))
  } catch {
    // A storage failure must not turn a completed download into an error.
  }
}

export function SaveMenu({ is8x8, saveAs, close }: {
  is8x8: boolean
  saveAs: (format: Format, extension: string) => boolean
  close: () => void
}) {
  const recent = readRecent()
  const available = recent.filter(key => key !== 'ch8' || is8x8)

  function item(key: Format) {
    const [name, extension] = formats[key]
    function select() {
      if (saveAs(key, extension)) remember(key, recent)
      close()
    }
    return <MenuItem key={key} shortcut={extension} onSelect={select}>{name}</MenuItem>
  }

  return (
    <>
      {available.length > 0 && <>
        <MenuHeading>
          <span class="flex items-center gap-1.5"><History size={14} aria-hidden="true" />Recently Used</span>
        </MenuHeading>
        {available.map(item)}
        <MenuSeparator />
      </>}
      {is8x8 && item('ch8')}
      {item('bdf')}
      {item('draw')}
      {item('yaff')}
      <MenuSeparator />
      <SubMenu label="Atari">
        {item('atari8')}
        {item('fnt')}
      </SubMenu>
      {item('bbc')}
      <SubMenu label="Commodore & Amiga">
        {item('amiga')}
        {item('64c')}
        {item('geos')}
      </SubMenu>
      {item('com')}
      <SubMenu label="DOS & Windows">
        {item('cpi')}
        {item('ega')}
        {item('windows')}
        {item('fon')}
      </SubMenu>
      <SubMenu label="Linux & X11">
        {item('psf')}
        {item('psf1')}
        {item('pcf')}
      </SubMenu>
      {item('pdb')}
      <SubMenu label="ZX Spectrum">
        {item('fzx')}
        {item('tap')}
      </SubMenu>
    </>
  )
}
