import { describe, it, expect, beforeEach } from 'vitest'
import {
  windowLayouts, updateWindowLayout, minimizeWindow, restoreWindow,
  createFont, openGlyphEditor, openNewGlyphEditor, storedFocusedId, ICON_W, fontHasVisibleWindow,
  openPreview, previews, storedPreviews, fonts,
} from './store'

describe('minimized windows', () => {
  beforeEach(() => { windowLayouts.value = {} })

  it('minimize keeps the window geometry and gives it an icon position', () => {
    updateWindowLayout('grid-a', { x: 10, y: 20, w: 300, h: 200 })
    storedFocusedId.value = 'grid-a'
    minimizeWindow('grid-a')
    const r = windowLayouts.value['grid-a']
    expect(r).toMatchObject({ x: 10, y: 20, w: 300, h: 200, minimized: true })
    expect(r.iconX).toBeTypeOf('number')
    expect(r.iconY).toBeTypeOf('number')
    expect(storedFocusedId.value).not.toBe('grid-a')
  })

  it('places further icons in free slots rather than on top of each other', () => {
    updateWindowLayout('a', { x: 0, y: 0, w: 1, h: 1 })
    updateWindowLayout('b', { x: 0, y: 0, w: 1, h: 1 })
    minimizeWindow('a')
    minimizeWindow('b')
    const a = windowLayouts.value['a']
    const b = windowLayouts.value['b']
    expect(b.iconY).toBe(a.iconY)
    expect(b.iconX! - a.iconX!).toBeGreaterThanOrEqual(ICON_W)
  })

  it('does not stack a restored icon back onto a slot another icon has since taken', () => {
    updateWindowLayout('a', { x: 0, y: 0, w: 1, h: 1 })
    updateWindowLayout('b', { x: 0, y: 0, w: 1, h: 1 })
    minimizeWindow('a')
    restoreWindow('a')
    minimizeWindow('b') // takes the slot a used to have
    minimizeWindow('a')
    const a = windowLayouts.value['a']
    const b = windowLayouts.value['b']
    const overlap = Math.abs(a.iconX! - b.iconX!) < ICON_W && Math.abs(a.iconY! - b.iconY!) < 76
    expect(overlap).toBe(false)
  })

  it('remembers where the icon was dragged to across minimize cycles', () => {
    updateWindowLayout('a', { x: 0, y: 0, w: 1, h: 1 })
    minimizeWindow('a')
    updateWindowLayout('a', { iconX: 400, iconY: 300 })
    restoreWindow('a')
    expect(windowLayouts.value['a'].minimized).toBe(false)
    minimizeWindow('a')
    expect(windowLayouts.value['a']).toMatchObject({ iconX: 400, iconY: 300, minimized: true })
  })

  it('restoreWindow does not create a layout for an unknown window', () => {
    restoreWindow('nope')
    expect(windowLayouts.value['nope']).toBeUndefined()
  })

  it('a new tracking editor does not inherit the previous editor minimized state or icon', () => {
    const font = createFont()
    openGlyphEditor(font)
    updateWindowLayout(font.trackerId.value, { x: 10, y: 20, w: 380, h: 440 })
    minimizeWindow(font.trackerId.value) // an open but minimized tracker
    const oldId = font.trackerId.value
    openNewGlyphEditor(font, 2, true)
    const fresh = windowLayouts.value[font.trackerId.value]
    expect(font.trackerId.value).not.toBe(oldId)
    expect(fresh.minimized).toBeUndefined()
    expect(fresh.iconX).toBeUndefined()
    expect(fresh).toMatchObject({ x: 40, y: 50, w: 380, h: 440 })
  })

  it('opening the glyph editor restores a minimized tracking editor', () => {
    const font = createFont()
    updateWindowLayout(font.trackerId.value, { x: 5, y: 5, w: 380, h: 440 })
    minimizeWindow(font.trackerId.value)
    openGlyphEditor(font)
    expect(windowLayouts.value[font.trackerId.value].minimized).toBe(false)
  })
})

describe('fontHasVisibleWindow', () => {
  beforeEach(() => { windowLayouts.value = {} })

  it('is false only once the grid and every editor are minimized', () => {
    const font = createFont()
    updateWindowLayout(`grid-${font.id}`, { x: 0, y: 0, w: 1, h: 1 })
    expect(fontHasVisibleWindow(font)).toBe(true)
    minimizeWindow(`grid-${font.id}`)
    expect(fontHasVisibleWindow(font)).toBe(false)

    // An open, un-minimized tracking editor keeps the font visible
    font.editorOpen.value = true
    expect(fontHasVisibleWindow(font)).toBe(true)
    updateWindowLayout(font.trackerId.value, { x: 0, y: 0, w: 1, h: 1 })
    minimizeWindow(font.trackerId.value)
    expect(fontHasVisibleWindow(font)).toBe(false)

    // ...and so does a pinned one
    font.pinnedEditors.value = [{ id: 'editor-pinned', glyph: 1 }]
    expect(fontHasVisibleWindow(font)).toBe(true)
  })
})

describe('minimizing a font takes its child windows with it', () => {
  beforeEach(() => { windowLayouts.value = {}; previews.value = []; storedPreviews.value = []; fonts.value = [] })

  const rect = { x: 0, y: 0, w: 300, h: 200 }

  // Child windows are found through the open fonts list
  function openFont() {
    const font = createFont()
    fonts.value = [...fonts.value, font]
    return font
  }

  function setup() {
    const font = openFont()
    const gridId = `grid-${font.id}`
    font.editorOpen.value = true
    font.pinnedEditors.value = [{ id: `editor-${font.id}-1`, glyph: 3 }]
    updateWindowLayout(gridId, rect)
    updateWindowLayout(font.trackerId.value, rect)
    updateWindowLayout(`editor-${font.id}-1`, rect)
    return { font, gridId, trackerId: font.trackerId.value, pinnedId: `editor-${font.id}-1` }
  }

  it('hides the tracking and pinned editors without giving them icons', () => {
    const { gridId, trackerId, pinnedId } = setup()
    minimizeWindow(gridId)
    for (const id of [trackerId, pinnedId]) {
      expect(windowLayouts.value[id]).toMatchObject({ minimized: true, hiddenWithParent: true })
      expect(windowLayouts.value[id].iconX).toBeUndefined()
    }
  })

  it('restoring the grid restores them again', () => {
    const { gridId, trackerId, pinnedId } = setup()
    minimizeWindow(gridId)
    restoreWindow(gridId)
    for (const id of [gridId, trackerId, pinnedId]) {
      expect(windowLayouts.value[id].minimized).toBe(false)
      expect(windowLayouts.value[id].hiddenWithParent).toBeUndefined()
    }
  })

  it('leaves an editor the user minimized themselves minimized on restore', () => {
    const { gridId, trackerId, pinnedId } = setup()
    minimizeWindow(pinnedId)
    minimizeWindow(gridId)
    expect(windowLayouts.value[pinnedId].hiddenWithParent).toBeUndefined()
    restoreWindow(gridId)
    expect(windowLayouts.value[trackerId].minimized).toBe(false)
    expect(windowLayouts.value[pinnedId].minimized).toBe(true)
  })

  it('also covers previews showing the font, but not other fonts', () => {
    const { font, gridId } = setup()
    const other = openFont()
    openPreview(font.id)
    openPreview(other.id)
    const [mine, theirs] = previews.value.map(p => p.id)
    updateWindowLayout(mine, rect)
    updateWindowLayout(theirs, rect)
    updateWindowLayout(`grid-${other.id}`, rect)
    minimizeWindow(gridId)
    expect(windowLayouts.value[mine]).toMatchObject({ minimized: true, hiddenWithParent: true })
    expect(windowLayouts.value[theirs].minimized).toBeUndefined()
    restoreWindow(gridId)
    expect(windowLayouts.value[mine].minimized).toBe(false)
  })

  it('does not cascade from a minimized editor to the grid', () => {
    const { gridId, trackerId } = setup()
    minimizeWindow(trackerId)
    expect(windowLayouts.value[gridId].minimized).toBeUndefined()
  })

  it('does not flag a closed editor, so reopening it later is not hidden', () => {
    const { font, gridId, trackerId } = setup()
    font.editorOpen.value = false
    minimizeWindow(gridId)
    expect(windowLayouts.value[trackerId].minimized).toBeUndefined()
  })
})
