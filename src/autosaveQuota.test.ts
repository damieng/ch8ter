import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

// Browsers cap localStorage at about 5 million characters for a whole site. A
// single 16×16 CJK font can take most of that.
const realSetItem = localStorage.setItem

/** Allow `limit` characters over all keys. A rejected write keeps the old value, as in browsers. */
function limitStorage(limit: number) {
  localStorage.setItem = (key, value) => {
    let used = value.length
    for (let i = 0; i < localStorage.length; i++) {
      const other = localStorage.key(i)!
      if (other !== key) used += localStorage.getItem(other)!.length
    }
    if (used > limit) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
    realSetItem(key, value)
  }
}

const savedNames = () => JSON.parse(localStorage.getItem('ch8ter-fonts')!).map((f: { fileName: string }) => f.fileName)

describe('autosave with full browser storage', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.resetModules()
    vi.useFakeTimers()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    localStorage.setItem = realSetItem
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  const open = (store: typeof import('./store'), name: string, glyphs: number) =>
    store.openFont(new Uint8Array(glyphs * 8).fill(1), name, 0, 8, 8)

  it('opens a font that is too large to save', async () => {
    const store = await import('./store')
    open(store, 'small.ch8', 96)
    limitStorage(20_000)
    const big = open(store, 'big.ch8', 4096)
    expect(store.fonts.value.map(f => f.fileName.value)).toEqual(['small.ch8', 'big.ch8'])
    expect(store.activeFontId.value).toBe(big.id)
    expect(savedNames()).toEqual(['small.ch8'])
  })

  it('saves again once the fonts fit', async () => {
    const store = await import('./store')
    limitStorage(20_000)
    const small = open(store, 'small.ch8', 96)
    open(store, 'big.ch8', 4096)
    store.fonts.value = [small]
    small.fileName.value = 'renamed.ch8'
    expect(savedNames()).toEqual(['renamed.ch8'])
  })

  it('warns once each time autosave stops working', async () => {
    const store = await import('./store')
    const { autosaveWarning } = await import('./persistence')
    const small = open(store, 'small.ch8', 96)
    vi.runAllTimers()
    expect(autosaveWarning.value).toBe(false)

    limitStorage(20_000)
    open(store, 'big.ch8', 4096)
    expect(autosaveWarning.value).toBe(true)
    // Dismissed: later failures stay quiet, and so do other keys that still save
    autosaveWarning.value = false
    small.fileName.value = 'renamed.ch8'
    vi.runAllTimers()
    expect(autosaveWarning.value).toBe(false)
    expect(console.warn).toHaveBeenCalledTimes(1)

    store.fonts.value = [small]
    open(store, 'big again.ch8', 4096)
    expect(autosaveWarning.value).toBe(true)
    // The warning goes away by itself once everything fits
    store.fonts.value = [small]
    expect(autosaveWarning.value).toBe(false)
  })

  it('imports a workspace that is too large to save', async () => {
    const store = await import('./store')
    open(store, 'big.ch8', 4096)
    const json = store.exportWorkspace()
    store.fonts.value = []
    limitStorage(20_000)
    store.importWorkspace(json)
    expect(store.fonts.value.map(f => f.fileName.value)).toEqual(['big.ch8'])
    expect(store.activeFontId.value).toBe(store.fonts.value[0].id)
  })

  it('opens a workspace whose recipes do not fit, and says so', async () => {
    const store = await import('./store')
    const { EMPTY_RECIPE, saveRecipe } = await import('./recipes')
    saveRecipe('Mine', EMPTY_RECIPE)
    open(store, 'small.ch8', 96)
    const json = store.exportWorkspace()
    localStorage.clear()
    limitStorage(0)
    expect(store.importWorkspace(json)).toBe(false)
    expect(store.fonts.value.some(f => f.fileName.value === 'small.ch8')).toBe(true)
  })

  it('starts when nothing can be saved', async () => {
    limitStorage(0)
    const store = await import('./store')
    expect(store.fonts.value).toHaveLength(1)
    expect(() => vi.runAllTimers()).not.toThrow()
    expect((await import('./persistence')).autosaveWarning.value).toBe(true)
  })

  /** How often the fonts were written, or tried to be, while something ran. */
  function fontSaves(run: () => void) {
    const before = localStorage.setItem
    let count = 0
    localStorage.setItem = (key, value) => {
      if (key === 'ch8ter-fonts') count++
      before.call(localStorage, key, value)
    }
    try {
      run()
      vi.runAllTimers()
    } finally {
      localStorage.setItem = before
    }
    return count
  }

  it('saves once for a restyled copy, with or without room for it', async () => {
    const store = await import('./store')
    const { createVariant } = await import('./createVariants')
    const font = open(store, 'small.ch8', 96)
    vi.runAllTimers()
    const restyle = () => { createVariant(font, { steps: [{ type: 'weight', x: 1, y: 0 }] }) }
    expect(fontSaves(restyle)).toBe(1)
    expect(savedNames()).toHaveLength(2)
    limitStorage(1000)
    expect(fontSaves(restyle)).toBe(1)
  })

  it('does not try large fonts again for a write that makes no room', async () => {
    const store = await import('./store')
    limitStorage(20_000)
    open(store, 'big.ch8', 4096)
    vi.runAllTimers()
    expect(fontSaves(() => store.updateWindowLayout('grid-1', { x: 1, y: 2, w: 300, h: 400 }))).toBe(0)
    expect(localStorage.getItem('ch8ter-layout')).toContain('grid-1')
  })

  const container = (numChars: number) => [{
    id: 'container-1', fileName: 'big.fon', format: 'FON', meta: null,
    fonts: [{
      label: 'big', codepage: 437, deviceName: '', deviceType: 1, startChar: 0,
      width: 8, height: 8, numChars, fontData: new Uint8Array(numChars * 8),
    }],
  }]

  it('saves the fonts when closing a container makes room for them', async () => {
    const store = await import('./store')
    const { autosaveWarning } = await import('./persistence')
    limitStorage(20_000)
    store.containers.value = container(1500) // 16,000 characters
    vi.runAllTimers()
    open(store, 'medium.ch8', 1024) // 11,000 characters
    expect(autosaveWarning.value).toBe(true)
    expect(savedNames()).not.toContain('medium.ch8')

    store.containers.value = []
    vi.runAllTimers()
    expect(savedNames()).toEqual(['medium.ch8'])
    expect(autosaveWarning.value).toBe(false)
  })

  it('survives containers that are too large', async () => {
    const store = await import('./store')
    vi.runAllTimers()
    limitStorage(20_000)
    store.containers.value = container(4096)
    expect(() => vi.runAllTimers()).not.toThrow()
    expect(localStorage.getItem('ch8ter-containers')).toBe('[]')
  })
})
