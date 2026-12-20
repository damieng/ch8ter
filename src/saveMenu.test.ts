import { isValidElement, toChildArray, type ComponentChildren, type ComponentProps } from 'preact'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MenuItem } from './components/Controls'
import { SaveMenu } from './components/SaveMenu'
import { SubMenu } from './components/SubMenu'

const saveAs = vi.fn<(format: string, extension: string) => Promise<boolean>>(async () => true)
const close = vi.fn()

function menu(is8x8 = true) {
  const rows: { name: string; group: string; select: () => void }[] = []
  function collect(children: ComponentChildren, group: string) {
    for (const child of toChildArray(children)) {
      if (!isValidElement(child)) continue
      if (child.type === MenuItem) {
        const { children, onSelect } = child.props as ComponentProps<typeof MenuItem>
        rows.push({ name: String(children), group, select: onSelect })
      } else if (child.type === SubMenu) {
        const { children, label } = child.props as ComponentProps<typeof SubMenu>
        collect(children, label)
      } else {
        collect(child.props.children, group)
      }
    }
  }
  collect(SaveMenu({ is8x8, saveAs, close }), '')
  return rows
}

describe('Save As menu', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.clearAllMocks()
  })

  it('offers all writers and preserves shared extensions', async () => {
    const rows = menu()
    expect(rows.find(row => row.name === 'Windows Font')?.group).toBe('DOS & Windows')
    expect(rows.find(row => row.name === 'ZX Spectrum FZX')?.group).toBe('ZX Spectrum')
    for (const row of rows) await row.select()
    expect(new Set(saveAs.mock.calls.map(args => args[0])).size).toBe(30)
    for (const key of ['dsk', 'cpcdsk']) expect(saveAs).toHaveBeenCalledWith(key, '.dsk')
    for (const key of ['atari8', 'fnt', 'windows']) expect(saveAs).toHaveBeenCalledWith(key, '.fnt')
    for (const key of ['psf', 'psf1']) expect(saveAs).toHaveBeenCalledWith(key, '.psf')
    expect(close).toHaveBeenCalledTimes(rows.length)
  })

  it('groups BDF, Draw and YAFF under Textual directly before TrueType', () => {
    const rows = menu()
    const textual = rows.filter(row => row.group === 'Textual')
    expect(textual.map(row => row.name)).toEqual(['BDF', 'Draw', 'YAFF'])
    expect(rows[rows.indexOf(textual[2]) + 1].group).toBe('TrueType')
  })

  it('keeps the four TrueType choices distinct even when they share an extension', async () => {
    const formats = menu().filter(row => row.group === 'TrueType')
    for (const row of formats) await row.select()
    expect(saveAs.mock.calls).toEqual([
      ['ttf', '.ttf'], ['woff', '.woff'], ['variableTtf', '.ttf'], ['variableWoff', '.woff'],
    ])
    await formats[1].select()
    expect(menu().slice(0, 2).map(row => row.name)).toEqual(['WOFF', 'Variable WOFF'])
  })

  it('shares one CP/M Plus writer and recent entry across Amstrad and ZX Spectrum', async () => {
    const cpm = () => menu().filter(row => row.name === 'Amstrad CP/M Plus')
    expect(cpm().map(row => row.group)).toEqual(['Amstrad', 'ZX Spectrum'])
    for (const group of ['Amstrad', 'ZX Spectrum']) {
      await cpm().find(row => row.group === group)!.select()
      expect(saveAs).toHaveBeenLastCalledWith('com', '.com')
    }
    expect(cpm().map(row => row.group)).toEqual(['', 'Amstrad', 'ZX Spectrum'])
    expect(menu()[0].name).toBe('Amstrad CP/M Plus')
  })

  it('keeps the two latest distinct successful saves above the normal menu', async () => {
    const select = (name: string) => menu().find(row => row.name === name)!.select()
    await select('BDF')
    await select('Atari ST')
    await select('Windows Font')
    await select('Atari ST')
    saveAs.mockResolvedValueOnce(false)
    await select('Draw')
    expect(menu().slice(0, 3).map(row => row.name)).toEqual(['Atari ST', 'Windows Font', 'Raw Bitmap'])
    await menu()[0].select()
    expect(saveAs).toHaveBeenLastCalledWith('fnt', '.fnt')
  })

  it('hides raw bitmap saves in both places for larger glyphs', async () => {
    await menu()[0].select()
    const raw = (small: boolean) => menu(small).filter(row => row.name === 'Raw Bitmap')
    expect(raw(false)).toHaveLength(0)
    expect(raw(true)).toHaveLength(2)
  })

  it('ignores damaged or obsolete history entries', () => {
    const count = menu().length
    localStorage.setItem('ch8ter-recent-save-formats', '{')
    expect(menu()).toHaveLength(count)
    localStorage.setItem('ch8ter-recent-save-formats', '["constructor","removed","psf","psf"]')
    expect(menu()).toHaveLength(count + 1)
    expect(menu()[0].name).toBe('Linux PSF2')
  })
})
