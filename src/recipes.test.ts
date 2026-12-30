import { beforeEach, describe, expect, it } from 'vitest'
import { renderVariant, variantSuffix } from './createVariants'
import { cssColor } from './fontColor'
import { createFont } from './fontModel'
import { setPixel } from './fontOps'
import {
  type Recipe, BUILT_IN_RECIPES, EMPTY_RECIPE, addRecipes, deleteRecipe, describeImport, describeRecipe, execDeleteRecipe, loadRecipes, loadUnsavedRecipes,
  parseRecipeFile, recipeFile, recipeOptions, recipeSettings, rememberRecipe, saveRecipe,
} from './recipes'
import { parseWorkspaceFile } from './persistence'
import { type Step, STEP_LABELS, STEP_TYPES, newStep } from './variantSteps'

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
    expect(saveRecipe('wide', { ...bold, antialias: 70 })).toHaveLength(2)
    expect(loadRecipes()[1]).toMatchObject({ name: 'wide', antialias: 70 })
    expect(deleteRecipe('wide').map(r => r.name)).toEqual(['Best'])
    expect(loadRecipes()).toHaveLength(1)
  })

  it('can load every built-in recipe after saving it, and each changes a font', () => {
    for (const recipe of BUILT_IN_RECIPES) {
      expect(recipe.expand, recipe.name).toBe(true)
      saveRecipe('Copy', recipe)
      expect(recipeSettings(loadRecipes()[0])).toEqual(recipeSettings(recipe))
      const options = recipeOptions(fontA(), recipe)
      expect(variantSuffix(fontA(), options)).not.toBe('')
      expect(renderVariant(fontA(), options, [33]).glyphs[0].px.some(p => p > 0)).toBe(true)
    }
  })

  it('makes room for the shadow of Fighter inside the cell', () => {
    const font = createFont(new Uint8Array(96 * 8), 'base.ch8', 32, 8, 8)
    // Against the right edge, where a shadow would need another column
    for (let x = 2; x < 8; x++) for (let y = 0; y < 7; y++) setPixel(font, 33, x, y, true)
    const { width, height, glyphs: [{ px }] } = renderVariant(font, recipeOptions(font, BUILT_IN_RECIPES.find(r => r.name === 'Fighter')!), [33])
    expect([width, height]).toEqual([8, 8])
    expect(px.filter(p => p > 0)).toHaveLength(6 * 7 + 6 + 6)
  })

  it('draws the cover letter that Chrome is from', () => {
    const cover = ['..111s..', '.22s22s.', '33sss33s', '44s..44s', '5555555s', '66sss66s', '77s..77s', 'sss..sss']
    const colors = ['2a7bae', '44a8ce', '83c6db', 'ffffff', 'dd6034', 'e78a3e', 'ebac52']
    const font = createFont(new Uint8Array(96 * 8), 'base.ch8', 32, 8, 8)
    cover.forEach((row, y) => [...row].forEach((c, x) => { if (/\d/.test(c)) setPixel(font, 33, x, y, true) }))
    font.baseline.value = font.capHeight.value = 7
    const { width, palette, glyphs: [{ px }] } = renderVariant(font, recipeOptions(font, BUILT_IN_RECIPES.find(r => r.name === 'Chrome')!), [33])
    const names = Array.from(px, p => p ? cssColor(palette![p].rgba).slice(1, 7) : '')
      .map(hex => hex === '' ? '.' : hex === '222222' ? 's' : String(colors.indexOf(hex) + 1)).join('')
    expect(names.match(new RegExp(`.{${width}}`, 'g'))).toEqual(cover)
  })

  it('leaves out damaged recipes and refuses to save one', () => {
    localStorage.setItem(KEY, '{')
    expect(loadRecipes()).toEqual([])
    const good = { ...bold, name: 'Good' }
    const stop = { color: '#ff0000', at: 0 }
    localStorage.setItem(KEY, JSON.stringify([
      null, good, { ...good, name: '' }, { ...good, steps: [null] }, { ...good, steps: [{ type: 'spin' }] },
      { ...good, steps: [{ type: 'weight', x: 99, y: 0 }] }, { ...good, spacing: 'wide' }, { ...good, width: 0 }, { ...good, antialias: 101 },
      { ...good, steps: [{ type: 'outline', keep: true, color: 'red' }] },
      ...[{ stops: [stop] }, { stops: [stop, null] }, { stops: [stop, { ...stop, at: 101 }] }, { angle: 360 }, { dither: 3 }]
        .map(bad => ({ ...good, steps: [{ ...newStep('gradient'), ...bad }] })),
    ]))
    expect(loadRecipes()).toEqual([good])
    expect(() => saveRecipe('', bold)).toThrow()
    expect(() => saveRecipe('Bad', { ...bold, steps: [{ type: 'weight', x: 0.1, y: 0 }] })).toThrow()
  })

  it('reads recipes from when anti-aliasing was on or off', () => {
    localStorage.setItem(KEY, JSON.stringify([{ ...bold, name: 'A', antialias: true }, { ...bold, name: 'B', antialias: false }]))
    expect(loadRecipes().map(r => r.antialias)).toEqual([50, 0])
  })

  it('reads shadows from when they were only solid or not, and as the same recipe', () => {
    const recipe = (step: object) => ({ ...EMPTY_RECIPE, name: 'S', steps: [step] }) as Recipe
    for (const [solid, style] of [[true, 'solid'], [false, 'copy']]) {
      localStorage.setItem(KEY, JSON.stringify([recipe({ type: 'shadow', x: 1, y: 2, solid, color: null, hidden: true })]))
      const now = recipe({ type: 'shadow', x: 1, y: 2, style, color: null, hidden: true })
      expect(JSON.stringify(loadRecipes())).toBe(JSON.stringify([now]))
      expect(addRecipes([now])).toEqual({ added: [], known: 1 })
    }
    localStorage.setItem(KEY, JSON.stringify([recipe({ type: 'shadow', x: 1, y: 2, style: 'long', color: null })]))
    expect(loadRecipes()).toEqual([])
  })

  it('can load every kind of step after saving it, but no inner step that is too deep', () => {
    expect([...STEP_TYPES].sort()).toEqual(Object.keys(STEP_LABELS).sort())
    const steps = STEP_TYPES.map(newStep)
    saveRecipe('All', { ...EMPTY_RECIPE, steps })
    expect(loadRecipes()[0].steps).toEqual(steps)
    expect(() => saveRecipe('Deep', { ...EMPTY_RECIPE, steps: [{ ...newStep('highlight'), x: 5 } as Step] })).toThrow()
  })

  it('keeps translucent colors', () => {
    saveRecipe('Glass', { ...EMPTY_RECIPE, steps: [{ type: 'outline', keep: true, color: '#ff000080' }] })
    expect(loadRecipes()[0].steps[0]).toMatchObject({ color: '#ff000080' })
  })

  describe('recent', () => {
    const weight = (x: number, name = '') => ({ ...EMPTY_RECIPE, name, steps: [{ type: 'weight' as const, x: x / 4, y: 0 }] })
    const recent = () => loadUnsavedRecipes().map(r => [r.name, r.steps[0].type === 'weight' && r.steps[0].x * 4])

    it('remembers the last 8 used, each once, without saving them', () => {
      for (let x = 1; x <= 9; x++) rememberRecipe(weight(x), '')
      rememberRecipe(weight(3), 'Thick')
      expect(recent()).toEqual([['Thick', 3], ['', 9], ['', 8], ['', 7], ['', 6], ['', 5], ['', 4], ['', 2]])
      expect(loadRecipes()).toEqual([])
    })

    it('leaves out saved and built-in ones, which take no place in the list', () => {
      for (let x = 1; x <= 8; x++) rememberRecipe(weight(x), '')
      saveRecipe('Mine', weight(20))
      rememberRecipe(weight(20), 'Mine')
      rememberRecipe(BUILT_IN_RECIPES[0], BUILT_IN_RECIPES[0].name)
      expect(recent()).toHaveLength(8)
      saveRecipe('Eight', weight(8))
      expect(recent()[0]).toEqual(['', 7])
    })

    it('drops the name of one that was changed and saved again', () => {
      rememberRecipe(weight(1), 'Mine')
      rememberRecipe(weight(2), 'Deleted')
      saveRecipe('Mine', weight(3))
      expect(recent()).toEqual([['Deleted', 2], ['', 1]])
    })
  })

  it('can undo and redo deleting one', () => {
    const font = fontA()
    const thick = (x: number) => ({ ...EMPTY_RECIPE, steps: [{ type: 'weight' as const, x, y: 0 }] })
    const names = () => loadRecipes().map(r => r.name)
    saveRecipe('Keep', thick(1))
    saveRecipe('Gone', thick(2))
    const before = loadRecipes()
    execDeleteRecipe(font, 'Gone')
    expect(names()).toEqual(['Keep'])
    expect(font.undoHistory.next('undo')).toMatchObject({ name: 'Delete recipe “Gone”', onRecipes: true })
    font.undoHistory.undo()
    expect(loadRecipes()).toEqual(before)
    font.undoHistory.redo()
    expect(names()).toEqual(['Keep'])
    // Also one that is built in as well
    saveRecipe('Inkwell', thick(4))
    execDeleteRecipe(font, 'Inkwell')
    font.undoHistory.undo()
    expect(names()).toEqual(['Inkwell', 'Keep'])
    deleteRecipe('Inkwell')
    font.undoHistory.clear()
    saveRecipe('Gone', thick(2))
    execDeleteRecipe(font, 'Gone')
    // Another one has the name by now, so both are kept
    saveRecipe('Gone', thick(3))
    font.undoHistory.undo()
    expect(names()).toEqual(['Gone', 'Gone 2', 'Keep'])
    font.undoHistory.redo()
    expect(names()).toEqual(['Gone', 'Keep'])
    expect(loadRecipes()).toContainEqual({ ...thick(3), name: 'Gone' })
  })

  it('leaves independently saved or edited recipes alone on redo', () => {
    const f = fontA()
    saveRecipe('Mine', bold)
    execDeleteRecipe(f, 'Mine')
    saveRecipe('Mine', bold)
    f.undoHistory.undo()
    f.undoHistory.redo()
    expect(loadRecipes()).toEqual([{ ...bold, name: 'Mine' }])

    execDeleteRecipe(f, 'Mine')
    saveRecipe('Mine', EMPTY_RECIPE)
    f.undoHistory.undo()
    saveRecipe('Mine 2', EMPTY_RECIPE)
    f.undoHistory.redo()
    expect(loadRecipes().map(r => r.name)).toEqual(['Mine', 'Mine 2'])
  })

  it('describes a recipe without a name', () => {
    expect(describeRecipe({
      ...EMPTY_RECIPE, spacing: 'monospace', antialias: 30, steps: [
        { type: 'weight', x: 1, y: 0, hidden: true }, newStep('gradient'), { type: 'shadow', x: 1, y: 1, style: 'copy', color: '#000000' },
      ],
    })).toEqual({
      label: 'Gradient Fill, Drop Shadow, Monospace, Anti-alias 30%',
      details: 'Gradient Fill: Letter, 180°, 8 bands\nDrop Shadow: +1 × +1 px\nMonospace\nAnti-alias 30%',
    })
  })

  it('fits its spacing and weight to the font', () => {
    const font = fontA()
    expect(recipeOptions(font, { ...bold, spacing: 'monospace', width: 5 }).spacing).toEqual({ mode: 'monospace', width: 5, align: 'center' })
    expect(recipeOptions(font, { ...bold, spacing: 'proportional' }).spacing).toEqual({ mode: 'proportional' })
    font.spacing.value = 'proportional'
    expect(recipeOptions(font, { ...bold, spacing: 'proportional' }).spacing).toBeUndefined()
    expect(recipeOptions(font, { ...bold, spacing: 'monospace' }).spacing).toEqual({ mode: 'monospace', width: 8, align: 'center' })
    // Quarter pixels need translucent ones
    const quarter = { ...bold, steps: [{ type: 'weight' as const, x: 0.25, y: 0 }] }
    expect(variantSuffix(font, recipeOptions(font, quarter))).toBe('')
    expect(variantSuffix(font, recipeOptions(font, { ...quarter, antialias: 50 }))).toBe('bold-color-smooth')
  })
})

describe('recipe files', () => {
  beforeEach(() => localStorage.clear())
  const named = (name: string, x = 1) => ({ ...EMPTY_RECIPE, name, steps: [{ type: 'weight' as const, x, y: 0 }] })

  it('brings every recipe back after a round trip', () => {
    const all = { ...EMPTY_RECIPE, name: 'All', antialias: 70, steps: STEP_TYPES.map(newStep) }
    const file = parseRecipeFile(recipeFile([named('Wide'), all]))
    expect(file).toEqual({ recipes: [named('Wide'), all], unreadable: 0 })
    expect(addRecipes(file.recipes)).toEqual({ added: [{ name: 'Wide', from: 'Wide' }, { name: 'All', from: 'All' }], known: 0 })
    expect(loadRecipes()).toEqual([all, named('Wide')])
  })

  it('never replaces a recipe, and adds each only once', () => {
    saveRecipe('Wide', named('Wide'))
    const recipes = [named('Wide'), named('wide', 2), named('Fighter', 3)]
    expect(addRecipes(recipes)).toEqual({ added: [{ name: 'wide 2', from: 'wide' }, { name: 'Fighter 2', from: 'Fighter' }], known: 1 })
    expect(addRecipes(recipes)).toEqual({ added: [], known: 3 })
    expect(loadRecipes()).toEqual([named('Fighter 2', 3), named('Wide'), named('wide 2', 2)])
  })

  it('keeps a numbered name within the longest that can be saved', () => {
    const name = 'x'.repeat(48)
    saveRecipe(name, named(name))
    expect(addRecipes([named(name, 2)]).added[0].name).toBe('x'.repeat(46) + ' 2')
    expect(loadRecipes()).toHaveLength(2)
  })

  it('counts recipes it cannot read, and refuses other files', () => {
    expect(parseRecipeFile(JSON.stringify({ app: 'ch8ter-recipes', version: 1, recipes: [named('A'), { name: 'B' }, null] })))
      .toEqual({ recipes: [named('A')], unreadable: 2 })
    for (const other of ['', 'null', '[]', '{"hello":1}']) expect(() => parseRecipeFile(other)).toThrow('not a Ch8ter recipe file')
    expect(() => parseRecipeFile(recipeFile([]))).toThrow('no recipes')
    expect(() => parseRecipeFile('{"app":"ch8ter-recipes","version":2,"recipes":[]}')).toThrow('newer version')
  })

  it('is not taken for a workspace, which would close every font', () => {
    expect(() => parseWorkspaceFile(recipeFile([named('A')]))).toThrow('Not a Ch8ter workspace file')
  })

  it('says what an import did', () => {
    expect(describeImport({ added: [{ name: 'A', from: 'A' }, { name: 'B 2', from: 'B' }], known: 1 }, 2)).toBe([
      'Added “A”, “B 2”.', 'A number was added where you already had a different recipe of that name.',
      'You already had 1 of them.', '2 recipes could not be read.',
    ].join('\n'))
    expect(describeImport({ added: [], known: 3 }, 0)).toBe('Nothing new was added.\nYou already had 3 of them.')
  })
})
