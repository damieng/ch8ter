import { toChildArray, isValidElement, type ComponentProps } from 'preact'
import { describe, it, expect, vi } from 'vitest'
import { ContainerSaveMenu } from './components/SaveMenu'
import { MenuItem } from './components/Controls'
import { containerFormats, saveContainerFile, type ContainerFormat } from './containerSave'
import { describeOpenedFile } from './openFile'
import type { ContainerFont, FontContainer } from './store'

function entry(ink: number, height = 8, startChar = 32, count = 96): ContainerFont {
  const fontData = new Uint8Array(count * height)
  fontData[0] = ink
  fontData[fontData.length - 1] = ink
  return {
    label: 'Duplicate', width: 8, height, startChar, fontData, numChars: count,
    codepage: 437, deviceName: '', deviceType: 1, baseline: height - 2,
  }
}

function collection(...fonts: ContainerFont[]): FontContainer {
  return { id: 'test', fileName: 'archive.dsk', format: 'Amstrad CPC DSK', meta: null, fonts }
}

function reload(key: ContainerFormat, container: FontContainer) {
  const bytes = saveContainerFile(key, container)
  const ext = key === 'cpcdsk' ? 'dsk' : key === 'geos' ? 'cvt' : key
  const result = describeOpenedFile('out.' + ext, bytes.buffer as ArrayBuffer)
  if (result.kind !== 'container') throw new Error(JSON.stringify(result))
  return result.descriptor.fonts
}

describe('container downloads', () => {
  it('lists only collection writers, prioritizes the source, and closes on selection', () => {
    const container = collection(entry(1), entry(2))
    const close = vi.fn()
    const saveAs = vi.fn()
    const menu = ContainerSaveMenu({ container, close, saveAs })
    const children = toChildArray(menu.props.children)
    for (const child of children) {
      if (!isValidElement(child)) throw new Error('Expected a menu item')
      expect(child.type).toBe(MenuItem)
      const props = child.props as ComponentProps<typeof MenuItem>
      props.onSelect()
    }
    expect(saveAs.mock.calls[0]).toEqual(['cpcdsk', '.dsk'])
    expect(saveAs.mock.calls).toContainEqual(['dsk', '.dsk'])
    expect(saveAs.mock.calls.map(([key]) => key).sort()).toEqual(['cpcdsk', 'cpi', 'dsk', 'fon', 'mgt', 'os2', 'prc', 'ssd', 'tap'])
    expect(close).toHaveBeenCalledTimes(children.length)
  })

  it.each(['fon', 'cpi', 'prc', 'ssd', 'mgt', 'dsk', 'cpcdsk', 'tap'] as const)(
    'reopens every bitmap from %s even with duplicate names', key => {
      const c = collection(entry(0x41), entry(0x82))
      const fonts = reload(key, c)
      expect(fonts).toHaveLength(2)
      for (const [i, font] of fonts.entries()) {
        const start = (32 - font.startChar) * 8
        expect(font.fontData.slice(start, start + 96 * 8)).toEqual(c.fonts[i].fontData)
      }
    },
  )

  it('uses the full sparse bitmap and keeps GEOS sizes separate', () => {
    const c = collection(entry(0x20), entry(0x40, 12))
    c.fonts[0].numChars = 2
    expect(containerFormats(c)).toEqual(['fon', 'os2', 'cpi', 'prc', 'geos'])
    const fonts = reload('geos', c)
    expect(fonts.map(f => f.label)).toEqual(['8 pt', '12 pt'])
    expect(fonts.map(f => f.fontData)).toEqual(c.fonts.map(f => f.fontData))
    expect(() => saveContainerFile('dsk', c)).toThrow(/all the fonts/)
  })

  it('offers each DSK only when its allocation blocks fit the collection', () => {
    const fonts = Array.from({ length: 64 }, () => entry(255, 8, 0, 256))
    for (const font of fonts) font.fontData.fill(255)
    expect(containerFormats(collection(...fonts))).not.toContain('dsk')
    expect(containerFormats(collection(...fonts))).not.toContain('cpcdsk')

    // +3 can fit 57 three-block payloads after its reserved track and directory.
    expect(containerFormats(collection(...fonts.slice(0, 58)))).not.toContain('dsk')
    expect(reload('dsk', collection(...fonts.slice(0, 57)))).toHaveLength(57)
    // CPC stores a BASIC listing, which takes more blocks than the binary payload.
    expect(containerFormats(collection(...fonts.slice(0, 14)))).not.toContain('cpcdsk')
    expect(reload('cpcdsk', collection(...fonts.slice(0, 13)))).toHaveLength(13)
  })

  it('groups CPI sizes by device and code page', () => {
    const c = collection(entry(1), entry(2, 14), { ...entry(3), codepage: 850, deviceName: 'VGA' })
    const fonts = reload('cpi', c)
    expect(fonts.map(f => [f.codepage, f.deviceName, f.height])).toEqual([
      [437, 'EGA', 8], [437, 'EGA', 14], [850, 'VGA', 8],
    ])
  })

  it('keeps every MGT sector chain intact across data and directory tracks', () => {
    const c = collection(...Array.from({ length: 22 }, (_, i) => entry(i + 1, 8, 0, 256)))
    expect(reload('mgt', c).map(f => f.fontData[0])).toEqual(c.fonts.map(f => f.fontData[0]))
    expect(containerFormats(c)).not.toContain('ssd')
    expect(containerFormats(c)).not.toContain('prc')
  })

  it('does not offer containers that would drop an out-of-range font or overflow a code page', () => {
    expect(containerFormats(collection(entry(1), entry(2, 8, 200)))).toEqual(['os2'])
    expect(containerFormats(collection(entry(1, 140, 0, 256), entry(2, 130, 0, 256)))).not.toContain('cpi')
  })
})
