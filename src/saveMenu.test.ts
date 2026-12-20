import { isValidElement, toChildArray, type ComponentChildren, type ComponentProps } from 'preact'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MenuItem } from './components/Controls'
import { SaveMenu } from './components/SaveMenu'
import { SubMenu } from './components/SubMenu'

const saveAs = vi.fn<(format: string, extension: string) => boolean>(() => true)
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

  it('offers each writer once before the first save and preserves shared extensions', () => {
    const rows = menu()
    expect(rows).toHaveLength(21)
    expect(rows.find(row => row.name === 'Windows Font')?.group).toBe('DOS & Windows')
    expect(rows.find(row => row.name === 'ZX Spectrum FZX')?.group).toBe('ZX Spectrum')
    for (const row of rows) row.select()
    expect(new Set(saveAs.mock.calls.map(args => args[0])).size).toBe(21)
    for (const key of ['atari8', 'fnt', 'windows']) expect(saveAs).toHaveBeenCalledWith(key, '.fnt')
    for (const key of ['psf', 'psf1']) expect(saveAs).toHaveBeenCalledWith(key, '.psf')
    expect(close).toHaveBeenCalledTimes(21)
  })

  it('keeps the two latest distinct successful saves above the normal menu', () => {
    const select = (name: string) => menu().find(row => row.name === name)!.select()
    select('BDF')
    select('Atari ST')
    select('Windows Font')
    select('Atari ST')
    saveAs.mockReturnValueOnce(false)
    select('Draw')
    expect(menu().slice(0, 3).map(row => row.name)).toEqual(['Atari ST', 'Windows Font', 'Raw Bitmap'])
    menu()[0].select()
    expect(saveAs).toHaveBeenLastCalledWith('fnt', '.fnt')
  })

  it('hides raw bitmap saves in both places for larger glyphs', () => {
    menu()[0].select()
    expect(menu(false)).toHaveLength(20)
    expect(menu(false).some(row => row.name === 'Raw Bitmap')).toBe(false)
    expect(menu()).toHaveLength(22)
  })

  it('ignores damaged or obsolete history entries', () => {
    localStorage.setItem('ch8ter-recent-save-formats', '{')
    expect(menu()).toHaveLength(21)
    localStorage.setItem('ch8ter-recent-save-formats', '["constructor","removed","psf","psf"]')
    expect(menu()).toHaveLength(22)
    expect(menu()[0].name).toBe('Linux PSF2')
  })
})
