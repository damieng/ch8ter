// Named sets of variant steps and settings, which suit any font.

import type { HorizontalAlign, VariantOptions } from './createVariants'
import { type FontInstance } from './store'
import { type Step, LIMITS } from './variantSteps'

const storageKey = 'ch8ter-recipes'
export const MAX_RECIPE_STEPS = 32

export interface RecipeSettings {
  steps: Step[]
  /** Null keeps the spacing of the font. */
  spacing: 'monospace' | 'proportional' | null
  /** Cell width when making a proportional font monospace. Null keeps the width of the font. */
  width: number | null
  align: HorizontalAlign
  /** Whether the result has color. Null decides by what the steps need. */
  color: boolean | null
  antialias: boolean
  expand: boolean
}

export interface Recipe extends RecipeSettings {
  name: string
}

export const EMPTY_RECIPE: RecipeSettings = {
  steps: [], spacing: null, width: null, align: 'center', color: null, antialias: false, expand: true,
}

export const BUILT_IN_RECIPES: Recipe[] = [
  // The everyday styles stay in the cell, as many formats only allow one size
  { ...EMPTY_RECIPE, name: 'Bold', expand: false, steps: [{ type: 'weight', x: 1, y: 0 }] },
  { ...EMPTY_RECIPE, name: 'Italic', expand: false, steps: [{ type: 'slant', degrees: 15 }] },
  { ...EMPTY_RECIPE, name: 'Bold Italic', expand: false, steps: [{ type: 'weight', x: 1, y: 0 }, { type: 'slant', degrees: 15 }] },
  { ...EMPTY_RECIPE, name: 'Outline', steps: [{ type: 'outline', keep: false, color: null }] },
  { ...EMPTY_RECIPE, name: 'Drop Shadow', steps: [{ type: 'shadow', x: 1, y: 1, solid: true, color: '#94a3b8' }] },
  {
    ...EMPTY_RECIPE, name: 'Arcade Title', steps: [
      { type: 'weight', x: 1, y: 0 },
      { type: 'gradient', part: 'letter', from: '#facc15', to: '#dc2626', bands: 4, span: 'capitals' },
      { type: 'outline', keep: true, color: '#1e293b' },
      { type: 'shadow', x: 2, y: 2, solid: true, color: '#334155' },
    ],
  },
  {
    ...EMPTY_RECIPE, name: 'Neon Sign', steps: [
      { type: 'outline', keep: false, color: '#22d3ee' },
      { type: 'shadow', x: 1, y: 1, solid: false, color: '#7c3aed' },
    ],
  },
]

export function recipeSettings({ steps, spacing, width, align, color, antialias, expand }: RecipeSettings): RecipeSettings {
  return { steps: steps.map(step => ({ ...step })), spacing, width, align, color, antialias, expand }
}

/** What a recipe means for one font. Spacing the font has already is left alone. */
export function recipeOptions(font: FontInstance, recipe: RecipeSettings): VariantOptions {
  const { steps, spacing, width, align, color, antialias, expand } = recipe
  const fraction = antialias && color !== false
  return {
    // Part of a pixel can only be drawn as a translucent one
    steps: fraction ? steps : steps.map(step => step.type === 'weight'
      ? { ...step, x: Math.round(step.x), y: Math.round(step.y) } : step),
    antialias, expand,
    color: color ?? undefined,
    spacing: !spacing || spacing === font.spacing.value ? undefined
      : spacing === 'proportional' ? { mode: spacing }
      : { mode: spacing, width: width ?? font.glyphWidth.value, align },
  }
}

const isIn = (n: unknown, { min, max }: { min: number; max: number }) => typeof n === 'number' && n >= min && n <= max
const isHex = (c: unknown) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)
const isBool = (b: unknown) => typeof b === 'boolean'

function validStep(step: Step): boolean {
  if (!step || (step.hidden !== undefined && !isBool(step.hidden))) return false
  switch (step.type) {
    case 'weight': return [step.x, step.y].every(n => isIn(n, LIMITS.weight) && Number.isInteger(n * 4))
    case 'slant': return isIn(step.degrees, LIMITS.degrees)
    case 'outline': return isBool(step.keep) && (step.color === null || isHex(step.color))
    case 'shadow': return [step.x, step.y].every(n => isIn(n, LIMITS.offset) && Number.isInteger(n)) &&
      isBool(step.solid) && (step.color === null || isHex(step.color))
    case 'gradient': return ['letter', 'outline', 'shadow'].includes(step.part) && isHex(step.from) && isHex(step.to) &&
      isIn(step.bands, LIMITS.bands) && Number.isInteger(step.bands) && ['capitals', 'glyph'].includes(step.span)
    default: return false
  }
}

function valid(r: Recipe): boolean {
  return !!r && typeof r.name === 'string' && !!r.name.trim() && r.name.length <= 48 &&
    Array.isArray(r.steps) && r.steps.length <= MAX_RECIPE_STEPS && r.steps.every(validStep) &&
    [null, 'monospace', 'proportional'].includes(r.spacing) &&
    (r.width === null || (Number.isInteger(r.width) && isIn(r.width, { min: 1, max: 1024 }))) &&
    ['left', 'center', 'right'].includes(r.align) &&
    (r.color === null || isBool(r.color)) && isBool(r.antialias) && isBool(r.expand)
}

/** The saved recipes, leaving out any that this version can't read. */
export function loadRecipes(): Recipe[] {
  try {
    const list = JSON.parse(localStorage.getItem(storageKey) ?? '[]')
    return Array.isArray(list) ? list.filter(valid) : []
  } catch {
    return []
  }
}

// Read again before editing so another tab's additions are not discarded.
export function saveRecipe(name: string, settings: RecipeSettings): Recipe[] {
  const recipe: Recipe = { ...recipeSettings(settings), name: name.trim() }
  if (!valid(recipe)) throw new Error('Check the recipe name and its steps.')
  const others = loadRecipes().filter(r => r.name.toLowerCase() !== recipe.name.toLowerCase())
  const next = [...others, recipe].sort((a, b) => a.name.localeCompare(b.name))
  localStorage.setItem(storageKey, JSON.stringify(next))
  return next
}

export function deleteRecipe(name: string): Recipe[] {
  const next = loadRecipes().filter(r => r.name !== name)
  localStorage.setItem(storageKey, JSON.stringify(next))
  return next
}
