import { beforeEach, describe, expect, it } from 'vitest'
import { renderVariant, variantSuffix } from './createVariants'
import { createFont } from './fontModel'
import { setPixel } from './fontOps'
import {
  BUILT_IN_RECIPES, EMPTY_RECIPE, deleteRecipe, loadRecipes, recipeOptions, recipeSettings, saveRecipe,
} from './recipes'

const KEY = 'ch8ter-recipes'
const bold = { ...EMPTY_RECIPE, steps: [{ type: 'weight' as const, x: 1, y: 0 }] }

function fontA() {
  const font = createFont(new Uint8Array(96 * 8), 'base.ch8', 32, 8, 8)
  for (let y = 1; y < 7; y++) setPixel(font, 33, 3, y, true)
  return font
}

describe('recipes', () => {
  beforeEach(() => localStorage.clear())

  it('saves, replaces and deletes by name', () => {
    saveRecipe(' Wide ', bold)
    saveRecipe('Best', EMPTY_RECIPE)
    expect(loadRecipes().map(r => r.name)).toEqual(['Best', 'Wide'])
    expect(recipeSettings(loadRecipes()[1])).toEqual(bold)
    expect(saveRecipe('wide', { ...bold, antialias: true })).toHaveLength(2)
    expect(loadRecipes()[1]).toMatchObject({ name: 'wide', antialias: true })
    expect(deleteRecipe('wide').map(r => r.name)).toEqual(['Best'])
    expect(loadRecipes()).toHaveLength(1)
  })

  it('can load every built-in recipe after saving it, and each changes a font', () => {
    for (const recipe of BUILT_IN_RECIPES) {
      saveRecipe('Copy', recipe)
      expect(recipeSettings(loadRecipes()[0])).toEqual(recipeSettings(recipe))
      const options = recipeOptions(fontA(), recipe)
      expect(variantSuffix(fontA(), options)).not.toBe('')
      expect(renderVariant(fontA(), options, [33]).glyphs[0].px.some(p => p > 0)).toBe(true)
    }
  })

  it('leaves out damaged recipes and refuses to save one', () => {
    localStorage.setItem(KEY, '{')
    expect(loadRecipes()).toEqual([])
    const good = { ...bold, name: 'Good' }
    localStorage.setItem(KEY, JSON.stringify([
      null, good, { ...good, name: '' }, { ...good, steps: [null] }, { ...good, steps: [{ type: 'spin' }] },
      { ...good, steps: [{ type: 'weight', x: 99, y: 0 }] }, { ...good, spacing: 'wide' }, { ...good, width: 0 },
      { ...good, steps: [{ type: 'outline', keep: true, color: 'red' }] },
    ]))
    expect(loadRecipes()).toEqual([good])
    expect(() => saveRecipe('', bold)).toThrow()
    expect(() => saveRecipe('Bad', { ...bold, steps: [{ type: 'weight', x: 0.1, y: 0 }] })).toThrow()
  })

  it('fits its spacing and weight to the font', () => {
    const font = fontA()
    expect(recipeOptions(font, { ...bold, spacing: 'monospace', width: 5 }).spacing).toBeUndefined()
    expect(recipeOptions(font, { ...bold, spacing: 'proportional' }).spacing).toEqual({ mode: 'proportional' })
    font.spacing.value = 'proportional'
    expect(recipeOptions(font, { ...bold, spacing: 'monospace' }).spacing).toEqual({ mode: 'monospace', width: 8, align: 'center' })
    // Quarter pixels need translucent ones
    const quarter = { ...bold, steps: [{ type: 'weight' as const, x: 0.25, y: 0 }] }
    expect(variantSuffix(font, recipeOptions(font, quarter))).toBe('')
    expect(variantSuffix(font, recipeOptions(font, { ...quarter, antialias: true }))).toBe('bold-color-smooth')
  })
})
