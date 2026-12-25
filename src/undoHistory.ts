import { batch } from '@preact/signals'
import { type FontInstance, bytesPerGlyph, bytesPerRow, markDirty, glyphCount } from './store'
import { getBit, setBit, bpr as calcBpr } from './bitUtils'
import { cloneColor, defaultIndices } from './fontColor'
import { type GlyphTransform, mapIndices, mapInk, rotateCWBytes, rotateCCWBytes } from './glyphTransforms'
import { type UndoCommand } from './undoStack'

export { type UndoCommand, type UndoHistoryEntry, UndoHistory } from './undoStack'

function isRotation(t: GlyphTransform): boolean {
  return t === rotateCWBytes || t === rotateCCWBytes
}

/** Top-left clip/pad srcBytes (srcW × srcH) into a dstW × dstH glyph. */
function clipGlyphBytes(srcBytes: Uint8Array, srcW: number, srcH: number, dstW: number, dstH: number): Uint8Array {
  const srcBpr = calcBpr(srcW)
  const dstBpr = calcBpr(dstW)
  const out = new Uint8Array(dstH * dstBpr)
  const minH = Math.min(srcH, dstH)
  const minW = Math.min(srcW, dstW)
  for (let y = 0; y < minH; y++) {
    for (let x = 0; x < minW; x++) {
      if (getBit(srcBytes, y * srcBpr, x)) setBit(out, y * dstBpr, x)
    }
  }
  return out
}

/** The same clip/pad for palette indices. */
function clipGlyphIndices(src: Uint8Array, srcW: number, srcH: number, dstW: number, dstH: number): Uint8Array {
  const out = new Uint8Array(dstW * dstH)
  for (let y = 0; y < Math.min(srcH, dstH); y++) {
    out.set(src.subarray(y * srcW, y * srcW + Math.min(srcW, dstW)), y * dstW)
  }
  return out
}

type RotationLive = { data: Uint8Array; w: number; h: number; indices?: Uint8Array | null }

function copyRotationLive(e: RotationLive): RotationLive {
  return { ...e, data: e.data.slice(), indices: e.indices?.slice() }
}

export function snapshotRotationLive(font: FontInstance, indices: Iterable<number>): Map<number, RotationLive> {
  const snap = new Map<number, RotationLive>()
  for (const i of indices) {
    const e = font.glyphRotationLive.get(i)
    if (e) snap.set(i, copyRotationLive(e))
  }
  return snap
}

export function restoreRotationLive(font: FontInstance, indices: Iterable<number>, snap: Map<number, RotationLive>) {
  for (const i of indices) {
    const e = snap.get(i)
    if (e) font.glyphRotationLive.set(i, copyRotationLive(e))
    else font.glyphRotationLive.delete(i)
  }
}

// --- Helpers to snapshot/restore glyph pixels ---

export interface GlyphPixels {
  ink: Uint8Array
  /** Palette index per pixel. Null draws the ink in the default color. */
  indices: Uint8Array | null
}

export function snapshotGlyph(font: FontInstance, index: number): GlyphPixels {
  const bpg = bytesPerGlyph(font)
  const size = font.glyphWidth.value * font.glyphHeight.value
  return {
    ink: font.fontData.value.slice(index * bpg, (index + 1) * bpg),
    indices: font.color.value?.pixels.slice(index * size, (index + 1) * size) ?? null,
  }
}

/** Replace glyphs, keeping ink and color in step and notifying subscribers once. */
export function writeGlyphs(font: FontInstance, glyphs: Iterable<readonly [number, GlyphPixels]>) {
  const w = font.glyphWidth.value
  const h = font.glyphHeight.value
  const bpg = bytesPerGlyph(font)
  const data = new Uint8Array(font.fontData.value)
  const color = cloneColor(font.color.value)
  for (const [index, { ink, indices }] of glyphs) {
    data.set(ink, index * bpg)
    color?.pixels.set(indices ?? defaultIndices(ink, w, h), index * w * h)
  }
  batch(() => {
    font.fontData.value = data
    font.color.value = color
  })
}

function transformPixels(transform: GlyphTransform, { ink, indices }: GlyphPixels, w: number, h: number) {
  const map = transform.map(ink, w, h)
  return { ink: mapInk(map, ink, w), indices: indices && mapIndices(map, indices), w: map.w, h: map.h }
}

// --- Command factories ---

function execRotateGlyphs(
  font: FontInstance, indices: number[], transform: GlyphTransform, name: string,
) {
  const w = font.glyphWidth.value
  const h = font.glyphHeight.value

  const befores = new Map<number, GlyphPixels>()
  const afters = new Map<number, GlyphPixels>()
  const newLive = new Map<number, RotationLive>()
  for (const idx of indices) {
    const before = snapshotGlyph(font, idx)
    befores.set(idx, before)
    const prev = font.glyphRotationLive.get(idx)
    const source = prev ? { ink: prev.data, indices: prev.indices ?? null } : before
    const r = transformPixels(transform, source, prev?.w ?? w, prev?.h ?? h)
    newLive.set(idx, { data: r.ink, w: r.w, h: r.h, indices: r.indices })
    afters.set(idx, {
      ink: clipGlyphBytes(r.ink, r.w, r.h, w, h),
      indices: r.indices && clipGlyphIndices(r.indices, r.w, r.h, w, h),
    })
  }
  const prevLive = snapshotRotationLive(font, indices)

  const cmd: UndoCommand = {
    name,
    execute() {
      writeGlyphs(font, afters)
      restoreRotationLive(font, indices, newLive)
      markDirty(font)
    },
    undo() {
      writeGlyphs(font, befores)
      restoreRotationLive(font, indices, prevLive)
      markDirty(font)
    },
  }
  cmd.execute()
  font.undoHistory.push(cmd)
}

export function execTransformGlyph(
  font: FontInstance, index: number,
  transformFn: GlyphTransform, name: string,
) {
  if (isRotation(transformFn)) {
    execRotateGlyphs(font, [index], transformFn, name)
    return
  }
  const w = font.glyphWidth.value
  const h = font.glyphHeight.value
  const before = snapshotGlyph(font, index)
  const after = transformPixels(transformFn, before, w, h)
  const prevLive = snapshotRotationLive(font, [index])
  const cmd: UndoCommand = {
    name,
    execute() {
      writeGlyphs(font, [[index, after]])
      font.glyphRotationLive.delete(index)
      markDirty(font)
    },
    undo() {
      writeGlyphs(font, [[index, before]])
      restoreRotationLive(font, [index], prevLive)
      markDirty(font)
    },
  }
  cmd.execute()
  font.undoHistory.push(cmd)
}

export function execTransformSelection(
  font: FontInstance,
  transformFn: GlyphTransform, name: string,
) {
  const indices = [...font.selectedGlyphs.value]
  if (isRotation(transformFn)) {
    execRotateGlyphs(font, indices, transformFn, name)
    return
  }
  const w = font.glyphWidth.value
  const h = font.glyphHeight.value
  const befores = indices.map(i => [i, snapshotGlyph(font, i)] as const)
  const afters = befores.map(([i, b]) => [i, transformPixels(transformFn, b, w, h)] as const)
  const prevLive = snapshotRotationLive(font, indices)
  const cmd: UndoCommand = {
    name,
    execute() {
      writeGlyphs(font, afters)
      for (const idx of indices) font.glyphRotationLive.delete(idx)
      markDirty(font)
    },
    undo() {
      writeGlyphs(font, befores)
      restoreRotationLive(font, indices, prevLive)
      markDirty(font)
    },
  }
  cmd.execute()
  font.undoHistory.push(cmd)
}

export function execClearGlyph(font: FontInstance, index: number) {
  const bpg = bytesPerGlyph(font)
  const before = snapshotGlyph(font, index)
  const prevLive = snapshotRotationLive(font, [index])
  const cmd: UndoCommand = {
    name: 'Clear',
    execute() {
      writeGlyphs(font, [[index, { ink: new Uint8Array(bpg), indices: null }]])
      font.glyphRotationLive.delete(index)
      markDirty(font)
    },
    undo() {
      writeGlyphs(font, [[index, before]])
      restoreRotationLive(font, [index], prevLive)
      markDirty(font)
    },
  }
  cmd.execute()
  font.undoHistory.push(cmd)
}

/**
 * Blank every glyph in `indices` in one undoable step. With `remove` the glyphs
 * are also deleted: their per-glyph metadata (advance width etc.) and
 * "populated" mark are dropped too, so a slot outside the active charset's
 * range no longer shows up in the grid (see glyphVisibility.ts).
 */
function execClearIndices(font: FontInstance, indices: number[], name: string, remove: boolean) {
  if (indices.length === 0) return
  const bpg = bytesPerGlyph(font)
  const befores = indices.map(i => [i, snapshotGlyph(font, i)] as const)
  const blank: GlyphPixels = { ink: new Uint8Array(bpg), indices: null }
  const prevLive = snapshotRotationLive(font, indices)
  const prevMeta = font.glyphMeta.value
  const prevPop = font.populatedGlyphs.value
  const cmd: UndoCommand = {
    name,
    execute() {
      writeGlyphs(font, indices.map(i => [i, blank]))
      for (const idx of indices) font.glyphRotationLive.delete(idx)
      if (remove) {
        if (prevMeta) {
          const meta = [...prevMeta]
          for (const idx of indices) if (idx < meta.length) meta[idx] = null
          font.glyphMeta.value = meta
        }
        if (prevPop) {
          const pop = new Set(prevPop)
          for (const idx of indices) pop.delete(idx)
          font.populatedGlyphs.value = pop
        }
      }
      markDirty(font)
    },
    undo() {
      writeGlyphs(font, befores)
      restoreRotationLive(font, indices, prevLive)
      if (remove) {
        font.glyphMeta.value = prevMeta
        font.populatedGlyphs.value = prevPop
      }
      markDirty(font)
    },
  }
  cmd.execute()
  font.undoHistory.push(cmd)
}

/** Blank the pixels of every selected glyph (they stay in the grid). */
export function execClearSelection(font: FontInstance) {
  execClearIndices(font, [...font.selectedGlyphs.value], 'Clear', false)
}

/** Delete every selected glyph: blank it and drop its metadata/populated mark. */
export function execDeleteSelection(font: FontInstance) {
  execClearIndices(font, [...font.selectedGlyphs.value], 'Delete', true)
}

export function execPasteGlyph(font: FontInstance, index: number, text: string): boolean {
  const w = font.glyphWidth.value
  const h = font.glyphHeight.value
  const bpr = bytesPerRow(font)
  const bpg = bytesPerGlyph(font)
  const rows = text.split(/\r?\n/)
  if (rows.length !== h) return false
  const re = new RegExp(`^[ *]{${w}}$`)
  if (!rows.every(r => r.length === w && re.test(r))) return false
  const before = snapshotGlyph(font, index)
  const ink = new Uint8Array(bpg)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (rows[y][x] === '*') {
        setBit(ink, y * bpr, x)
      }
    }
  }
  const after: GlyphPixels = { ink, indices: null }
  const prevLive = snapshotRotationLive(font, [index])
  const cmd: UndoCommand = {
    name: 'Paste',
    execute() {
      writeGlyphs(font, [[index, after]])
      font.glyphRotationLive.delete(index)
      markDirty(font)
    },
    undo() {
      writeGlyphs(font, [[index, before]])
      restoreRotationLive(font, [index], prevLive)
      markDirty(font)
    },
  }
  cmd.execute()
  font.undoHistory.push(cmd)
  return true
}

export function execCopyRange(
  font: FontInstance, srcStart: number, srcEnd: number, dstStart: number, name: string,
) {
  const s = font.startChar.value
  const bpg = bytesPerGlyph(font)
  const count = bpg > 0 ? Math.floor(font.fontData.value.length / bpg) : 0
  const befores: [number, GlyphPixels][] = []
  const copies: [number, GlyphPixels][] = []
  for (let c = srcStart; c <= srcEnd; c++) {
    const srcIdx = c - s
    const dstIdx = (dstStart + (c - srcStart)) - s
    if (srcIdx >= 0 && srcIdx < count && dstIdx >= 0 && dstIdx < count) {
      befores.push([dstIdx, snapshotGlyph(font, dstIdx)])
      copies.push([dstIdx, snapshotGlyph(font, srcIdx)])
    }
  }
  const dstIndices = copies.map(([idx]) => idx)
  const prevLive = snapshotRotationLive(font, dstIndices)
  const cmd: UndoCommand = {
    name,
    execute() {
      writeGlyphs(font, copies)
      for (const idx of dstIndices) font.glyphRotationLive.delete(idx)
      markDirty(font)
    },
    undo() {
      writeGlyphs(font, befores)
      restoreRotationLive(font, dstIndices, prevLive)
      markDirty(font)
    },
  }
  cmd.execute()
  font.undoHistory.push(cmd)
}

// --- Paint stroke (live painting, commit on mouseup) ---

let pendingStroke: { font: FontInstance; index: number; before: GlyphPixels; prevLive: Map<number, RotationLive> } | null = null

export function beginPaintStroke(font: FontInstance, glyphIndex: number) {
  pendingStroke = {
    font,
    index: glyphIndex,
    before: snapshotGlyph(font, glyphIndex),
    prevLive: snapshotRotationLive(font, [glyphIndex]),
  }
}

export function commitPaintStroke(font: FontInstance) {
  if (!pendingStroke || pendingStroke.font !== font) { pendingStroke = null; return }
  const { index, before, prevLive } = pendingStroke
  const after = snapshotGlyph(font, index)
  pendingStroke = null
  // Don't push if nothing changed
  const changed = before.ink.some((b, i) => b !== after.ink[i]) ||
    before.indices?.some((b, i) => b !== after.indices?.[i])
  if (!changed) return
  // Assign new references so the pixel signals fire for all subscribers
  // (tiles, preview, localStorage persistence).  During the stroke itself,
  // setPixel mutated in place and only bumped paintVersion.
  writeGlyphs(font, [])
  font.glyphRotationLive.delete(index)
  markDirty(font)
  const cmd: UndoCommand = {
    name: 'Paint',
    execute() {
      writeGlyphs(font, [[index, after]])
      font.glyphRotationLive.delete(index)
      markDirty(font)
    },
    undo() {
      writeGlyphs(font, [[index, before]])
      restoreRotationLive(font, [index], prevLive)
      markDirty(font)
    },
  }
  font.undoHistory.push(cmd)
}

// --- Undo/Redo entry points ---

/**
 * Set per-glyph advance widths in one undoable step. `updates` maps glyph
 * indices to new advance values; glyphs without an entry keep theirs.
 */
export function execSetAdvances(font: FontInstance, updates: Map<number, number>, name = 'Set advances') {
  const len = glyphCount(font)
  const before = font.glyphMeta.value ? [...font.glyphMeta.value] : new Array(len).fill(null)
  const after = [...before]
  for (const [idx, adv] of updates) {
    const existing = after[idx]
    after[idx] = existing ? { ...existing, dwidth: [adv, 0] } : { dwidth: [adv, 0] }
  }
  const cmd: UndoCommand = {
    name,
    execute() {
      font.glyphMeta.value = after
      markDirty(font)
    },
    undo() {
      font.glyphMeta.value = before
      markDirty(font)
    },
  }
  cmd.execute()
  font.undoHistory.push(cmd)
}

export function undo(font: FontInstance): boolean {
  return font.undoHistory.undo()
}

export function redo(font: FontInstance): boolean {
  return font.undoHistory.redo()
}
