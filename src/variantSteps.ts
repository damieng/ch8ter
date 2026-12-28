// The drawing steps that make up a variant. They run in order, each on what the
// ones before it drew.

import { hexOpacity } from './fontColor'
import type { DitherSize, GradientStop } from './gradient'

/** What drew a pixel, so that later steps can pick it out. */
export type Part = 'letter' | 'outline' | 'shadow'

export interface WeightStep {
  type: 'weight'
  /** Pixels added to the right of every stroke, or taken away when negative. */
  x: number
  /** The same at the top of every stroke, so that letters stay on the baseline. */
  y: number
}

export interface SlantStep {
  type: 'slant'
  degrees: number
}

export interface OutlineStep {
  type: 'outline'
  /** Keep the shape inside the outline. */
  keep: boolean
  /** #rrggbb, or null for the color it is next to. */
  color: string | null
}

export const SHADOW_STYLES = ['copy', 'solid', 'block'] as const
export type ShadowStyle = typeof SHADOW_STYLES[number]

export interface ShadowStep {
  type: 'shadow'
  x: number
  y: number
  /** Only a copy of the shape, solid all the way to it, or a block that also falls straight across and straight down. */
  style: ShadowStyle
  color: string | null
}

export interface FillStep {
  type: 'fill'
  part: Part
  color: string
}

export interface GradientStep {
  type: 'gradient'
  part: Part
  stops: GradientStop[]
  bands: number
  /** Where it runs to in degrees, clockwise from straight up. */
  angle: number
  /** Rows to spread over: those of capital letters, so that all glyphs line up, or each glyph's own. Columns are always its own. */
  span: 'capitals' | 'glyph'
  /** Mix neighboring bands in a pattern of this size. Left out, bands have straight edges. */
  dither?: DitherSize
}

/** Light or shade over the edges inside the letter. */
export interface InnerStep {
  type: 'highlight' | 'shade'
  /** All the way round by `size`, or else only on the side that `x` and `y` point to and as deep as they say. */
  round: boolean
  size: number
  x: number
  y: number
  color: string
}

/** A small spot of light in each corner of the letter that faces the light. */
export interface ShineStep {
  type: 'shine'
  /** The corner that faces the light: left or right, and up or down. */
  x: -1 | 1
  y: -1 | 1
  /** How far in from the corner, as far as the stroke goes. */
  inset: number
  size: number
  /** How strong the pixels beside the spot are, in percent of the spot. */
  glow: number
  color: string
}

/** Drips of uneven length that hang from the shape. */
export interface DripStep {
  type: 'drip'
  /** Of the longest drip. */
  length: number
  width: number
  /** How much of the shape drips, in percent. */
  amount: number
  /** Picks where the drips are and how long each is. */
  pattern: number
  /** Null for the color each one hangs from. */
  color: string | null
}

export type StepType = Step['type']
export type Step = (WeightStep | SlantStep | OutlineStep | ShadowStep | FillStep | GradientStep | InnerStep | ShineStep | DripStep) & { hidden?: boolean }

export const STEP_LABELS: Record<StepType, string> = {
  weight: 'Weight', slant: 'Slant', drip: 'Drip', outline: 'Outline', shadow: 'Drop Shadow', fill: 'Color Fill', gradient: 'Gradient Fill',
  highlight: 'Inner Highlight', shade: 'Inner Shadow', shine: 'Shine',
}
/** Steps of a kind together, in the order to offer them: shape, surroundings, color and light. */
export const STEP_GROUPS: StepType[][] = [['weight', 'slant', 'drip'], ['outline', 'shadow'], ['fill', 'gradient'], ['highlight', 'shade', 'shine']]
export const STEP_TYPES = STEP_GROUPS.flat()

export const LIMITS = {
  weight: { min: -4, max: 8 },
  degrees: { min: -30, max: 30 },
  offset: { min: -8, max: 8 },
  inner: { min: -4, max: 4 },
  innerSize: { min: 1, max: 4 },
  inset: { min: 0, max: 4 },
  glow: { min: 0, max: 100 },
  dripLength: { min: 1, max: 12 },
  dripWidth: { min: 1, max: 4 },
  amount: { min: 10, max: 100 },
  pattern: { min: 1, max: 20 },
  bands: { min: 2, max: 16 },
  stops: { min: 2, max: 8 },
  at: { min: 0, max: 100 },
  angle: { min: 0, max: 359 },
  antialias: { min: 0, max: 100 },
  opacity: { min: 0, max: 100 },
}

export function newStep(type: StepType): Step {
  switch (type) {
    case 'weight': return { type, x: 1, y: 0 }
    case 'slant': return { type, degrees: 15 }
    case 'drip': return { type, length: 3, width: 1, amount: 40, pattern: 1, color: null }
    case 'outline': return { type, keep: true, color: '#000000' }
    case 'shadow': return { type, x: 1, y: 1, style: 'solid', color: '#64748b' }
    case 'fill': return { type, part: 'letter', color: '#dc2626' }
    case 'gradient': return { type, part: 'letter', stops: [{ color: '#facc15', at: 0 }, { color: '#dc2626', at: 100 }], bands: 8, angle: 180, span: 'capitals' }
    case 'highlight': return { type, round: false, size: 1, x: -1, y: -1, color: '#ffffff80' }
    case 'shade': return { type, round: false, size: 1, x: 1, y: 1, color: '#00000066' }
    case 'shine': return { type, x: -1, y: -1, inset: 1, size: 1, glow: 40, color: '#ffffffe6' }
  }
}

export const isInner = (step: Step): step is InnerStep & { hidden?: boolean } => step.type === 'highlight' || step.type === 'shade'

/** Steps that lay a color over what the letter has. */
export const isLight = (step: Step) => isInner(step) || step.type === 'shine'

/** Leaves out steps that are hidden or set to do nothing. */
export function activeSteps(steps: Step[]): Step[] {
  return steps.filter(step => !step.hidden && !(
    (step.type === 'weight' && !step.x && !step.y) ||
    (step.type === 'slant' && !step.degrees) ||
    (step.type === 'shadow' && !step.x && !step.y) ||
    (isInner(step) && !step.round && !step.x && !step.y)))
}

/** Whether any step brings a color of its own, which only a color font can hold. */
export function usesColor(steps: Step[]): boolean {
  return activeSteps(steps).some(step => step.type === 'gradient' || ('color' in step && step.color !== null))
}

/** The part a step would color, when the steps before it haven't drawn any. */
export function missingPart(steps: Step[], index: number): Part | null {
  const step = steps[index]
  if (!step) return null
  const wanted = 'part' in step ? step.part : isLight(step) ? 'letter' : null
  const parts = new Set<Part>(['letter'])
  for (const earlier of activeSteps(steps.slice(0, index))) {
    if (earlier.type === 'outline') {
      if (!earlier.keep) parts.clear()
      parts.add('outline')
    } else if (earlier.type === 'shadow') parts.add('shadow')
  }
  return !wanted || parts.has(wanted) ? null : wanted
}

/** Whether an earlier step gives the letter colors of its own. */
export const paintsLetter = (steps: Step[]) => activeSteps(steps).some(step => 'part' in step && step.part === 'letter')

const signed = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n)

const opacity = (color: string | null) => color && hexOpacity(color) < 100 ? `, ${hexOpacity(color)}% opacity` : ''

const partName = (part: Part) => part[0].toUpperCase() + part.slice(1)

/** Which way an offset points, and how far. The words are for its two vertical directions. */
function describeOffset(x: number, y: number, [above, below]: [string, string]): string {
  return [
    x && `${Math.abs(x)} px ${x < 0 ? 'left' : 'right'}`, y && `${Math.abs(y)} px ${y < 0 ? above : below}`,
  ].filter(Boolean).join(', ') || 'None'
}

/** The side of a letter that light or shade is on. */
export const describeSide = (x: number, y: number) => describeOffset(x, y, ['top', 'bottom'])

/** How far a shadow falls from its letter. */
export const describeFall = (x: number, y: number) => describeOffset(x, y, ['up', 'down'])

export function describeStep(step: Step): string {
  switch (step.type) {
    case 'weight': return `${signed(step.x)} × ${signed(step.y)} px`
    case 'slant': return `${step.degrees}°`
    case 'drip': return `Up to ${step.length} px, ${step.amount}%${opacity(step.color)}`
    case 'outline': return (step.keep ? 'Around the shape' : 'Outline only') + opacity(step.color)
    case 'shadow': return `${signed(step.x)} × ${signed(step.y)} px${step.style === 'copy' ? '' : `, ${step.style}`}${opacity(step.color)}`
    case 'highlight':
    case 'shade': return (step.round ? `${step.size} px all round` : describeSide(step.x, step.y)) + opacity(step.color)
    case 'shine': return `${step.y < 0 ? 'Top' : 'Bottom'} ${step.x < 0 ? 'left' : 'right'}, ${step.inset} px in${step.glow ? `, ${step.glow}% glow` : ''}`
    case 'fill': return `${partName(step.part)}, ${step.color.slice(0, 7)}${opacity(step.color)}`
    case 'gradient': return `${partName(step.part)}, ${step.angle}°, ${step.bands} bands${step.dither ? ', dithered' : ''}`
  }
}

/** Steps that only change colors, so they do nothing to a mono font. */
export const COLOR_WORDS: string[] = ['fill', 'gradient', 'highlight', 'shade', 'shine'] satisfies StepType[]

/** Words for a file name, each once. */
export function stepWords(steps: Step[]): string[] {
  return [...new Set(activeSteps(steps).map(step => step.type === 'weight' ? (step.x + step.y < 0 ? 'light' : 'bold')
    : step.type === 'slant' ? 'oblique' : step.type))]
}
