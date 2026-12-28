// Undoable edits to a font's palette. Edits that move entries renumber the
// pixels with them, so a glyph never changes shape and only changes color
// when it is matched to another palette.

import { batch } from '@preact/signals'
import {
  type FontColor, type Paint, type PaintButton, type PaletteColor, type Swatches, MAX_COLORS, TRANSPARENT,
  cssColor, nearestEntry, rgbaFromHex,
} from './fontColor'
import { type FontInstance, buttonPaint, markDirty } from './store'
import { sameSwatches } from './systemPalettes'

/** Ink with no color yet: the app's own glyph color. */
const TEXT: PaletteColor = { rgba: 0x1e293bff, text: true }

/** The palette a color font starts with. Ink from a mono font follows the text color. */
export function starterPalette(): PaletteColor[] {
  return [TRANSPARENT, TEXT, { rgba: 0xdc2626ff }]
}

interface Edit {
  palette: PaletteColor[]
  /** New number of each old entry, when entries move. */
  map?: number[]
  /** The palette to draw from afterwards. Null is none, and leaving it out keeps the one there is. */
  swatches?: Swatches | null
  /** The new entry that a button paints with afterwards. */
  pick?: { button: PaintButton; index: number }
}

/** What refers to palette entries by number, besides the pixels. */
interface Picks { left: Paint; right: Paint; recent: number[] }

const picksOf = (font: FontInstance): Picks =>
  ({ left: font.paint.left.value, right: font.paint.right.value, recent: font.recentColors.value })

/** Color entries a palette can still take. */
export function paletteRoom(color: FontColor): number {
  return MAX_COLORS - (color.palette.length - 1)
}

/** For color fonts only. Mono ones stay mono: createColorVariant opens a color copy. */
function execPalette(font: FontInstance, name: string, edit: Edit) {
  const before = picksOf(font)
  const after = { ...before }
  const { palette, map, pick } = edit
  if (map) {
    const moved = (paint: Paint) => typeof paint === 'number' ? map[paint] ?? paint : paint
    after.left = moved(before.left)
    after.right = moved(before.right)
    after.recent = [...new Set(before.recent.map(i => map[i]))]
  }
  if (pick) after[pick.button] = pick.index
  const live = new Map(font.glyphRotationLive)
  let old = font.color.value!

  function apply(color: FontColor, picks: Picks) {
    batch(() => {
      font.color.value = color
      // Other edits leave the buttons with whatever was chosen since
      if (!map && !pick) return
      font.paint.left.value = picks.left
      font.paint.right.value = picks.right
      font.recentColors.value = picks.recent
    })
    markDirty(font)
  }

  const cmd = {
    name,
    execute() {
      old = font.color.value!
      const color: FontColor = { palette, pixels: map ? old.pixels.map(p => map[p]) : old.pixels }
      const swatches = edit.swatches === undefined ? old.swatches : edit.swatches
      if (swatches) color.swatches = swatches
      // Rotation buffers hold the old numbers
      if (map) font.glyphRotationLive.clear()
      apply(color, after)
    },
    undo() {
      // Without renumbering, the pixels are shared with whatever the font has now
      apply(map ? old : { ...old, pixels: font.color.value!.pixels }, before)
      font.glyphRotationLive.clear()
      for (const [glyph, buffer] of live) font.glyphRotationLive.set(glyph, buffer)
    },
  }
  cmd.execute()
  font.undoHistory.push(cmd)
}

/** Add colors to the end of the palette. False when they don't fit. */
export function execAddColors(font: FontInstance, colors: PaletteColor[], name = 'Add color', button?: PaintButton): boolean {
  const color = font.color.value
  if (!color || !colors.length || colors.length > paletteRoom(color)) return false
  const palette = [...color.palette, ...colors]
  execPalette(font, name, { palette, pick: button && { button, index: palette.length - colors.length } })
  return true
}

/**
 * The palette entry to draw with for a button, adding its color to the palette
 * when that is new. A full palette gives the nearest color it has.
 */
export function execUsePaint(font: FontInstance, button: PaintButton): { ink: number; added: boolean } {
  const paint = buttonPaint(font, button)
  if (typeof paint === 'number') return { ink: paint, added: false }
  const added = execAddColors(font, [paint], 'Add color', button)
  const { palette } = font.color.value!
  return { ink: added ? palette.length - 1 : nearestEntry(palette, paint), added }
}

/** Remember that a color was drawn with. */
export function noteColorUse(font: FontInstance, ink: number) {
  const recent = font.recentColors.value
  if (font.color.value && ink > 0 && recent[0] !== ink) font.recentColors.value = [ink, ...recent.filter(i => i !== ink)]
}

/** Every color to offer: the ones drawn with, latest first, then the others in palette order. */
export function colorsByUse(font: FontInstance): number[] {
  const count = font.color.value?.palette.length ?? 0
  const all = [...font.recentColors.value, ...Array.from({ length: count }, (_, i) => i)]
  return [...new Set(all)].filter(i => i > 0 && i < count)
}

export function swapPaint(font: FontInstance) {
  const [left, right] = [buttonPaint(font, 'left'), buttonPaint(font, 'right')]
  batch(() => {
    font.paint.left.value = right
    font.paint.right.value = left
  })
}

/**
 * Draw a color font from a palette, such as a computer's. Colors it has already
 * change to the nearest solid one, joining any that end up the same. A font
 * that is already within the palette keeps its entries as they are. Null allows
 * any color and changes none.
 */
export function execUseSwatches(font: FontInstance, swatches: Swatches | null) {
  const color = font.color.value
  const name = 'Change palette'
  if (!color) return
  if (!swatches) {
    if (color.swatches) execPalette(font, name, { palette: color.palette, swatches })
    return
  }
  const targets = [TRANSPARENT, ...swatches.colors.map(c => ({ rgba: rgbaFromHex(c) }))]
  const solid = new Set(targets.map(c => c.rgba))
  if (color.palette.every((c, i) => i === 0 || c.text || solid.has(c.rgba))) {
    if (!sameSwatches(swatches, color.swatches)) execPalette(font, name, { palette: color.palette, swatches })
    return
  }
  const palette: PaletteColor[] = []
  const byColor = new Map<number, number>()
  const map = color.palette.map((entry, i) => {
    if (i === 0 || entry.text) return palette.push(entry) - 1
    const target = targets[nearestEntry(targets, { rgba: (entry.rgba | 255) >>> 0 })]
    const known = byColor.get(target.rgba) ?? palette.push(target) - 1
    byColor.set(target.rgba, known)
    return known
  })
  execPalette(font, name, { palette, map, swatches })
}

/** What to save as the font's palette: the one it draws from, then its own colors that aren't in there. */
export function paletteColors({ palette, swatches }: FontColor): string[] {
  const own = palette.slice(1).filter(c => !c.text).map(c => cssColor(c.rgba).slice(0, 7))
  return [...new Set([...swatches?.colors ?? [], ...own])]
}
