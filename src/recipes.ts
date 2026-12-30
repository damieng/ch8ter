// Named sets of variant steps and settings, which suit any font.

import type { HorizontalAlign, VariantOptions } from './createVariants'
import type { FontInstance } from './fontModel'
import { EXACT } from './glyphRaster'
import type { UndoCommand } from './undoStack'
import { type Step, LIMITS, SHADOW_STYLES, STEP_LABELS, activeSteps, describeStep } from './variantSteps'

const storageKey = 'ch8ter-recipes'
const recentKey = 'ch8ter-recent-recipes'
export const MAX_RECENT = 8
const MAX_NAME = 48
export const MAX_RECIPE_STEPS = 32

export interface RecipeSettings {
  steps: Step[]
  /** Null keeps the spacing of the font. Monospace places every glyph in the cell again, even in a monospace font. */
  spacing: 'monospace' | 'proportional' | null
  /** Cell width for monospace. Null keeps the width of the font. */
  width: number | null
  align: HorizontalAlign
  /** Whether the result has color. Null decides by what the steps need. */
  color: boolean | null
  /** Strength from 0 for none to 100 for the softest edges. */
  antialias: number
  expand: boolean
}

export interface Recipe extends RecipeSettings {
  name: string
}

/** What a Restyle Font window holds. It only has a name while it is exactly that recipe. */
export interface OpenVariant extends Recipe {
  /** The recipe it was before it was changed. */
  from?: string
}

export const EMPTY_RECIPE: RecipeSettings = {
  steps: [], spacing: null, width: null, align: 'center', color: null, antialias: 0, expand: true,
}

export const BUILT_IN_RECIPES: Recipe[] = [
  {
    ...EMPTY_RECIPE, name: 'Arcade Title', steps: [
      { type: 'weight', x: 1, y: 0 },
      { type: 'gradient', part: 'letter', stops: [{ color: '#facc15', at: 0 }, { color: '#dc2626', at: 100 }], bands: 4, angle: 180, span: 'capitals' },
      { type: 'shine', x: -1, y: -1, inset: 1, size: 1, glow: 40, color: '#ffffff80' },
      { type: 'outline', keep: true, color: '#1e293b' },
      { type: 'shadow', x: 2, y: 2, style: 'solid', color: '#334155' },
    ],
  },
  {
    ...EMPTY_RECIPE, name: 'Racer', color: true, spacing: 'monospace', steps: [
      // The lap time of OutRun, where the top two rows are the same
      {
        type: 'gradient', part: 'letter', bands: 6, angle: 180, span: 'capitals', stops: [
          { color: '#a5f7c6', at: 0 }, { color: '#a5f7c6', at: 20 }, { color: '#95e7b6', at: 40 },
          { color: '#74d7a5', at: 60 }, { color: '#63c695', at: 80 }, { color: '#51b584', at: 100 },
        ],
      },
      { type: 'outline', keep: true, color: '#000000' },
    ],
  },
  {
    ...EMPTY_RECIPE, name: 'Fighter', color: true, spacing: 'monospace', steps: [
      // The score lettering of Street Fighter II
      {
        type: 'gradient', part: 'letter', bands: 6, angle: 135, span: 'capitals', stops: [
          { color: '#cc0022', at: 0 }, { color: '#dd4433', at: 20 }, { color: '#ee6644', at: 40 },
          { color: '#ff8855', at: 60 }, { color: '#ffaa66', at: 80 }, { color: '#ffcc77', at: 100 },
        ],
      },
      { type: 'shadow', x: 1, y: 1, style: 'solid', color: '#0044aa' },
    ],
  },
  {
    ...EMPTY_RECIPE, name: 'Chrome', color: true, spacing: 'monospace', steps: [
      // The letter on the cover of Arcade Game Typography: sky down to a white horizon, then the ground
      {
        type: 'gradient', part: 'letter', bands: 7, angle: 180, span: 'capitals', stops: [
          { color: '#2a7bae', at: 0 }, { color: '#44a8ce', at: 17 }, { color: '#83c6db', at: 33 }, { color: '#ffffff', at: 50 },
          { color: '#dd6034', at: 67 }, { color: '#e78a3e', at: 83 }, { color: '#ebac52', at: 100 },
        ],
      },
      { type: 'shadow', x: 1, y: 1, style: 'block', color: '#222222' },
    ],
  },
  {
    ...EMPTY_RECIPE, name: 'Starship', steps: [
      // The title of Life Force
      {
        type: 'gradient', part: 'letter', bands: 7, angle: 180, span: 'capitals', stops: [
          { color: '#00006b', at: 0 }, { color: '#000095', at: 17 }, { color: '#0049d7', at: 33 }, { color: '#407cef', at: 50 },
          { color: '#00b6ff', at: 67 }, { color: '#9ddfff', at: 83 }, { color: '#d7f7f7', at: 100 },
        ],
      },
      { type: 'outline', keep: true, color: '#858585' },
    ],
  },
  {
    ...EMPTY_RECIPE, name: 'Steel', steps: [
      // The stage names of Space Harrier, with light across the middle
      {
        type: 'gradient', part: 'letter', bands: 7, angle: 45, span: 'glyph', stops: [
          { color: '#8595a5', at: 0 }, { color: '#a5b6c6', at: 17 }, { color: '#c6d7e7', at: 33 }, { color: '#d7e7f7', at: 50 },
          { color: '#c6d7e7', at: 67 }, { color: '#a5b6c6', at: 83 }, { color: '#8595a5', at: 100 },
        ],
      },
      { type: 'outline', keep: true, color: '#000000' },
      { type: 'shadow', x: -1, y: 1, style: 'solid', color: '#000000' },
    ],
  },
  {
    ...EMPTY_RECIPE, name: 'Blue Steel', steps: [
      {
        type: 'gradient', part: 'letter', stops: [{ color: '#5ce9ee', at: 0 }, { color: '#477fac', at: 100 }],
        bands: 8, angle: 180, span: 'capitals',
      },
      { type: 'shadow', x: 1, y: 1, style: 'block', color: '#000000' },
      // The other way up, so that the edge stands out all the way down
      {
        type: 'gradient', part: 'shadow', stops: [{ color: '#5ce9ee', at: 0 }, { color: '#477fac', at: 100 }],
        bands: 8, angle: 0, span: 'capitals',
      },
    ],
  },
  {
    ...EMPTY_RECIPE, name: 'Goblin', steps: [
      // The title of Ghosts 'n Goblins, dithered where its white drips into the red
      {
        type: 'gradient', part: 'letter', bands: 4, angle: 180, span: 'capitals', dither: 2, stops: [
          { color: '#cdcdcd', at: 0 }, { color: '#cdcdcd', at: 34 }, { color: '#cd0000', at: 66 }, { color: '#cd0000', at: 100 },
        ],
      },
      { type: 'shadow', x: 1, y: 1, style: 'block', color: '#0054ac' },
    ],
  },
  {
    ...EMPTY_RECIPE, name: 'Neon Sign', steps: [
      { type: 'outline', keep: false, color: '#22d3ee' },
      { type: 'shadow', x: 1, y: 1, style: 'copy', color: '#7c3aed' },
    ],
  },
  {
    ...EMPTY_RECIPE, name: 'Inkwell', steps: [
      { type: 'outline', keep: true, color: '#000000' },
      { type: 'fill', part: 'letter', color: '#ffffff' },
      { type: 'shadow', x: 1, y: 1, style: 'block', color: '#000000' },
    ],
  },
  {
    ...EMPTY_RECIPE, name: 'Comic Book', steps: [
      { type: 'weight', x: 1, y: 0 },
      // Dithered like the dots of cheap printing
      { type: 'gradient', part: 'letter', stops: [{ color: '#fff200', at: 0 }, { color: '#ff7a00', at: 100 }], bands: 3, angle: 180, span: 'capitals', dither: 2 },
      { type: 'outline', keep: true, color: '#111111' },
      { type: 'shadow', x: 2, y: 2, style: 'block', color: '#e11d48' },
    ],
  },
  {
    ...EMPTY_RECIPE, name: 'Ember', steps: [
      { type: 'outline', keep: true, color: '#62615f' },
      { type: 'shadow', x: 1, y: 1, style: 'solid', color: '#aab5c3' },
      { type: 'gradient', part: 'letter', stops: [{ color: '#facc15', at: 0 }, { color: '#dc2626', at: 100 }], bands: 8, angle: 309, span: 'capitals', dither: 2 },
      { type: 'highlight', round: false, size: 1, x: -1, y: -1, color: '#ffffff80' },
    ],
  },
  {
    ...EMPTY_RECIPE, name: 'Bubblegum', steps: [
      { type: 'weight', x: 1, y: 0 },
      {
        type: 'gradient', part: 'letter', bands: 4, angle: 180, span: 'capitals', stops: [
          { color: '#ff9ad5', at: 0 }, { color: '#ff6fc0', at: 33 }, { color: '#f745a8', at: 67 }, { color: '#dd2c8f', at: 100 },
        ],
      },
      { type: 'shade', round: false, size: 1, x: 1, y: 1, color: '#a3126a80' },
      { type: 'shine', x: -1, y: -1, inset: 1, size: 1, glow: 50, color: '#ffffff' },
      { type: 'outline', keep: true, color: '#6b0f4a' },
      { type: 'shadow', x: 0, y: 1, style: 'solid', color: '#3d0629' },
    ],
  },
  {
    ...EMPTY_RECIPE, name: 'Slime', steps: [
      // Before the colors, so that no drip takes its color from the shine
      { type: 'drip', length: 4, width: 1, amount: 50, pattern: 1, color: null },
      {
        type: 'gradient', part: 'letter', bands: 4, angle: 180, span: 'capitals', stops: [
          { color: '#e5ff8a', at: 0 }, { color: '#b4f02c', at: 33 }, { color: '#7ccf12', at: 67 }, { color: '#4f9d0c', at: 100 },
        ],
      },
      { type: 'shine', x: -1, y: -1, inset: 1, size: 1, glow: 40, color: '#ffffff' },
      { type: 'outline', keep: true, color: '#1a2e05' },
    ],
  },
  {
    ...EMPTY_RECIPE, name: 'Candy Cane', steps: [
      {
        type: 'gradient', part: 'letter', bands: 7, angle: 135, span: 'glyph', stops: [
          { color: '#e11d2e', at: 0 }, { color: '#ffffff', at: 17 }, { color: '#e11d2e', at: 33 }, { color: '#ffffff', at: 50 },
          { color: '#e11d2e', at: 67 }, { color: '#ffffff', at: 83 }, { color: '#e11d2e', at: 100 },
        ],
      },
      { type: 'outline', keep: true, color: '#14532d' },
    ],
  },
  {
    ...EMPTY_RECIPE, name: 'Frost', steps: [
      {
        type: 'gradient', part: 'letter', bands: 4, angle: 180, span: 'capitals', stops: [
          { color: '#ffffff', at: 0 }, { color: '#d6f3ff', at: 33 }, { color: '#8fd3ff', at: 67 }, { color: '#4f9ff0', at: 100 },
        ],
      },
      { type: 'outline', keep: true, color: '#1b3f8f' },
      { type: 'shadow', x: 0, y: 1, style: 'solid', color: '#0f2557' },
    ],
  },
  {
    ...EMPTY_RECIPE, name: 'Sunset', steps: [
      {
        type: 'gradient', part: 'letter', bands: 5, angle: 180, span: 'capitals', dither: 2, stops: [
          { color: '#ffd166', at: 0 }, { color: '#ff7b54', at: 25 }, { color: '#ef476f', at: 50 }, { color: '#b5359c', at: 75 }, { color: '#8338ec', at: 100 },
        ],
      },
      { type: 'shadow', x: 1, y: 1, style: 'solid', color: '#2d1152' },
    ],
  },
]

export function recipeSettings({ steps, spacing, width, align, color, antialias, expand }: RecipeSettings): RecipeSettings {
  return { steps: steps.map(step => ({ ...step })), spacing, width, align, color, antialias, expand }
}

/** What a recipe means for one font. A proportional font that stays so keeps its advances. */
export function recipeOptions(font: FontInstance, recipe: RecipeSettings): VariantOptions {
  const { steps, spacing, width, align, color, antialias, expand } = recipe
  const fraction = antialias > 0 && color !== false
  return {
    // Part of a pixel can only be drawn as a translucent one
    steps: fraction ? steps : steps.map(step => step.type === 'weight'
      ? { ...step, x: Math.round(step.x), y: Math.round(step.y) } : step),
    antialias, expand,
    color: color ?? undefined,
    spacing: !spacing || (spacing === 'proportional' && font.spacing.value === spacing) ? undefined
      : spacing === 'proportional' ? { mode: spacing }
      : { mode: spacing, width: width ?? font.glyphWidth.value, align },
  }
}

const isIn = (n: unknown, { min, max }: { min: number; max: number }) => typeof n === 'number' && n >= min && n <= max
const isWhole = (n: unknown, limits: { min: number; max: number }) => Number.isInteger(n) && isIn(n, limits)
const isHex = (c: unknown) => typeof c === 'string' && /^#([0-9a-f]{6}|[0-9a-f]{8})$/i.test(c)
const isPart = (p: unknown) => p === 'letter' || p === 'outline' || p === 'shadow'
const isBool = (b: unknown) => typeof b === 'boolean'

function validStep(step: Step): boolean {
  if (!step || (step.hidden !== undefined && !isBool(step.hidden))) return false
  switch (step.type) {
    case 'weight': return [step.x, step.y].every(n => isIn(n, LIMITS.weight) && Number.isInteger(n * 4))
    case 'slant': return isIn(step.degrees, LIMITS.degrees)
    case 'drip': return isWhole(step.length, LIMITS.dripLength) && isWhole(step.width, LIMITS.dripWidth) &&
      isWhole(step.amount, LIMITS.amount) && isWhole(step.pattern, LIMITS.pattern) && (step.color === null || isHex(step.color))
    case 'outline': return isBool(step.keep) && (step.color === null || isHex(step.color))
    case 'shadow': return [step.x, step.y].every(n => isWhole(n, LIMITS.offset)) &&
      SHADOW_STYLES.includes(step.style) && (step.color === null || isHex(step.color))
    case 'highlight':
    case 'shade': return isBool(step.round) && isWhole(step.size, LIMITS.innerSize) &&
      [step.x, step.y].every(n => isWhole(n, LIMITS.inner)) && isHex(step.color)
    case 'shine': return [step.x, step.y].every(n => n === -1 || n === 1) && isWhole(step.inset, LIMITS.inset) &&
      isWhole(step.size, LIMITS.innerSize) && isWhole(step.glow, LIMITS.glow) && isHex(step.color)
    case 'fill': return isPart(step.part) && isHex(step.color)
    case 'gradient': return isPart(step.part) && ['capitals', 'glyph'].includes(step.span) &&
      isWhole(step.bands, LIMITS.bands) && isWhole(step.angle, LIMITS.angle) &&
      [undefined, 2, 4].includes(step.dither) &&
      Array.isArray(step.stops) && isIn(step.stops.length, LIMITS.stops) &&
      step.stops.every(stop => !!stop && isHex(stop.color) && isWhole(stop.at, LIMITS.at))
    default: return false
  }
}

/** Shadows used to be only solid or not. Keeps the order of the keys, so that recipes can be compared. */
const upgradeStep = (step: Step): Step => step?.type === 'shadow' && 'solid' in step
  ? Object.fromEntries(Object.entries(step).map(([key, value]) => key === 'solid' ? ['style', value ? 'solid' : 'copy'] : [key, value])) as unknown as Step
  : step

/** Reads recipes from before a setting had more choices. Anti-aliasing used to be only on or off. */
export const upgradeRecipe = (r: Recipe): Recipe => r && {
  ...r,
  ...typeof r.antialias === 'boolean' && { antialias: r.antialias ? EXACT : 0 },
  ...Array.isArray(r.steps) && { steps: r.steps.map(upgradeStep) },
}

const valid = (r: Recipe) => validSettings(r) && !!r.name.trim()

/** Whether a recipe can be used. Only a saved one needs a name. */
export function validSettings(r: Recipe): boolean {
  return !!r && typeof r.name === 'string' && r.name.length <= MAX_NAME &&
    Array.isArray(r.steps) && r.steps.length <= MAX_RECIPE_STEPS && r.steps.every(validStep) &&
    [null, 'monospace', 'proportional'].includes(r.spacing) &&
    (r.width === null || isWhole(r.width, { min: 1, max: 1024 })) &&
    ['left', 'center', 'right'].includes(r.align) &&
    (r.color === null || isBool(r.color)) && isWhole(r.antialias, LIMITS.antialias) && isBool(r.expand)
}

/** The recipes in a stored list, leaving out any that this version can't read. */
export const readRecipes = (list: unknown, accepts = valid): Recipe[] =>
  Array.isArray(list) ? list.map(upgradeRecipe).filter(accepts) : []

function load(key: string, accepts: (recipe: Recipe) => boolean): Recipe[] {
  try {
    return readRecipes(JSON.parse(localStorage.getItem(key) ?? '[]'), accepts)
  } catch {
    return []
  }
}

export const loadRecipes = () => load(storageKey, valid)

const contentOf = (recipe: RecipeSettings) => JSON.stringify(recipeSettings(recipe))

/** The last recipes that variants were created with and that are neither built in nor saved, newest first. Most have no name. */
export function loadUnsavedRecipes(): Recipe[] {
  const listed = [...BUILT_IN_RECIPES, ...loadRecipes()]
  const known = new Set(listed.map(contentOf))
  const names = new Set(listed.map(r => r.name.toLowerCase()))
  return load(recentKey, validSettings).filter(r => !known.has(contentOf(r))).slice(0, MAX_RECENT)
    // The name can be that of a recipe that has changed since
    .map(r => names.has(r.name.toLowerCase()) ? { ...r, name: '' } : r)
}

export function rememberRecipe(settings: RecipeSettings, name: string): void {
  const recipe: Recipe = { ...recipeSettings(settings), name }
  const content = contentOf(recipe)
  if ([...BUILT_IN_RECIPES, ...loadRecipes()].some(r => contentOf(r) === content)) return
  const others = loadUnsavedRecipes().filter(r => contentOf(r) !== content)
  try {
    localStorage.setItem(recentKey, JSON.stringify([recipe, ...others].slice(0, MAX_RECENT)))
  } catch {
    // Without storage there is only no list of recent ones
  }
}

/** Tells recipes without a name apart: what they do, in short and in full. */
export function describeRecipe({ steps, spacing, color, antialias }: RecipeSettings) {
  const active = activeSteps(steps)
  const settings = [
    spacing && spacing[0].toUpperCase() + spacing.slice(1), color === false && 'Mono', color && 'Color', antialias > 0 && `Anti-alias ${antialias}%`,
  ].filter(part => typeof part === 'string')
  return {
    label: [...active.map(step => STEP_LABELS[step.type]), ...settings].join(', '),
    details: [...active.map(step => `${STEP_LABELS[step.type]}: ${describeStep(step)}`), ...settings].join('\n'),
  }
}

function store(recipes: Recipe[]): Recipe[] {
  const sorted = [...recipes].sort((a, b) => a.name.localeCompare(b.name))
  localStorage.setItem(storageKey, JSON.stringify(sorted))
  return sorted
}

// Read again before editing so another tab's additions are not discarded.
export function saveRecipe(name: string, settings: RecipeSettings): Recipe[] {
  const recipe: Recipe = { ...recipeSettings(settings), name: name.trim() }
  if (!valid(recipe)) throw new Error('Check the recipe name and its steps.')
  const others = loadRecipes().filter(r => r.name.toLowerCase() !== recipe.name.toLowerCase())
  return store([...others, recipe])
}

export function deleteRecipe(name: string): Recipe[] {
  return store(loadRecipes().filter(r => r.name !== name))
}

/** Delete a saved recipe as a step in the undo history of the font it was deleted from. */
export function execDeleteRecipe(font: FontInstance, name: string): void {
  const deleted = loadRecipes().find(r => r.name === name)
  if (!deleted) return
  // Undo may restore under a numbered name, or add nothing if the same recipe already exists.
  let restoredName: string | undefined = name
  const isSame = (r: Recipe) => r.name === restoredName && contentOf(r) === contentOf(deleted)
  const cmd: UndoCommand = {
    name: `Delete recipe “${name}”`,
    onRecipes: true,
    // Not another one that was saved with the name since
    execute() {
      if (restoredName !== undefined) store(loadRecipes().filter(r => !isSame(r)))
    },
    undo() {
      const saved = loadRecipes()
      if (saved.some(r => r.name.toLowerCase() === name.toLowerCase())) {
        restoredName = addRecipes([deleted]).added[0]?.name
      } else {
        store([...saved, deleted])
        restoredName = name
      }
    },
  }
  cmd.execute()
  font.undoHistory.push(cmd)
}

// --- Recipe files ---

/** Not the marker of a workspace file, as importing one of those replaces every open font. */
const FILE_MARKER = 'ch8ter-recipes'

export function recipeFile(recipes: Recipe[]): string {
  return JSON.stringify({ app: FILE_MARKER, version: 1, recipes }, null, 2)
}

/** The recipes in a recipe or workspace file, and how many of them can't be read. */
export function parseRecipeFile(json: string): { recipes: Recipe[]; unreadable: number } {
  let file
  try {
    file = JSON.parse(json)
  } catch {
    // Reported below, as any other file without recipes
  }
  if (file?.app !== FILE_MARKER && file?.app !== 'ch8ter') throw new Error('This is not a Ch8ter recipe file.')
  if (file.version > 1) throw new Error('This file is from a newer version of Ch8ter.')
  const list: unknown[] = Array.isArray(file.recipes) ? file.recipes : []
  if (!list.length) throw new Error('There are no recipes in this file.')
  const recipes = readRecipes(list)
  return { recipes, unreadable: list.length - recipes.length }
}

export interface AddedRecipes {
  added: { name: string; from: string }[]
  /** How many were there already. */
  known: number
}

/** Add recipes from a file to the saved ones. None is replaced: a different one of the same name gets a number. */
export function addRecipes(recipes: Recipe[]): AddedRecipes {
  const saved = loadRecipes()
  const taken = new Map([...BUILT_IN_RECIPES, ...saved].map(r => [r.name.toLowerCase(), JSON.stringify(recipeSettings(r))]))
  const added: AddedRecipes['added'] = []
  let known = 0
  for (const recipe of recipes) {
    const settings = recipeSettings(recipe)
    const same = JSON.stringify(settings)
    const from = recipe.name.trim()
    let name = from
    for (let n = 2; taken.has(name.toLowerCase()) && taken.get(name.toLowerCase()) !== same; n++) {
      name = `${from.slice(0, MAX_NAME - String(n).length - 1).trimEnd()} ${n}`
    }
    if (taken.has(name.toLowerCase())) {
      known++
      continue
    }
    taken.set(name.toLowerCase(), same)
    saved.push({ ...settings, name })
    added.push({ name, from })
  }
  if (added.length) store(saved)
  return { added, known }
}

/** What an import did, in a few sentences. */
export function describeImport({ added, known }: AddedRecipes, unreadable: number): string {
  const count = (n: number) => `${n} recipe${n === 1 ? '' : 's'}`
  return [
    !added.length ? 'Nothing new was added.' : `Added ${added.length > 6 ? count(added.length) : added.map(r => `“${r.name}”`).join(', ')}.`,
    added.some(r => r.name !== r.from) && 'A number was added where you already had a different recipe of that name.',
    known > 0 && `You already had ${known} of them.`,
    unreadable > 0 && `${count(unreadable)} could not be read.`,
  ].filter(Boolean).join('\n')
}
