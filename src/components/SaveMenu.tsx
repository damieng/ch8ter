import { containerFormats, type ContainerFormat } from '../containerSave'
import type { FontContainer } from '../store'
import { COLOR_FORMATS, GRAY_FORMATS, TILE_FORMATS } from '../fontSave'
import { MenuHeading, MenuItem, MenuSeparator } from './Controls'
import { SubMenu } from './SubMenu'
import { TILE_NAMES } from '../fileFormats/tiles'
import { C64_ROM, MSX_BSAVE, MSX_FONT } from '../fileFormats/screenFontParser'

// The writer key identifies the format even when several share a file extension.
const formats = {
  bin: ['Raw Bitmap', '.bin'],
  bmfont: ['BMFont', '.fnt + .png'],
  bdf: ['BDF', '.bdf'],
  draw: ['Draw', '.draw'],
  yaff: ['YAFF', '.yaff'],
  ttf: ['TrueType', '.ttf'],
  cff: ['PostScript (CFF)', '.otf'],
  cff2: ['PostScript (CFF2)', '.otf'],
  otsvg: ['OpenType SVG for Adobe', '.otf'],
  ufo: ['UFO', '.ufoz'],
  glyphs: ['Glyphs 3', '.glyphs'],
  variableCff2: ['Variable PostScript', '.otf'],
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
  c64mixed: ['C64 Mixed Case', '.64c'],
  c64upper: ['C64 Uppercase / Graphics', '.64c'],
  c64rom: ['C64 Character ROM', '.bin'],
  msx: ['MSX International', '.fnt'],
  msxbsave: ['MSX with BSAVE Header', '.alf'],
  gb: [TILE_NAMES.gb, '.2bpp'],
  nes: [TILE_NAMES.nes, '.chr'],
  geos: ['C64 GEOS', '.cvt'],
  cpi: ['DOS Code Page', '.cpi'],
  ega: ['EGA/VGA', '.com'],
  windows: ['Windows Font', '.fnt'],
  fon: ['Windows Library', '.fon'],
  os2: ['OS/2 Library', '.fon'],
  psf: ['Linux PSF2', '.psf'],
  psf1: ['Linux PSF1', '.psf'],
  pcf: ['X11 PCF', '.pcf'],
  pdb: ['Palm OS Bitmap', '.pdb'],
  prc: ['Fonts4OS5', '.prc'],
  ch8: ['ZX Spectrum Bitmap', '.ch8'],
  fzx: ['ZX Spectrum FZX', '.fzx'],
  fok: ['ZX Spectrum Next FoaK', '.fok'],
  tap: ['ZX Spectrum Tape', '.tap'],
  dsk: ['ZX Spectrum +3 Disk', '.dsk'],
  mgt: ['ZX Spectrum MGT Disk', '.mgt'],
} as const

type Format = keyof typeof formats

export function currentSaveFormat(fileName: string, charset: string, format?: string): Format | undefined {
  // Multi-font COM files append the strike dimensions to the display name.
  const extension = fileName.toLowerCase().replace(/ \(\d+×\d+\)$/, '').match(/\.\w+$/)?.[0]
  if (format === 'BMFont' || format === 'AngelCode BMFont') return 'bmfont'
  if (format === 'Amiga NFNT') return 'amiga'
  if (format === C64_ROM) return 'c64rom'
  // ROMs and tile files can hold either kind
  if (format === TILE_NAMES.gb) return 'gb'
  if (format === TILE_NAMES.nes) return 'nes'
  if (format === MSX_BSAVE) return 'msxbsave'
  if (format === MSX_FONT || extension === '.msx') return 'msx'
  switch (extension) {
    case '.64c': return charset === 'c64upper' ? 'c64upper' : 'c64mixed'
    case '.raw': return 'bin'
    case '.psf':
    case '.psfu': return format === 'PSF1' ? 'psf1' : 'psf'
    case '.com':
      if (format === 'PC Magazine TSR' || format === 'Font Mania' || format === 'VFONT' || format === 'HP Palmtop FCL') return undefined
      if (format === 'CP/M Plus') return 'com'
      if (format === 'EGA/VGA') return 'ega'
      return charset === 'cpm' ? 'com' : 'ega'
    case '.dsk':
      if (format === 'Amstrad CPC DSK') return 'cpcdsk'
      if (format === 'ZX Spectrum +3 DSK') return 'dsk'
      return charset === 'cpc' ? 'cpcdsk' : 'dsk'
    case '.fon': return format?.startsWith('OS/2') ? 'os2' : 'fon'
    case '.fnt':
      if (format?.startsWith('Windows FNT')) return 'windows'
      if (format === 'Atari 8-Bit') return 'atari8'
      if (format === 'Atari ST GDOS') return 'fnt'
      // Older workspaces only recorded the codepage for these formats.
      if (charset === 'atari') return 'atari8'
      if (charset === 'atarist') return 'fnt'
      if (charset === 'msx') return 'msx'
      return undefined
    default:
      return (Object.keys(formats) as Format[]).find(key => formats[key][1] === extension)
  }
}

export function ContainerSaveMenu({ container, saveAs, close }: {
  container: FontContainer
  saveAs: (format: ContainerFormat, extension: string) => void
  close: () => void
}) {
  const keys = containerFormats(container)
  const current = currentSaveFormat(container.fileName, container.fonts[0]?.charsetKey ?? '', container.format)
  const first = keys.find(key => key === current)
  if (first) keys.unshift(...keys.splice(keys.indexOf(first), 1))
  if (!keys.length) return <div class="px-3 py-2 text-xs text-gray-500">No compatible container formats</div>
  return <>{keys.map(key => {
    const [name, extension] = formats[key]
    return <MenuItem key={key} shortcut={extension} onSelect={() => {
      close()
      saveAs(key, extension)
    }}>{name}</MenuItem>
  })}</>
}

/** `gray` is for a color font whose colors are shades of a single ink. */
export function SaveMenu({ is8x8, color, gray, current, saveAs, openDialog, close }: {
  is8x8: boolean
  color?: boolean
  gray?: boolean
  current?: Format
  saveAs: (format: Format, extension: string) => void
  openDialog: (dialog: 'source' | 'png') => void
  close: () => void
}) {
  const colorLabel = (keepsColor: boolean) => color && keepsColor ? 'color ' : ''

  function item(key: Format) {
    const [name, extension] = formats[key]
    function select() {
      close()
      saveAs(key, extension)
    }
    const label = color && TILE_FORMATS.has(key) ? '3-color ' : gray && GRAY_FORMATS.has(key) ? 'gray ' : colorLabel(COLOR_FORMATS.has(key))
    return <MenuItem key={key} shortcut={label + extension} onSelect={select}>{name}</MenuItem>
  }

  return (
    <>
      {color && <MenuHeading>{gray ? 'Text, Image, Outline, Amiga and Spectrum can keep shades' : 'Image, Outline, Amiga and Spectrum can keep color'}</MenuHeading>}
      {current && (is8x8 || !['ch8', 'fok', 'msx', 'msxbsave', 'c64mixed', 'c64upper', 'c64rom'].includes(current)) && <>
        {item(current)}
        <MenuSeparator />
      </>}
      <SubMenu label="Image">
        {item('bin')}
        <MenuItem shortcut={colorLabel(true) + '.png'} onSelect={() => { close(); openDialog('png') }}>PNG...</MenuItem>
        {item('bmfont')}
      </SubMenu>
      <SubMenu label="Text">
        {item('bdf')}
        {item('draw')}
        {item('yaff')}
        <MenuSeparator />
        <MenuItem onSelect={() => { close(); openDialog('source') }}>Source Code...</MenuItem>
      </SubMenu>
      <SubMenu label="Outline">
        {item('ttf')}
        {item('cff')}
        {item('cff2')}
        {color && item('otsvg')}
        {item('ufo')}
        {item('glyphs')}
        <MenuSeparator />
        {item('variableTtf')}
        {item('variableCff2')}
        <MenuSeparator />
        {item('woff')}
        {item('variableWoff')}
      </SubMenu>
      <MenuSeparator />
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
        {is8x8 && item('c64mixed')}
        {is8x8 && item('c64upper')}
        {is8x8 && item('c64rom')}
        {item('geos')}
      </SubMenu>
      <SubMenu label="DOS, Windows & OS/2">
        {item('cpi')}
        {item('ega')}
        {item('windows')}
        {item('fon')}
        {item('os2')}
      </SubMenu>
      <SubMenu label="Linux & X11">
        {item('psf')}
        {item('psf1')}
        {item('pcf')}
      </SubMenu>
      {is8x8 && <SubMenu label="MSX">
        {item('msx')}
        {item('msxbsave')}
      </SubMenu>}
      <SubMenu label="Nintendo">
        {item('gb')}
        {item('nes')}
      </SubMenu>
      <SubMenu label="Palm OS">
        {item('pdb')}
        {item('prc')}
      </SubMenu>
      <SubMenu label="ZX Spectrum">
        {item('dsk')}
        {is8x8 && item('ch8')}
        {item('fzx')}
        {is8x8 && item('fok')}
        {item('mgt')}
        {item('tap')}
        {item('com')}
      </SubMenu>
    </>
  )
}
