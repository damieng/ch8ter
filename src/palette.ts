// Undoable edits to a font's palette. Edits that move entries renumber the
// pixels with them, so a glyph never changes shape and only changes color
// when an entry is merged or matched to another.

import { batch } from '@preact/signals'
import {
  type FontColor, type PaletteColor, MAX_COLORS, TRANSPARENT, matchInk, nearestEntry, rgbaFromHex,
} from './fontColor'
import { type FontInstance, glyphCount, markDirty } from './store'

/** Ink with no color yet: the app's own glyph color. */
const TEXT: PaletteColor = { rgba: 0x1e293bff, text: true }
/** Offered in turn when a color is added. They stand apart on light and dark. */
const STARTERS = ['#dc2626', '#f59e0b', '#15803d', '#1d4ed8', '#9333ea', '#0891b2', '#db2777', '#ffffff', '#000000']

/** The palette a mono font gets with its first color. Ink it already has keeps following the text color. */
export function starterPalette(): PaletteColor[] {
  return [TRANSPARENT, TEXT, { rgba: rgbaFromHex(STARTERS[0]) }]
}

interface Edit {
  palette: PaletteColor[]
  /** New number of each old entry, when entries move. */
  map?: number[]
  /** The color to paint with afterwards. */
  pick?: number
}

/** Color entries a palette can still take. */
export function paletteRoom(color: FontColor | null): number {
  return MAX_COLORS - (color ? color.palette.length - 1 : 1)
}

/** Edits with the same `merge` value undo as one step, for controls that change continuously. */
function execPalette(font: FontInstance, name: string, edit: Edit | null, merge?: object) {
  const pickBefore = font.paintColor.value
  const pickAfter = edit?.pick ?? edit?.map?.[pickBefore] ?? pickBefore
  const live = new Map(font.glyphRotationLive)
  let old = font.color.value

  function apply(color: FontColor | null, pick: number) {
    batch(() => {
      font.color.value = color
      font.paintColor.value = pick
    })
    markDirty(font)
  }

  const cmd = {
    name,
    merge,
    execute() {
      old = font.color.value
      let color: FontColor | null = null
      if (edit) {
        const { palette, map } = edit
        color = { palette, pixels: old?.pixels ?? new Uint8Array(0) }
        if (!old) {
          color = matchInk(color, font.fontData.value, font.glyphWidth.value, font.glyphHeight.value, glyphCount(font))
        } else if (map) {
          color.pixels = old.pixels.map(p => map[p])
        }
      }
      // Rotation buffers hold the old numbers
      if (!edit || !old || edit.map) font.glyphRotationLive.clear()
      apply(color, pickAfter)
    },
    undo() {
      // Without renumbering, the pixels are shared with whatever the font has now
      const pixels = edit && !edit.map ? font.color.value?.pixels : undefined
      apply(old && { ...old, pixels: pixels ?? old.pixels }, pickBefore)
      font.glyphRotationLive.clear()
      for (const [glyph, buffer] of live) font.glyphRotationLive.set(glyph, buffer)
    },
  }
  cmd.execute()
  font.undoHistory.push(cmd)
}

/** Add colors to the end of the palette, making a mono font a color one. False when they don't fit. */
export function execAddColors(font: FontInstance, colors: PaletteColor[], name = 'Add color'): boolean {
  const color = font.color.value
  if (!colors.length || colors.length > paletteRoom(color)) return false
  // What a mono font already has keeps following the text color
  const palette = [...color?.palette ?? [TRANSPARENT, TEXT], ...colors]
  execPalette(font, name, { palette, pick: palette.length - colors.length })
  return true
}

/** Add a color that the palette doesn't have, ready to be changed. */
export function execAddColor(font: FontInstance): boolean {
  const palette = font.color.value?.palette ?? []
  const colors = STARTERS.map(rgbaFromHex)
  const rgba = colors.find(c => !palette.some(p => p.rgba === c)) ?? colors[palette.length % colors.length]
  return execAddColors(font, [{ rgba }])
}

/** The given colors that the palette lacks. */
export function missingColors(color: FontColor, colors: string[]): PaletteColor[] {
  const known = new Set(color.palette.filter(c => !c.text).map(c => c.rgba))
  return [...new Set(colors.map(rgbaFromHex))].filter(rgba => !known.has(rgba)).map(rgba => ({ rgba }))
}

/** Change a color. One that follows the text color keeps doing so, at the new opacity. */
export function execRecolor(font: FontInstance, index: number, rgba: number, merge?: object) {
  const color = font.color.value
  if (!color?.palette[index] || index === 0 || color.palette[index].rgba === rgba) return
  execPalette(font, 'Change color', {
    palette: color.palette.map((c, i) => i !== index ? c : c.text ? { ...c, rgba } : { rgba }),
  }, merge)
}

/** Choose whether an entry is drawn in the surrounding text color, at its own opacity. */
export function execFollowText(font: FontInstance, index: number, text: boolean) {
  const color = font.color.value
  if (!color?.palette[index] || index === 0 || !!color.palette[index].text === text) return
  execPalette(font, 'Follow text color', { palette: color.palette.map((c, i) => i === index ? { ...c, text } : c) })
}

/** Move an entry to another place in the palette. */
export function execMoveColor(font: FontInstance, from: number, to: number) {
  const color = font.color.value
  if (!color || from === to || Math.min(from, to) < 1 || Math.max(from, to) >= color.palette.length) return
  const order = color.palette.map((_, i) => i)
  order.splice(to, 0, ...order.splice(from, 1))
  const map = order.map((_, i) => order.indexOf(i))
  execPalette(font, 'Move color', {
    palette: order.map(i => color.palette[i]),
    map,
  })
}

/** Remove an entry, giving its pixels the color of another. */
export function execMergeColor(font: FontInstance, from: number, into: number, name = 'Merge colors') {
  const color = font.color.value
  if (!color || from === into || Math.min(from, into) < 1 || Math.max(from, into) >= color.palette.length) return
  const target = into > from ? into - 1 : into
  const map = color.palette.map((_, i) => i === from ? target : i > from ? i - 1 : i)
  execPalette(font, name, {
    palette: color.palette.filter((_, i) => i !== from),
    map,
  })
}

/** Remove an entry. Its pixels keep their shape in the most similar color left. */
export function execRemoveColor(font: FontInstance, index: number) {
  const color = font.color.value
  if (!color || index < 1 || index >= color.palette.length || color.palette.length < 3) return
  execMergeColor(font, index, nearestEntry(color.palette, color.palette[index], index), 'Remove color')
}

/** Change every color to the nearest of the given solid ones, joining any that end up the same. */
export function execMatchColors(font: FontInstance, colors: string[]) {
  const color = font.color.value
  if (!color || !colors.length) return
  const targets = [TRANSPARENT, ...colors.map(c => ({ rgba: rgbaFromHex(c) }))]
  const palette: PaletteColor[] = []
  const byColor = new Map<number, number>()
  const map = color.palette.map((entry, i) => {
    if (i === 0) return palette.push(TRANSPARENT) - 1
    if (entry.text) return palette.push(entry) - 1
    const target = targets[nearestEntry(targets, { rgba: (entry.rgba | 255) >>> 0 })]
    const known = byColor.get(target.rgba) ?? palette.push(target) - 1
    byColor.set(target.rgba, known)
    return known
  })
  if (palette.length === color.palette.length && palette.every((c, i) => c.rgba === color.palette[i].rgba)) return
  execPalette(font, 'Match colors', { palette, map })
}

/** Make the font mono again, keeping its shapes. */
export function execRemoveAllColor(font: FontInstance) {
  if (font.color.value) execPalette(font, 'Remove all color', null)
}
