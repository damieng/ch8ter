import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const saved = (key: string) => JSON.parse(localStorage.getItem(key)!)
const savedNames = () => saved('ch8ter-fonts').map((f: { fileName: string }) => f.fileName)
const realSetItem = localStorage.setItem

type Listener = (e: { key?: string | null }) => void
let listeners: [type: string, listener: Listener][] = []
/** Keys written since the tabs were last told, as browsers tell them later. */
let written: string[] = []

/** Tell every tab about the writes, and about the ones they answer with. */
function deliver() {
  for (let rounds = 0; written.length > 0; rounds++) {
    // Tabs that keep correcting each other would never stop
    if (rounds > 5) throw new Error('The tabs do not settle')
    const keys = written
    written = []
    for (const key of keys) for (const [type, listener] of listeners) if (type === 'storage') listener({ key })
  }
}

function settle() {
  deliver()
  vi.runAllTimers()
  deliver()
}

async function openTab() {
  vi.resetModules()
  const from = listeners.length
  const store = await import('./store')
  const history = await import('./undoHistory')
  const ops = await import('./fontOps')
  const { clearCh8terStorage } = await import('./persistence')
  const own = listeners.slice(from)
  settle()
  return {
    ...store, ...history, ...ops, clearCh8terStorage,
    names: () => store.fonts.value.map(f => f.fileName.value),
    focus: () => { for (const [type, listener] of own) if (type === 'focus') listener({}) },
  }
}
type Tab = Awaited<ReturnType<typeof openTab>>

/** Two tabs with the same font of four glyphs. The second one was opened last. */
async function twoTabs() {
  const a = await openTab()
  a.openFont(new Uint8Array(32).fill(0x18), 'shared.ch8', 32, 8, 8)
  settle()
  return { a, b: await openTab() }
}

function paint(tab: Tab, glyph: number, x: number, font = tab.fonts.value[0]) {
  tab.beginPaintStroke(font, glyph)
  tab.setPixel(font, glyph, x, 0, true)
  tab.commitPaintStroke(font)
}
const row = (tab: Tab, glyph: number) => tab.fonts.value[0].fontData.value[glyph * 8]

beforeEach(() => {
  localStorage.clear()
  listeners = []
  written = []
  vi.useFakeTimers()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.stubGlobal('addEventListener', (type: string, listener: Listener) => { listeners.push([type, listener]) })
  localStorage.setItem = (key, value) => {
    // As in browsers, writing what is there already tells nobody
    if (localStorage.getItem(key) !== value) written.push(key)
    realSetItem(key, value)
  }
})
afterEach(() => {
  localStorage.setItem = realSetItem
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('several tabs open', () => {
  it('shows an edit in the other tab, in the same font instance', async () => {
    const { a, b } = await twoTabs()
    const font = b.fonts.value[0]
    expect(font.id).toBe(a.fonts.value[0].id)
    paint(a, 1, 0)
    a.fonts.value[0].fileName.value = 'renamed.ch8'
    settle()
    expect(b.fonts.value[0]).toBe(font)
    expect(row(b, 1)).toBe(0x98)
    expect(b.names()).toEqual(['renamed.ch8'])
    expect(font.dirty.value).toBe(true)
  })

  it('keeps edits made in turn in both tabs', async () => {
    const { a, b } = await twoTabs()
    paint(a, 0, 0)
    settle()
    paint(b, 1, 0)
    settle()
    paint(a, 2, 0)
    settle()
    for (const tab of [a, b]) expect([0, 1, 2, 3].map(i => row(tab, i))).toEqual([0x98, 0x98, 0x98, 0x18])
    expect((await openTab()).fonts.value[0].fontData.value).toEqual(a.fonts.value[0].fontData.value)
  })

  it('opens and closes fonts and containers in both', async () => {
    const { a, b } = await twoTabs()
    const id = b.createContainerId()
    b.addContainer({ id, fileName: 'set.fon', format: 'FON', meta: null, fonts: [] })
    b.openFont(new Uint8Array(8), 'b.ch8', 32, 8, 8, { sourceContainerId: id })
    settle()
    expect(a.names()).toEqual(['shared.ch8', 'b.ch8'])
    expect(a.containers.value.map(c => c.id)).toEqual([id])

    a.containers.value = a.containers.value.map(c => ({ ...c, meta: { properties: { Name: 'x' } } }))
    settle()
    expect(b.containers.value[0].meta?.properties.Name).toBe('x')

    a.updateWindowLayout(`container-${id}`, { x: 1 })
    b.removeContainer(id)
    settle()
    expect(a.names()).toEqual(['shared.ch8'])
    expect(a.containers.value).toEqual([])
    expect(a.windowLayouts.value[`container-${id}`]).toBeUndefined()
    a.removeFont(a.fonts.value[0].id)
    settle()
    expect(b.names()).toEqual([])
    expect(b.activeFontId.value).toBe('')
  })

  it('closes a container in the tab that opened it, and one from an older save', async () => {
    localStorage.setItem('ch8ter-containers', JSON.stringify([{ id: 'container-1', fileName: 'old.fon', format: 'FON', meta: null, fonts: [] }]))
    const { a, b } = await twoTabs()
    a.addContainer({ id: a.createContainerId(), fileName: 'new.fon', format: 'FON', meta: null, fonts: [] })
    settle()
    expect(b.containers.value.map(c => c.fileName)).toEqual(['old.fon', 'new.fon'])
    for (const c of b.containers.value) b.removeContainer(c.id)
    settle()
    expect(a.containers.value).toEqual([])
    expect(saved('ch8ter-containers')).toEqual([])
  })

  it('merges changes that cross, whichever way they arrive', async () => {
    const { a, b } = await twoTabs()
    a.openFont(new Uint8Array(8), 'other.ch8', 32, 8, 8)
    settle()
    // Neither tab has been told of the other's change when it saves its own
    const before = localStorage.getItem('ch8ter-fonts')!
    a.openFont(new Uint8Array(8), 'a.ch8', 32, 8, 8)
    paint(a, 0, 0)
    a.removeFont(a.fonts.value[1].id)
    const closed = localStorage.getItem('ch8ter-closed')!
    realSetItem('ch8ter-fonts', before)
    realSetItem('ch8ter-closed', '{}')
    b.openFont(new Uint8Array(8), 'b.ch8', 32, 8, 8)
    expect(closed).not.toBe('{}')
    settle()
    expect(a.names().sort()).toEqual(['a.ch8', 'b.ch8', 'shared.ch8'])
    expect(b.names().sort()).toEqual(a.names().sort())
    expect(savedNames().sort()).toEqual(a.names().sort())
    expect(row(b, 0)).toBe(0x98)
  })

  it('catches up before saving when it was not told of a change', async () => {
    const { a, b } = await twoTabs()
    a.openFont(new Uint8Array(8), 'new.ch8', 32, 8, 8)
    b.fonts.value[0].fileName.value = 'renamed.ch8'
    expect(b.names()).toEqual(['renamed.ch8', 'new.ch8'])
    expect(savedNames()).toEqual(['renamed.ch8', 'new.ch8'])
  })

  it('resets shared fonts and containers before the resetting tab reloads', async () => {
    const { a, b } = await twoTabs()
    a.addContainer({ id: a.createContainerId(), fileName: 'set.fon', format: 'FON', meta: null, fonts: [] })
    settle()
    expect(b.containers.value).toHaveLength(1)
    b.clearCh8terStorage()
    b.removeAllFontsAndContainers()
    // The reload cancels deferred writes. Only the synchronous ones reach the other tab.
    vi.clearAllTimers()
    deliver()
    expect(a.names()).toEqual([])
    expect(a.containers.value).toEqual([])
    a.openFont(new Uint8Array(8), 'fresh.ch8', 32, 8, 8)
    settle()
    expect(savedNames()).toEqual(['fresh.ch8'])
    expect(saved('ch8ter-containers')).toEqual([])
  })

  it('keeps the work when storage is cleared from outside', async () => {
    const { a, b } = await twoTabs()
    localStorage.clear()
    written.push('ch8ter-fonts')
    settle()
    expect(a.names()).toEqual(['shared.ch8'])
    paint(b, 0, 0)
    settle()
    expect(savedNames()).toEqual(['shared.ch8'])
  })

  it('replaces the work in both when importing a workspace, also one with containers closed before', async () => {
    const { a, b } = await twoTabs()
    const id = a.createContainerId()
    a.addContainer({ id, fileName: 'set.fon', format: 'FON', meta: null, fonts: [] })
    settle()
    const json = a.exportWorkspace()
    a.removeContainer(id)
    settle()
    b.importWorkspace(json)
    settle()
    for (const tab of [a, b]) {
      expect(tab.names()).toEqual(['shared.ch8'])
      expect(tab.containers.value.map(c => c.id)).toEqual([id])
    }
    b.removeContainer(id)
    settle()
    expect(a.containers.value).toEqual([])
  })

  it('ignores a list from a version that does not keep tabs in step', async () => {
    const { a, b } = await twoTabs()
    localStorage.setItem('ch8ter-fonts', JSON.stringify([{ id: 'font-1', fileName: 'old.ch8', startChar: 32, fontData: btoa('12345678') }]))
    settle()
    expect(a.names()).toEqual(['shared.ch8'])
    expect(b.names()).toEqual(['shared.ch8'])
    expect(savedNames()).toEqual(['shared.ch8'])
  })
})

describe('undo with several tabs open', () => {
  it('undoes another tab\'s edits as one step, then its own', async () => {
    const { a, b } = await twoTabs()
    const font = a.fonts.value[0]
    paint(a, 0, 0)
    settle()
    paint(b, 1, 0)
    settle()
    paint(b, 2, 0)
    settle()
    expect(font.undoHistory.list().map(e => e.name)).toEqual(['Changes from another tab', 'Paint'])

    a.undo(font)
    settle()
    for (const tab of [a, b]) expect([0, 1, 2].map(i => row(tab, i))).toEqual([0x98, 0x18, 0x18])
    a.undo(font)
    settle()
    expect(row(b, 0)).toBe(0x18)
    expect(font.dirty.value).toBe(false)
    a.redo(font)
    a.redo(font)
    settle()
    for (const tab of [a, b]) expect([0, 1, 2].map(i => row(tab, i))).toEqual([0x98, 0x98, 0x98])
  })

  it('is not disturbed by drawing over the other tab\'s edit', async () => {
    const { a, b } = await twoTabs()
    const font = a.fonts.value[0]
    paint(b, 0, 0)
    settle()
    paint(a, 0, 1)
    a.undo(font)
    a.undo(font)
    a.redo(font)
    expect(row(a, 0)).toBe(0x98)
  })

  it('undoes a change of size, and adds no step for saving to a file', async () => {
    const { a, b } = await twoTabs()
    const font = a.fonts.value[0]
    b.resizeFont(b.fonts.value[0], 16, 16, 'left', 'top')
    settle()
    expect([font.glyphWidth.value, a.glyphCount(font)]).toEqual([16, 4])
    b.saveFont(b.fonts.value[0])
    settle()
    expect(font.dirty.value).toBe(false)
    expect(font.undoHistory.list()).toHaveLength(1)
    a.undo(font)
    settle()
    expect(b.fonts.value[0].glyphHeight.value).toBe(8)
    expect(font.dirty.value).toBe(true)
  })
})

describe('windows with several tabs open', () => {
  it('leaves the other tab\'s editors closed', async () => {
    const { a, b } = await twoTabs()
    a.focus()
    a.openGlyphEditor(a.fonts.value[0])
    paint(a, 0, 0)
    settle()
    expect(b.fonts.value[0].editorOpen.value).toBe(false)
    expect(saved('ch8ter-fonts')[0].editorOpen).toBe(true)
  })

  it('saves the layout of the tab used last', async () => {
    const { a, b } = await twoTabs()
    b.updateWindowLayout('ch8ter', { x: 20 })
    a.updateWindowLayout('ch8ter', { x: 10 })
    settle()
    expect(saved('ch8ter-layout').windows.ch8ter.x).toBe(20)
    a.focus()
    settle()
    expect(saved('ch8ter-layout').windows.ch8ter.x).toBe(10)
    expect(b.windowLayouts.value.ch8ter.x).toBe(20)
  })

  it('keeps the selection on its glyph when the other tab removes glyphs', async () => {
    const { a, b } = await twoTabs()
    const font = a.fonts.value[0]
    font.lastClickedGlyph.value = 3
    font.selectedGlyphs.value = new Set([1, 3])
    b.fonts.value[0].fontData.value = b.fonts.value[0].fontData.value.slice(0, 16)
    settle()
    expect(font.lastClickedGlyph.value).toBe(0)
    expect([...font.selectedGlyphs.value]).toEqual([1])
  })
})
