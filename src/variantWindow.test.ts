import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  addFont, arrangeWindows, createFont, exportWorkspace, fonts, importWorkspace, minimizeWindow, openVariantWindow,
  removeAllFontsAndContainers, removeFont, restoreWindow, storedFocusedId, updateWindowLayout, variantWindowId, windowLayouts,
} from './store'
import { BUILT_IN_RECIPES, EMPTY_RECIPE } from './recipes'

const rect = { x: 10, y: 20, w: 860, h: 580 }
const fighter = BUILT_IN_RECIPES.find(r => r.name === 'Fighter')!

function openFont() {
  const font = createFont(new Uint8Array(32).fill(1), 'v.bin', 32, 8, 8)
  addFont(font)
  updateWindowLayout(`grid-${font.id}`, rect)
  openVariantWindow(font)
  updateWindowLayout(variantWindowId(font), rect)
  return font
}

describe('create variant window', () => {
  beforeEach(() => {
    removeAllFontsAndContainers()
    windowLayouts.value = {}
  })

  it('opens empty and in front, and keeps its settings when opened again', () => {
    const font = openFont()
    expect(font.variant.value).toEqual({ ...EMPTY_RECIPE, name: '' })
    font.variant.value = fighter
    storedFocusedId.value = ''
    openVariantWindow(font)
    expect(font.variant.value).toBe(fighter)
    expect(storedFocusedId.value).toBe(variantWindowId(font))
  })

  it('hides and returns with the window of its font', () => {
    const font = openFont()
    minimizeWindow(`grid-${font.id}`)
    expect(windowLayouts.value[variantWindowId(font)]).toMatchObject({ minimized: true, hiddenWithParent: true })
    restoreWindow(`grid-${font.id}`)
    expect(windowLayouts.value[variantWindowId(font)].minimized).toBe(false)
  })

  it('is arranged with the other windows while open, and forgotten with its font', () => {
    const font = openFont()
    arrangeWindows('cascade')
    expect(windowLayouts.value[variantWindowId(font)]).not.toMatchObject({ x: 10, y: 20 })
    removeFont(font.id)
    expect(windowLayouts.value[variantWindowId(font)]).toBeUndefined()
  })

  it('survives export and import with its settings', () => {
    const font = openFont()
    font.variant.value = fighter
    importWorkspace(exportWorkspace())
    const copy = fonts.value[0]
    expect(copy.id).not.toBe(font.id)
    expect(copy.variant.value).toEqual(fighter)
    expect(windowLayouts.value[variantWindowId(copy)]).toMatchObject(rect)
  })

  it('remembers which recipe it was before a change, for saving over it', () => {
    const font = openFont()
    const changed = { ...fighter, name: '', from: 'Fighter', antialias: 30 }
    font.variant.value = changed
    importWorkspace(exportWorkspace())
    expect(fonts.value[0].variant.value).toEqual(changed)
  })

  it('survives a reload, but stays closed when its settings are damaged', async () => {
    const stored = (variant: unknown) => ({
      id: 'font-7', fileName: 'r.bin', startChar: 32, glyphWidth: 8, glyphHeight: 8,
      fontData: btoa(String.fromCharCode(...new Uint8Array(32))), variant,
    })
    for (const [variant, expected] of [[fighter, fighter], [{ ...fighter, steps: [{ type: 'spin' }] }, null], [{ ...fighter, from: 1 }, null], [undefined, null]]) {
      vi.resetModules()
      localStorage.setItem('ch8ter-fonts', JSON.stringify([stored(variant)]))
      const fresh = await import('./store')
      expect(fresh.fonts.value[0].variant.value).toEqual(expected)
    }
  })
})
