import { describe, it, expect, beforeEach } from 'vitest'
import {
  windowLayouts, updateWindowLayout, minimizeWindow, arrangeWindows, fonts,
  createFont, previews, storedPreviews, storedFocusedId,
} from './store'

describe('arrangeWindows', () => {
  beforeEach(() => { windowLayouts.value = {}; previews.value = []; storedPreviews.value = []; fonts.value = [] })

  function openFont() {
    const font = createFont()
    fonts.value = [...fonts.value, font]
    updateWindowLayout(`grid-${font.id}`, { x: 500, y: 400, w: 700, h: 600 })
    return font
  }

  it('cascades font windows, leaving the app pane where it is', () => {
    updateWindowLayout('ch8ter', { x: 16, y: 16, w: 0, h: 0 })
    const a = openFont()
    const b = openFont()
    arrangeWindows()
    const ga = windowLayouts.value[`grid-${a.id}`]
    const gb = windowLayouts.value[`grid-${b.id}`]
    expect(windowLayouts.value['ch8ter']).toMatchObject({ x: 16, y: 16 })
    expect(gb.x - ga.x).toBe(30)
    expect(gb.y - ga.y).toBe(30)
    expect(ga.y).toBeGreaterThan(16)
    // sizes are preserved
    expect(ga).toMatchObject({ w: 700, h: 600 })
  })

  it('skips minimized windows and focuses the last one placed', () => {
    const a = openFont()
    const b = openFont()
    minimizeWindow(`grid-${a.id}`)
    const before = { ...windowLayouts.value[`grid-${a.id}`] }
    arrangeWindows()
    expect(windowLayouts.value[`grid-${a.id}`]).toMatchObject({ x: before.x, y: before.y, minimized: true })
    expect(storedFocusedId.value).toBe(`grid-${b.id}`)
  })

  it('tile-vertical resizes windows into side-by-side columns', () => {
    const a = openFont()
    const b = openFont()
    arrangeWindows('tile-vertical')
    const ga = windowLayouts.value[`grid-${a.id}`]
    const gb = windowLayouts.value[`grid-${b.id}`]
    expect(ga.h).toBe(gb.h)
    expect(ga.y).toBe(gb.y)
    expect(gb.x).toBeGreaterThanOrEqual(ga.x + ga.w)
    expect(ga.w).not.toBe(700) // resized to the column width
  })

  it('tile leaves minimized windows alone', () => {
    const a = openFont()
    openFont()
    minimizeWindow(`grid-${a.id}`)
    const before = { ...windowLayouts.value[`grid-${a.id}`] }
    arrangeWindows('tile')
    expect(windowLayouts.value[`grid-${a.id}`]).toMatchObject({ x: before.x, y: before.y, w: before.w, h: before.h })
  })

  it('does nothing when there are no windows', () => {
    expect(() => arrangeWindows()).not.toThrow()
  })
})
