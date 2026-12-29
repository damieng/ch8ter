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

describe('autosave with two tabs open', () => {
  async function twoTabs() {
    localStorage.setItem('ch8ter-fonts', JSON.stringify([stored('shared.ch8')]))
    const older = await openTab()
    vi.runAllTimers()
    const newer = await openTab()
    vi.runAllTimers()
    return { older, newer }
  }

  it('does not let the older tab replace what the newer one saved', async () => {
    const { older, newer } = await twoTabs()
    newer.openFont(undefined, 'new work.ch8', 32, 8, 8)
    vi.runAllTimers()
    const layout = localStorage.getItem('ch8ter-layout')

    expect(older.otherTabWarning.value).toBe(false)
    older.fonts.value[0].fileName.value = 'renamed.ch8'
    older.updateWindowLayout('ch8ter', { x: 99 })
    older.containers.value = []
    vi.runAllTimers()
    expect(savedNames()).toEqual(['shared.ch8', 'new work.ch8'])
    expect(localStorage.getItem('ch8ter-layout')).toBe(layout)
    expect(older.otherTabWarning.value).toBe(true)
    expect(newer.otherTabWarning.value).toBe(false)
  })

  it('warns once, and keeps out of the way after the warning is dismissed', async () => {
    const { older } = await twoTabs()
    older.fonts.value[0].fileName.value = 'renamed.ch8'
    older.otherTabWarning.value = false
    older.fonts.value[0].fileName.value = 'renamed again.ch8'
    vi.runAllTimers()
    expect(older.otherTabWarning.value).toBe(false)
    expect(savedNames()).toEqual(['shared.ch8'])
  })

  it('hands autosave back when asked, and then warns the other tab', async () => {
    const { older, newer } = await twoTabs()
    older.fonts.value[0].fileName.value = 'renamed.ch8'
    older.updateWindowLayout('ch8ter', { x: 99 })
    vi.runAllTimers()
    older.takeOverAutosave()
    expect(older.otherTabWarning.value).toBe(false)
    expect(savedNames()).toEqual(['renamed.ch8'])
    expect(saved('ch8ter-layout').windows.ch8ter.x).toBe(99)

    newer.openFont(undefined, 'new work.ch8', 32, 8, 8)
    expect(savedNames()).toEqual(['renamed.ch8'])
    expect(newer.otherTabWarning.value).toBe(true)
  })

  it('lets a reloaded tab carry on from the other tab\'s work', async () => {
    const { newer } = await twoTabs()
    newer.openFont(undefined, 'new work.ch8', 32, 8, 8)
    const reloaded = await openTab()
    expect(reloaded.names()).toEqual(['shared.ch8', 'new work.ch8'])
    reloaded.fonts.value[0].fileName.value = 'renamed.ch8'
    expect(savedNames()).toEqual(['renamed.ch8', 'new work.ch8'])
  })
})
