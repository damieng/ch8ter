import { MenuHeading, MenuItem, MenuSeparator } from './Controls'
import { SubMenu } from './SubMenu'

// The writer key identifies the format even when several share a file extension.
const formats = {
  ch8: ['Raw Bitmap', '.ch8'],
  bdf: ['BDF', '.bdf'],
  draw: ['Draw', '.draw'],
  yaff: ['YAFF', '.yaff'],
  ttf: ['TrueType', '.ttf'],
  woff: ['WOFF', '.woff'],
  variableTtf: ['Variable TrueType', '.ttf'],
  variableWoff: ['Variable WOFF', '.woff'],
  bas: ['Amstrad CPC BASIC', '.bas'],
  cpcdsk: ['Amstrad CPC Disk', '.dsk'],
  com: ['Amstrad CP/M Plus', '.com'],
  atari8: ['Atari 8-Bit', '.fnt'],
  fnt: ['Atari ST', '.fnt'],
  bbc: ['BBC Micro VDU 23', '.bbc'],
  ssd: ['BBC Micro DFS Disk', '.ssd'],
  amiga: ['Amiga Font', '.lha'],
  '64c': ['C64', '.64c'],
  geos: ['C64 GEOS', '.cvt'],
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
  dsk: ['ZX Spectrum +3 Disk', '.dsk'],
  mgt: ['ZX Spectrum MGT Disk', '.mgt'],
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

function remember(key: Format) {
  const next = [key, ...readRecent().filter(other => other !== key)].slice(0, recentLimit)
  try {
    localStorage.setItem(recentKey, JSON.stringify(next))
  } catch {
    // A storage failure must not turn a completed download into an error.
  }
}

export function SaveMenu({ is8x8, saveAs, close }: {
  is8x8: boolean
  saveAs: (format: Format, extension: string) => Promise<boolean>
  close: () => void
}) {
  const available = readRecent().filter(key => key !== 'ch8' || is8x8)

  function item(key: Format) {
    const [name, extension] = formats[key]
    async function select() {
      const saved = saveAs(key, extension)
      close()
      if (await saved) remember(key)
    }
    return <MenuItem key={key} shortcut={extension} onSelect={select}>{name}</MenuItem>
  }

  return (
    <>
      {available.length > 0 && <>
        <MenuHeading>Recently Used</MenuHeading>
        {available.map(item)}
        <MenuSeparator />
      </>}
      <MenuHeading>Generic</MenuHeading>
      {is8x8 && item('ch8')}
      <SubMenu label="Textual">
        {item('bdf')}
        {item('draw')}
        {item('yaff')}
      </SubMenu>
      <SubMenu label="TrueType">
        {item('ttf')}
        {item('woff')}
        {item('variableTtf')}
        {item('variableWoff')}
      </SubMenu>
      <MenuSeparator />
      <MenuHeading>Platform Specific</MenuHeading>
      <SubMenu label="Amstrad">
        {item('bas')}
        {item('cpcdsk')}
        {item('com')}
      </SubMenu>
      <SubMenu label="Atari">
        {item('atari8')}
        {item('fnt')}
      </SubMenu>
      <SubMenu label="BBC Micro">
        {item('bbc')}
        {item('ssd')}
      </SubMenu>
      <SubMenu label="Commodore & Amiga">
        {item('amiga')}
        {item('64c')}
        {item('geos')}
      </SubMenu>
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
        {item('dsk')}
        {item('com')}
        {item('fzx')}
        {item('mgt')}
        {item('tap')}
      </SubMenu>
    </>
  )
}
