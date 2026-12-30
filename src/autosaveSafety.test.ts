import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const stored = (name: string, id = name) => ({
  id, fileName: name, startChar: 32, glyphWidth: 8, glyphHeight: 8, fontData: btoa('\x18'.repeat(8)),
})
const saved = (key: string) => JSON.parse(localStorage.getItem(key)!)
const savedNames = () => saved('ch8ter-fonts').map((f: { fileName: string }) => f.fileName)

/** Load the app afresh, as another tab or a reload does. */
async function openTab() {
  vi.resetModules()
  const store = await import('./store')
  const persistence = await import('./persistence')
  return { ...store, ...persistence, names: () => store.fonts.value.map(f => f.fileName.value) }
}

beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('resets only Ch8ter storage on a shared origin', async () => {
  const tab = await openTab()
  tab.addContainer({ id: tab.createContainerId(), fileName: 'pending.fon', format: 'FON', meta: null, fonts: [] })
  localStorage.setItem('another-app', 'keep')
  localStorage.setItem('ch8ter-recipes', '[]')
  localStorage.setItem('ch8ter-fonts-damaged', '[]')
  localStorage.setItem('other-ch8ter-theme', 'keep')
  tab.clearCh8terStorage()
  vi.advanceTimersByTime(500)
  expect(localStorage.getItem('ch8ter-recipes')).toBeNull()
  expect(localStorage.getItem('ch8ter-fonts-damaged')).toBeNull()
  expect(localStorage.getItem('ch8ter-layout')).toBeNull()
  expect(savedNames()).toEqual([])
  expect(saved('ch8ter-containers')).toEqual([])
  expect(localStorage.getItem('another-app')).toBe('keep')
  expect(localStorage.getItem('other-ch8ter-theme')).toBe('keep')
})

describe('restoring damaged storage', () => {
  const damaged = { ...stored('bad.ch8', 'font-2'), fontData: '%%%' }

  it('keeps the fonts that can be read, and sets the others aside', async () => {
    localStorage.setItem('ch8ter-fonts', JSON.stringify([stored('a.ch8', 'font-1'), damaged, stored('c.ch8', 'font-3')]))
    localStorage.setItem('ch8ter-layout', JSON.stringify({
      windows: { 'grid-font-3': { x: 30, y: 31, w: 300, h: 200 } }, previews: [], focusedId: 'grid-font-3',
    }))
    const tab = await openTab()
    vi.runAllTimers()
    expect(tab.names()).toEqual(['a.ch8', 'c.ch8'])
    expect(savedNames()).toEqual(['a.ch8', 'c.ch8'])
    expect(saved('ch8ter-fonts-damaged')).toEqual([damaged])
    expect(tab.restoreWarning.value).toEqual(['bad.ch8'])
    // The window still follows its own font, past the one left out
    expect(tab.windowLayouts.value[`grid-${tab.fonts.value[1].id}`]).toMatchObject({ x: 30, y: 31 })
  })

  it('sets everything aside when the list itself cannot be read', async () => {
    localStorage.setItem('ch8ter-fonts', '[{"fileName":"a.ch8"')
    const tab = await openTab()
    expect(tab.names()).toEqual(['untitled.ch8'])
    expect(saved('ch8ter-fonts-damaged')).toBe('[{"fileName":"a.ch8"')
    expect(tab.restoreWarning.value).toEqual(['All fonts'])
  })

  it('keeps the containers that can be read', async () => {
    const container = (id: string, fontData: string) => ({
      id, fileName: `${id}.fon`, format: 'FON', meta: null,
      fonts: [{ label: 'x', codepage: 437, deviceName: '', deviceType: 1, startChar: 0, width: 8, height: 8, numChars: 1, fontData }],
    })
    localStorage.setItem('ch8ter-containers', JSON.stringify([container('container-1', '%%%'), container('container-2', btoa('12345678'))]))
    const tab = await openTab()
    vi.runAllTimers()
    expect(tab.containers.value.map(c => c.id)).toEqual(['container-2'])
    expect(saved('ch8ter-containers')).toHaveLength(1)
    expect(saved('ch8ter-containers-damaged')[0].id).toBe('container-1')
    expect(tab.restoreWarning.value).toEqual(['container-1.fon'])
  })

  it('says nothing when all is well', async () => {
    localStorage.setItem('ch8ter-fonts', JSON.stringify([stored('a.ch8')]))
    const tab = await openTab()
    expect(tab.restoreWarning.value).toEqual([])
    expect(localStorage.getItem('ch8ter-fonts-damaged')).toBeNull()
  })
})
