// Per-font operations: reading and writing glyph pixels, measuring metrics,
// resizing, and converting to/from the plain conversion-data snapshot.
//
// These are pure functions of a FontInstance - none of them touch the open-font
// list, window layout or any other global state - so they do not belong in
// store.ts, which owns the app's mutable state.

import { batch } from '@preact/signals'
import { getBit, setBit, clearBit, bpr as calcBpr, glyphByteSize } from './bitUtils'
import { isBlank } from './glyphVisibility'
import type { GlyphMeta } from './fileFormats/bdfParser'
import {
  calcAllMetrics, calcAscender, calcCapHeight, calcXHeight, calcNumericHeight, calcDescender,
  buildGlyphLookup,
} from './charMetrics'
import {
  type FontColor, type Paint, type PaintButton, DEFAULT_INK, cloneColor, inkIndex, nearestEntry, sameColor,
} from './fontColor'
import { baseName } from './fontLoad'
import type { FontConversionData } from './fontLoad'
import { lineMetricsFor } from './lineMetrics'
import { type FontInstance, bytesPerRow, bytesPerGlyph } from './fontModel'

/** Fill in only metrics still at their default (-1), using BDF properties where available. */
export function calcMissingMetrics(font: FontInstance) {
  const data = font.fontData.value
  const start = font.startChar.value
  const w = font.glyphWidth.value
  const h = font.glyphHeight.value
  const bl = font.baseline.value
  const props = font.meta.value?.properties
  const lookup = buildGlyphLookup(start, glyphCount(font), font.charset.value)

  if (font.capHeight.value < 0) {
    const fromProp = props?.['CAP_HEIGHT']
    font.capHeight.value = fromProp != null ? parseInt(fromProp) : calcCapHeight(data, start, w, h, bl, lookup)
  }
  if (font.xHeight.value < 0) {
    const fromProp = props?.['X_HEIGHT']
    font.xHeight.value = fromProp != null ? parseInt(fromProp) : calcXHeight(data, start, w, h, bl, lookup)
  }
  if (font.ascender.value < 0) {
    font.ascender.value = calcAscender(data, start, w, h, bl, lookup)
  }
  if (font.numericHeight.value < 0) {
    font.numericHeight.value = calcNumericHeight(data, start, w, h, bl, lookup)
  }
  if (font.descender.value < 0) {
    font.descender.value = calcDescender(data, start, w, h, bl, lookup)
  }
}

/** The metrics that a font's glyphs show, found through its codepage. */
export function detectMetrics(font: FontInstance, baseline?: number) {
  const start = font.startChar.value
  const lookup = buildGlyphLookup(start, glyphCount(font), font.charset.value)
  return calcAllMetrics(font.fontData.value, start, font.glyphWidth.value, font.glyphHeight.value, lookup, baseline)
}

/** Recompute every metric from the glyph shapes, overwriting whatever is there. */
export function recalcMetrics(font: FontInstance) {
  const m = detectMetrics(font)
  font.baseline.value = m.baseline
  font.ascender.value = m.ascender
  font.capHeight.value = m.capHeight
  font.xHeight.value = m.xHeight
  font.numericHeight.value = m.numericHeight
  font.descender.value = m.descender
}

export function glyphCount(font: FontInstance): number {
  const bpg = bytesPerGlyph(font)
  return bpg > 0 ? Math.floor(font.fontData.value.length / bpg) : 0
}

/** Every slot but the empty ones in the gaps of a font, which the grid leaves out too. */
export function glyphSlots(font: FontInstance): number[] {
  const all = Array.from({ length: glyphCount(font) }, (_, g) => g), populated = font.populatedGlyphs.value
  if (!populated) return all
  const data = font.fontData.value, size = bytesPerGlyph(font), meta = font.glyphMeta.value
  return all.filter(g => populated.has(g) || !!meta?.[g] || !isBlank(data, g * size, size))
}

export function getPixel(font: FontInstance, glyphIndex: number, x: number, y: number): boolean {
  const bpr = bytesPerRow(font)
  const bpg = bytesPerGlyph(font)
  const rowOffset = glyphIndex * bpg + y * bpr
  return getBit(font.fontData.value, rowOffset, x)
}

/** Palette index of a pixel: 0 without ink, and DEFAULT_INK for all ink in a mono font. */
export function pixelColor(font: FontInstance, glyphIndex: number, x: number, y: number): number {
  if (!getPixel(font, glyphIndex, x, y)) return 0
  const color = font.color.value
  return color
    ? inkIndex(color, (glyphIndex * font.glyphHeight.value + y) * font.glyphWidth.value + x)
    : DEFAULT_INK
}

/** What a mouse button draws with. A color that the palette has comes back as its number. */
export function buttonPaint(font: FontInstance, button: PaintButton): Paint {
  const standard = button === 'left' ? DEFAULT_INK : 0
  const palette = font.color.value?.palette
  const paint = font.paint[button].value
  if (!palette) return standard
  if (typeof paint === 'number') return paint >= 0 && paint < palette.length ? paint : standard
  const known = palette.findIndex((c, i) => i > 0 && c.rgba === paint.rgba && !c.text === !paint.text)
  return known > 0 ? known : paint
}

/** The palette index for ink that a command adds: the left button's color, unless that is set to erase. */
export function newInkIndex(font: FontInstance): number {
  const paint = buttonPaint(font, 'left')
  if (typeof paint === 'number') return paint || DEFAULT_INK
  return nearestEntry(font.color.value!.palette, paint)
}

// Return the advance width (in pixels) for a glyph.
// In monospace fonts this is always the global glyph width.
// In proportional fonts we prefer per-glyph DWIDTH, then BBX width, then fall back to glyphWidth.
export function glyphAdvance(font: FontInstance, glyphIndex: number): number {
  const gw = font.glyphWidth.value
  const spacing = font.spacing.value
  const gmArr = font.glyphMeta.value
  const gm = gmArr && glyphIndex >= 0 && glyphIndex < gmArr.length ? gmArr[glyphIndex] : null

  if (spacing === 'proportional') {
    if (gm?.dwidth && gm.dwidth[0] >= 0) return gm.dwidth[0]
    if (gm?.bbx && gm.bbx[0] > 0) return gm.bbx[0]
  }
  return gw
}

export function setGlyphAdvance(font: FontInstance, glyphIndex: number, advance: number) {
  const gmArr = font.glyphMeta.value
  const len = glyphCount(font)
  const meta: (GlyphMeta | null)[] = gmArr ? [...gmArr] : new Array(len).fill(null)
  const existing = meta[glyphIndex]
  meta[glyphIndex] = existing ? { ...existing, dwidth: [advance, 0] } : { dwidth: [advance, 0] }
  font.glyphMeta.value = meta
  markDirty(font)
}

/**
 * Set a pixel during a paint stroke.  Mutates the existing Uint8Array in
 * place (no allocation) and bumps paintVersion to trigger re-renders in
 * the glyph editor.  The fontData signal is NOT updated here  —  that
 * happens in commitPaintStroke which creates the new array reference
 * needed for undo snapshots and downstream subscribers (tiles, preview).
 *
 * In a color font, ink that is already there keeps its color unless
 * `colorIndex` says otherwise.
 */
export function setPixel(
  font: FontInstance, glyphIndex: number, x: number, y: number, on: boolean, colorIndex?: number,
) {
  const bpr = bytesPerRow(font)
  const bpg = bytesPerGlyph(font)
  const data = font.fontData.value
  const rowOffset = glyphIndex * bpg + y * bpr
  if (on) setBit(data, rowOffset, x)
  else clearBit(data, rowOffset, x)
  const color = font.color.value
  if (color) {
    const pixel = (glyphIndex * font.glyphHeight.value + y) * font.glyphWidth.value + x
    color.pixels[pixel] = on ? colorIndex ?? (color.pixels[pixel] || DEFAULT_INK) : 0
  }
  font.paintVersion.value++
}

function sameGlyphMeta(a: (GlyphMeta | null)[] | null, b: (GlyphMeta | null)[] | null): boolean {
  if (a === b) return true
  // A missing array, a short one and one padded with nulls all mean "no metadata"
  const len = Math.max(a?.length ?? 0, b?.length ?? 0)
  for (let i = 0; i < len; i++) {
    const x = a?.[i] ?? null
    const y = b?.[i] ?? null
    if (x !== y && JSON.stringify(x) !== JSON.stringify(y)) return false
  }
  return true
}

/** True when the font no longer matches what was last saved. */
export function isDirty(font: FontInstance): boolean {
  if (font.unsavedProps.value) return true
  const shape = font.savedShape.value
  if (font.glyphWidth.value !== shape.width || font.glyphHeight.value !== shape.height) return true
  if (!sameGlyphMeta(font.glyphMeta.value, shape.glyphMeta)) return true
  const a = font.fontData.value
  const b = font.savedSnapshot.value
  if (a.length !== b.length) return true
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return true
  }
  return !sameColor(font.color.value, font.savedColor.value)
}

export function markDirty(font: FontInstance) {
  font.dirty.value = isDirty(font)
}

/** Mark a change that undo can't take back, so it stays unsaved until a save. */
export function markPropertiesDirty(font: FontInstance) {
  font.unsavedProps.value = true
  font.dirty.value = true
}

/** Make the font's current state the one that later edits are compared against. */
export function setSavedState(font: FontInstance): Uint8Array {
  const snapshot = new Uint8Array(font.fontData.value)
  font.savedSnapshot.value = snapshot
  font.savedColor.value = cloneColor(font.color.value)
  font.savedShape.value = {
    width: font.glyphWidth.value,
    height: font.glyphHeight.value,
    glyphMeta: font.glyphMeta.value,
  }
  return snapshot
}

export function saveFont(font: FontInstance): Uint8Array {
  const snapshot = setSavedState(font)
  font.unsavedProps.value = false
  font.dirty.value = false
  return snapshot
}

/**
 * Take the download snapshot and only mark it saved if the same edits are
 * still on screen when encoding finishes. Paint mutates the pixels in place.
 */
export function beginFontSave(font: FontInstance) {
  const parts = [
    font.fontData, font.paintVersion, font.color, font.glyphWidth, font.glyphHeight,
    font.fileName, font.fontName, font.meta, font.glyphMeta, font.charIndex,
    font.startChar, font.encodings, font.charset, font.populatedGlyphs,
    font.spacing, font.tracking, font.baseline, font.ascender, font.descender,
    font.capHeight, font.xHeight, font.numericHeight,
  ]
  const before = parts.map(part => part?.peek())
  return {
    data: fontToConversionData(font),
    markSaved() {
      if (parts.every((part, i) => part?.peek() === before[i])) saveFont(font)
    },
  }
}

/** Resize all glyphs in a font to new dimensions. */
export function resizeFont(
  font: FontInstance,
  newW: number, newH: number,
  anchorX: 'left' | 'center' | 'right',
  anchorY: 'top' | 'center' | 'bottom',
) {
  const oldW = font.glyphWidth.value
  const oldH = font.glyphHeight.value
  if (newW === oldW && newH === oldH) return

  const oldBpr = calcBpr(oldW)
  const oldBpg = glyphByteSize(oldW, oldH)
  const newBpr = calcBpr(newW)
  const newBpg = glyphByteSize(newW, newH)
  const count = glyphCount(font)
  const src = font.fontData.value
  const dst = new Uint8Array(count * newBpg)
  const prevColor = cloneColor(font.color.value)
  const newColor = prevColor && { ...prevColor, pixels: new Uint8Array(count * newW * newH) }

  // Compute pixel offsets based on anchor
  const dx = anchorX === 'left' ? 0 : anchorX === 'right' ? newW - oldW : Math.floor((newW - oldW) / 2)
  const dy = anchorY === 'top' ? 0 : anchorY === 'bottom' ? newH - oldH : Math.floor((newH - oldH) / 2)

  for (let g = 0; g < count; g++) {
    const srcOff = g * oldBpg
    const dstOff = g * newBpg
    const srcBytes = src.slice(srcOff, srcOff + oldBpg)
    const dstBytes = new Uint8Array(newBpg)

    for (let y = 0; y < oldH; y++) {
      const ny = y + dy
      if (ny < 0 || ny >= newH) continue
      for (let x = 0; x < oldW; x++) {
        const nx = x + dx
        if (nx < 0 || nx >= newW) continue
        if (getBit(srcBytes, y * oldBpr, x)) {
          setBit(dstBytes, ny * newBpr, nx)
          if (prevColor && newColor) {
            newColor.pixels[(g * newH + ny) * newW + nx] = prevColor.pixels[(g * oldH + y) * oldW + x]
          }
        }
      }
    }
    dst.set(dstBytes, dstOff)
  }

  // Adjust baseline by the same vertical offset as the pixels
  const prevW = oldW
  const prevH = oldH
  const prevBaseline = font.baseline.value
  const prevData = new Uint8Array(src)
  const newBaseline = Math.max(0, Math.min(newH, font.baseline.value + dy))

  const prevRotationLive = new Map(font.glyphRotationLive)
  font.glyphRotationLive.clear()

  // Together, so nothing draws or stores the new cell size with the old pixels
  function apply(w: number, h: number, baseline: number, data: Uint8Array, color: FontColor | null) {
    batch(() => {
      font.glyphWidth.value = w
      font.glyphHeight.value = h
      font.baseline.value = baseline
      font.fontData.value = data.slice()
      font.color.value = cloneColor(color)
    })
  }

  apply(newW, newH, newBaseline, dst, newColor)
  font.dirty.value = true
  font.undoHistory.push({
    name: 'Resize',
    execute() {
      apply(newW, newH, newBaseline, dst, newColor)
      font.glyphRotationLive.clear()
      markDirty(font)
    },
    undo() {
      apply(prevW, prevH, prevBaseline, prevData, prevColor)
      font.glyphRotationLive.clear()
      for (const [k, v] of prevRotationLive) font.glyphRotationLive.set(k, v)
      markDirty(font)
    },
  })
}

/** Extract a plain FontConversionData snapshot from a FontInstance. */
export function fontToConversionData(font: FontInstance): FontConversionData {
  const fontData = new Uint8Array(font.fontData.value)
  const w = font.glyphWidth.value
  const h = font.glyphHeight.value
  const bpg = glyphByteSize(w, h)
  return {
    fontData,
    color: cloneColor(font.color.value) ?? undefined,
    glyphWidth: w,
    glyphHeight: h,
    startChar: font.startChar.value,
    glyphCount: bpg > 0 ? Math.floor(fontData.length / bpg) : 0,
    baseline: font.baseline.value,
    meta: lineMetricsFor(font.meta.value, { height: h, baseline: font.baseline.value }),
    encodings: font.encodings.value,
    glyphMeta: font.glyphMeta.value,
    populated: font.populatedGlyphs.value,
    fontName: font.fontName.value || baseName(font.fileName.value),
    spacingMode: font.spacing.value,
    // This font's codepage, so formats that record one (CPI) write the right number
    detectedCharset: font.charset.value,
    useCalcMissing: false,
    ascender: font.ascender.value >= 0 ? font.ascender.value : undefined,
    descender: font.descender.value >= 0 ? font.descender.value : undefined,
    tracking: font.tracking.value,
    xHeight: font.xHeight.value,
    capHeight: font.capHeight.value,
  }
}
