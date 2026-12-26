import { isValidElement, toChildArray, type ComponentChildren, type ComponentProps } from 'preact'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MenuHeading, MenuItem } from './components/Controls'
import { currentSaveFormat, SaveMenu } from './components/SaveMenu'
import { SubMenu } from './components/SubMenu'

const saveAs = vi.fn()
const openDialog = vi.fn()
const close = vi.fn()

function menu(is8x8 = true, current?: ReturnType<typeof currentSaveFormat>, color = false, gray = false, palettes = false) {
  const rows: { name: string; group: string; shortcut?: string; select: () => void }[] = []
  function collect(children: ComponentChildren, group: string) {
    for (const child of toChildArray(children)) {
      if (!isValidElement(child)) continue
      if (!color) expect(child.type).not.toBe(MenuHeading)
      if (child.type === MenuItem) {
        const { children, onSelect, shortcut } = child.props as ComponentProps<typeof MenuItem>
        rows.push({ name: String(children), group, shortcut, select: onSelect })
      } else if (child.type === SubMenu) {
        const { children, label } = child.props as ComponentProps<typeof SubMenu>
        collect(children, label)
      } else {
        collect(child.props.children, group)
      }
    }
  }
  collect(SaveMenu({ is8x8, color, gray, palettes, current, saveAs, openDialog, close }), '')
  return rows
}

describe('Save As menu', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('offers all writers and preserves shared extensions', async () => {
    const rows = menu()
    expect(rows.find(row => row.name === 'Windows Font')?.group).toBe('DOS & Windows')
    expect(rows.find(row => row.name === 'ZX Spectrum FZX')?.group).toBe('ZX Spectrum')
    for (const row of rows) await row.select()
    expect(new Set(saveAs.mock.calls.map(args => args[0])).size).toBe(44)
    expect(rows.filter(row => row.group === 'Palm OS').map(row => row.name)).toEqual(['Palm OS Bitmap', 'Fonts4OS5'])
    expect(saveAs).toHaveBeenCalledWith('prc', '.prc')
    for (const key of ['dsk', 'cpcdsk']) expect(saveAs).toHaveBeenCalledWith(key, '.dsk')
    for (const key of ['atari8', 'fnt', 'windows', 'msx']) expect(saveAs).toHaveBeenCalledWith(key, '.fnt')
    expect(saveAs).toHaveBeenCalledWith('msxbsave', '.alf')
    expect(rows.filter(row => row.group === 'MSX').map(row => row.name)).toEqual(['MSX International', 'MSX with BSAVE Header'])
    for (const key of ['bin', 'c64rom']) expect(saveAs).toHaveBeenCalledWith(key, '.bin')
    for (const key of ['c64mixed', 'c64upper']) expect(saveAs).toHaveBeenCalledWith(key, '.64c')
    for (const key of ['psf', 'psf1']) expect(saveAs).toHaveBeenCalledWith(key, '.psf')
    expect(close).toHaveBeenCalledTimes(rows.length)
  })

  it('marks the formats that keep the colors of a color font', () => {
    const marked = menu(true, 'bmfont', true).filter(row => row.shortcut?.startsWith('color '))
    expect(marked.map(row => row.name)).toEqual(
      ['BMFont', 'PNG...', 'BMFont', 'TrueType', 'PostScript (CFF)', 'PostScript (CFF2)', 'OpenType SVG for Adobe', 'UFO', 'Glyphs 3', 'WOFF', 'Amiga Font'])
    expect(menu(true, undefined, true).filter(row => row.shortcut?.startsWith('3-color ')).map(row => row.name)).toEqual(['Game Boy Tiles', 'NES Tiles'])
    expect(menu(true, undefined, true, false, true).filter(row => row.shortcut?.startsWith('palettes ')).map(row => row.name)).toEqual(
      ['TrueType', 'PostScript (CFF)', 'PostScript (CFF2)', 'OpenType SVG for Adobe', 'UFO', 'Glyphs 3', 'WOFF'])
    expect(menu().some(row => row.name.includes('SVG'))).toBe(false)
    expect(menu().some(row => row.shortcut?.includes('color'))).toBe(false)
    expect(menu(true, undefined, true, true).filter(row => row.shortcut?.startsWith('gray ')).map(row => row.name)).toEqual(['BDF', 'YAFF'])
  })

  it('opens PNG settings and saves BMFont directly from Image', async () => {
    const images = menu(false).filter(row => row.group === 'Image')
    expect(images.map(row => row.name)).toEqual(['Raw Bitmap', 'PNG...', 'BMFont'])
    images[1].select()
    expect(close).toHaveBeenCalledOnce()
    expect(openDialog).toHaveBeenCalledWith('png')
    expect(saveAs).not.toHaveBeenCalled()
    await images[2].select()
    expect(saveAs).toHaveBeenCalledWith('bmfont', '.fnt + .png')
  })

  it('opens Source Code from Text without recording a save', () => {
    const rows = menu()
    const textual = rows.filter(row => row.group === 'Text')
    expect(textual.map(row => row.name)).toEqual(['BDF', 'Draw', 'YAFF', 'Source Code...'])
    expect(rows[rows.indexOf(textual[3]) + 1].group).toBe('Outline')
    textual[3].select()
    expect(close).toHaveBeenCalledOnce()
    expect(openDialog).toHaveBeenCalledWith('source')
    expect(saveAs).not.toHaveBeenCalled()
  })

  it('keeps outline formats distinct even when they share an extension', async () => {
    const formats = menu().filter(row => row.group === 'Outline')
    for (const row of formats) await row.select()
    expect(saveAs.mock.calls).toEqual([
      ['ttf', '.ttf'], ['cff', '.otf'], ['cff2', '.otf'], ['ufo', '.ufoz'], ['glyphs', '.glyphs'],
      ['variableTtf', '.ttf'], ['variableCff2', '.otf'],
      ['woff', '.woff'], ['variableWoff', '.woff'],
    ])
  })

  it('shares one CP/M Plus writer across Amstrad and ZX Spectrum', async () => {
    expect(menu().filter(row => row.group === 'ZX Spectrum').at(-1)?.name).toBe('Amstrad CP/M Plus')
    const cpm = () => menu().filter(row => row.name === 'Amstrad CP/M Plus')
    expect(cpm().map(row => row.group)).toEqual(['Amstrad', 'ZX Spectrum'])
    for (const group of ['Amstrad', 'ZX Spectrum']) {
      await cpm().find(row => row.group === group)!.select()
      expect(saveAs).toHaveBeenLastCalledWith('com', '.com')
    }
  })

  it('duplicates only the open format above Image, independent of earlier saves', () => {
    menu(true, 'yaff')[0].select()
    const rows = menu(true, currentSaveFormat('Font.BDF', 'zx'))
    expect(rows[0]).toMatchObject({ name: 'BDF', group: '' })
    expect(rows[1].group).toBe('Image')
    expect(rows.filter(row => row.name === 'BDF').map(row => row.group)).toEqual(['', 'Text'])
    rows[0].select()
    expect(saveAs).toHaveBeenLastCalledWith('bdf', '.bdf')
    expect(menu(true, currentSaveFormat('untitled', 'zx'))[0].group).toBe('Image')
  })

  it('offers raw BIN at any size and limits both CH8 entries to 8x8', () => {
    const raw = menu(false).find(row => row.name === 'Raw Bitmap')!
    expect(raw.group).toBe('Image')
    raw.select()
    expect(saveAs).toHaveBeenLastCalledWith('bin', '.bin')
    const ch8 = menu(true, 'ch8').filter(row => row.name === 'ZX Spectrum Bitmap')
    expect(ch8.map(row => row.group)).toEqual(['', 'ZX Spectrum'])
    ch8[0].select()
    expect(saveAs).toHaveBeenLastCalledWith('ch8', '.ch8')
    expect(menu(false, 'ch8').some(row => row.name === 'ZX Spectrum Bitmap')).toBe(false)
    expect(menu(false, 'bin')[0]).toMatchObject({ name: 'Raw Bitmap', group: '' })
  })

  it('only offers C64 and MSX bitmaps for 8x8 fonts', () => {
    for (const key of ['c64rom', 'c64upper', 'c64mixed', 'msx', 'msxbsave'] as const)
      expect(menu(false, key).some(row => /^(C64 (Mixed|Uppercase|Character)|MSX )/.test(row.name))).toBe(false)
  })

  it.each([
    ['font.fnt', 'msx', undefined, 'msx'],
    ['font.alf', 'msx', 'MSX BSAVE', 'msxbsave'],
    ['font.msx', 'msx', 'MSX BSAVE', 'msxbsave'],
    ['font.alf', 'msx', 'MSX International', 'msx'],
    ['font.bin', 'c64', 'C64 Character ROM', 'c64rom'],
    ['font.64c', 'c64', undefined, 'c64mixed'],
    ['font.upper.64c', 'c64upper', undefined, 'c64upper'],
    ['font.fnt', 'atari', undefined, 'atari8'],
    ['font.fnt', 'atarist', undefined, 'fnt'],
    ['font.fnt', 'atarist', 'Atari 8-Bit', 'atari8'],
    ['font.fnt', 'atari', 'Atari ST GDOS', 'fnt'],
    ['font.fnt', 'iso8859_1', 'Windows FNT v3', 'windows'],
    ['font.fnt', 'win1252', 'BMFont', 'bmfont'],
    ['font.psfu', 'iso8859_1', 'PSF1', 'psf1'],
    ['font.psf', 'iso8859_1', 'PSF2', 'psf'],
    ['font.com (8×16)', 'cp437', undefined, 'ega'],
    ['font.com', 'cpm', undefined, 'com'],
    ['font.com', 'cp437', 'CP/M Plus', 'com'],
    ['font.com', 'cpm', 'EGA/VGA', 'ega'],
    ['font.com', 'cp437', 'PC Magazine TSR', undefined],
    ['font.com', 'cp437', 'Font Mania', undefined],
    ['font.com', 'cp437', 'VFONT', undefined],
    ['font.com', 'cp437', 'HP Palmtop FCL', undefined],
    ['font.dsk', 'zx', 'Amstrad CPC DSK', 'cpcdsk'],
    ['font.dsk', 'cpc', 'ZX Spectrum +3 DSK', 'dsk'],
    ['font.PRC', 'palmos', 'Fonts4OS5', 'prc'],
    ['font.2bpp', 'iso8859_1', undefined, 'gb'],
    ['font.chr', 'iso8859_1', undefined, 'nes'],
    ['font.chr', 'iso8859_1', 'Game Boy Tiles', 'gb'],
    ['game.nes', 'iso8859_1', 'NES Tiles', 'nes'],
  ])('selects the right writer for %s (%s, %s)', (name, charset, format, expected) => {
    expect(currentSaveFormat(name, charset, format)).toBe(expected)
  })
})
