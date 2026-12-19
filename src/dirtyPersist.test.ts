import { describe, it, expect, beforeEach, vi } from 'vitest'

describe('unsaved state survives restore', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.resetModules()
  })

  async function editedFont() {
    const store = await import('./store')
    const f = store.createFont(new Uint8Array(8 * 4), 'e.bin', 32, 8, 8)
    store.addFont(f)
    const edited = new Uint8Array(f.fontData.value)
    edited[0] = 0x80
    f.fontData.value = edited
    store.markDirty(f)
    return { store, f }
  }

  it('keeps the flag and the saved pixels across a reload', async () => {
    await editedFont()
    vi.resetModules()
    const { fonts, markDirty } = await import('./store')
    const g = fonts.value[0]
    expect(g.dirty.value).toBe(true)
    expect(g.savedSnapshot.value[0]).toBe(0)

    // Reverting the edit by hand makes it clean again
    g.fontData.value = new Uint8Array(g.savedSnapshot.value)
    markDirty(g)
    expect(g.dirty.value).toBe(false)
  })

  it('forgets the flag once the font is saved', async () => {
    const { store, f } = await editedFont()
    store.saveFont(f)
    vi.resetModules()
    const { fonts } = await import('./store')
    expect(fonts.value[0].dirty.value).toBe(false)
    expect(fonts.value[0].savedSnapshot.value[0]).toBe(0x80)
  })

  it('round-trips through a workspace file', async () => {
    const { store } = await editedFont()
    store.importWorkspace(store.exportWorkspace())
    const g = store.fonts.value[0]
    expect(g.dirty.value).toBe(true)
    expect(g.savedSnapshot.value[0]).toBe(0)
  })

  it('keeps a metadata-only change marked unsaved', async () => {
    const store = await import('./store')
    const f = store.createFont(new Uint8Array(8 * 4), 'e.bin', 32, 8, 8)
    store.addFont(f)
    store.setGlyphAdvance(f, 0, 5)
    vi.resetModules()
    const { fonts } = await import('./store')
    expect(fonts.value[0].dirty.value).toBe(true)
  })
})

describe('changes besides pixels stay marked through undo', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.resetModules()
  })

  async function setup() {
    const store = await import('./store')
    const history = await import('./undoHistory')
    const f = store.createFont(new Uint8Array(8 * 4), 'e.bin', 32, 8, 8)
    store.addFont(f)
    const drawAndUndo = () => {
      history.execPasteGlyph(f, 1, Array(f.glyphHeight.value).fill('*'.repeat(f.glyphWidth.value)).join('\n'))
      history.undo(f)
    }
    return { store, history, f, drawAndUndo }
  }

  it.each(['setGlyphAdvance', 'markPropertiesDirty'] as const)('%s', async (change) => {
    const { store, f, drawAndUndo } = await setup()
    if (change === 'setGlyphAdvance') store.setGlyphAdvance(f, 0, 5)
    else store.markPropertiesDirty(f)
    drawAndUndo()
    expect(f.dirty.value).toBe(true)
    store.saveFont(f)
    drawAndUndo()
    expect(f.dirty.value).toBe(false)
  })

  it('is clean again once an advance change is undone, also after a reload', async () => {
    const { history, f } = await setup()
    history.execSetAdvances(f, new Map([[0, 5]]))
    vi.resetModules()
    const reloaded = (await import('./store')).fonts.value[0]
    expect(reloaded.dirty.value).toBe(true)
    history.undo(f)
    expect(f.dirty.value).toBe(false)
  })

  it('stays marked when redoing a resize that leaves the bytes alone', async () => {
    const { store, history, f, drawAndUndo } = await setup()
    store.resizeFont(f, 6, 8, 'left', 'top')
    history.undo(f)
    expect(f.dirty.value).toBe(false)
    history.redo(f)
    drawAndUndo()
    expect(f.dirty.value).toBe(true)
  })

  it('stays marked after a codepage switch', async () => {
    const { store, f, history } = await setup()
    history.execPasteGlyph(f, 1, Array(8).fill('*'.repeat(8)).join('\n'))
    store.switchCharset(f, f.charset.value === 'zx' ? 'cpm' : 'zx')
    store.markDirty(f)
    expect(f.dirty.value).toBe(true)
  })
})

describe('closing unmodified fonts', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.resetModules()
  })

  it('closes clean fonts and their containers, keeping anything unsaved', async () => {
    const store = await import('./store')
    const make = (name: string, container?: string) => {
      const f = store.createFont(new Uint8Array(8), name, 32, 8, 8)
      f.sourceContainerId = container
      store.addFont(f)
      return f
    }
    for (const id of ['container-1', 'container-2']) {
      store.addContainer({ id, fileName: `${id}.lha`, format: 'LHA', meta: null, fonts: [] })
    }
    make('clean.bin')
    const dirty = make('dirty.bin')
    make('clean-child.bin', 'container-1')
    const dirtyChild = make('dirty-child.bin', 'container-2')
    make('sibling.bin', 'container-2')
    store.markPropertiesDirty(dirty)
    store.markPropertiesDirty(dirtyChild)

    store.removeUnmodified()

    expect(store.fonts.value.map(f => f.fileName.value)).toEqual(['dirty.bin', 'dirty-child.bin'])
    expect(store.containers.value.map(c => c.id)).toEqual(['container-2'])
    expect(store.fonts.value.map(f => f.id)).toContain(store.activeFontId.value)
  })
})
