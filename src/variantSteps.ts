// The drawing steps that make up a variant. They run in order, each on what the
// ones before it drew.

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

export interface ShadowStep {
  type: 'shadow'
  x: number
  y: number
  /** Fill all the way from the shape to its shadow. */
  solid: boolean
  color: string | null
}

export interface GradientStep {
  type: 'gradient'
  part: Part
  from: string
  to: string
  bands: number
  /** Spread over capital letters, so that all glyphs line up, or over each glyph's own height. */
  span: 'capitals' | 'glyph'
}

export type StepType = Step['type']
export type Step = (WeightStep | SlantStep | OutlineStep | ShadowStep | GradientStep) & { hidden?: boolean }

export const STEP_LABELS: Record<StepType, string> = {
  weight: 'Weight', slant: 'Slant', outline: 'Outline', shadow: 'Drop Shadow', gradient: 'Gradient Fill',
}
export const STEP_TYPES = Object.keys(STEP_LABELS) as StepType[]

export const LIMITS = {
  weight: { min: -4, max: 8 },
  degrees: { min: -30, max: 30 },
  offset: { min: -8, max: 8 },
  bands: { min: 2, max: 16 },
}

export function newStep(type: StepType): Step {
  switch (type) {
    case 'weight': return { type, x: 1, y: 0 }
    case 'slant': return { type, degrees: 15 }
    case 'outline': return { type, keep: true, color: '#f59e0b' }
    case 'shadow': return { type, x: 1, y: 1, solid: true, color: '#64748b' }
    case 'gradient': return { type, part: 'letter', from: '#facc15', to: '#dc2626', bands: 4, span: 'capitals' }
  }
}

/** Leaves out steps that are hidden or set to do nothing. */
export function activeSteps(steps: Step[]): Step[] {
  return steps.filter(step => !step.hidden && !(
    (step.type === 'weight' && !step.x && !step.y) ||
    (step.type === 'slant' && !step.degrees) ||
    (step.type === 'shadow' && !step.x && !step.y)))
}

/** Whether any step brings a color of its own, which only a color font can hold. */
export function usesColor(steps: Step[]): boolean {
  return activeSteps(steps).some(step => step.type === 'gradient' || ('color' in step && step.color !== null))
}

/** The part a gradient would fill, when the steps before it haven't drawn any. */
export function missingPart(steps: Step[], index: number): Part | null {
  const step = steps[index]
  if (step?.type !== 'gradient') return null
  const parts = new Set<Part>(['letter'])
  for (const earlier of activeSteps(steps.slice(0, index))) {
    if (earlier.type === 'outline') {
      if (!earlier.keep) parts.clear()
      parts.add('outline')
    } else if (earlier.type === 'shadow') parts.add('shadow')
  }
  return parts.has(step.part) ? null : step.part
}

const signed = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n)

export function describeStep(step: Step): string {
  switch (step.type) {
    case 'weight': return `${signed(step.x)} × ${signed(step.y)} px`
    case 'slant': return `${step.degrees}°`
    case 'outline': return step.keep ? 'Around the shape' : 'Outline only'
    case 'shadow': return `${signed(step.x)} × ${signed(step.y)} px${step.solid ? ', solid' : ''}`
    case 'gradient': return `${step.part[0].toUpperCase()}${step.part.slice(1)}, ${step.bands} bands`
  }
}

/** Words for a file name, each once. */
export function stepWords(steps: Step[]): string[] {
  return [...new Set(activeSteps(steps).map(step => step.type === 'weight' ? (step.x + step.y < 0 ? 'light' : 'bold')
    : step.type === 'slant' ? 'oblique' : step.type))]
}
