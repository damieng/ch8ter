import { batch } from '@preact/signals'
import { type FontInstance, bytesPerGlyph, markDirty, glyphCount, newInkIndex } from './store'
import { getBit, setBit, bpr as calcBpr } from './bitUtils'
import { cloneColor, defaultIndices } from './fontColor'
import { type GlyphTransform, mapIndices, mapInk, rotateCWBytes, rotateCCWBytes } from './glyphTransforms'
import { parseGlyphText } from './glyphText'
import { type UndoCommand } from './undoStack'
import type { GlyphMeta } from './fileFormats/bdfParser'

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

function transformPixels(font: FontInstance, transform: GlyphTransform, { ink, indices }: GlyphPixels, w: number, h: number) {
  const map = transform.map(ink, w, h)
  return { ink: mapInk(map, ink, w), indices: indices && mapIndices(map, indices, newInkIndex(font)), w: map.w, h: map.h }
}

/** Replace the metadata of some glyphs. The others keep theirs, whatever it is by now. */
function writeGlyphMeta(font: FontInstance, entries: Iterable<readonly [number, GlyphMeta | null]>) {
  const meta: (GlyphMeta | null)[] = font.glyphMeta.value ? [...font.glyphMeta.value] : new Array(glyphCount(font)).fill(null)
  for (const [index, entry] of entries) meta[index] = entry
  font.glyphMeta.value = meta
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
    const r = transformPixels(font, transform, source, prev?.w ?? w, prev?.h ?? h)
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
  const after = transformPixels(font, transformFn, before, w, h)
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
  const afters = befores.map(([i, b]) => [i, transformPixels(font, transformFn, b, w, h)] as const)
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
  const prevMeta = font.glyphMeta.value && indices.map(i => [i, font.glyphMeta.value![i] ?? null] as const)
  const prevPop = indices.filter(i => font.populatedGlyphs.value?.has(i))

  /** Set or drop the "populated" mark of the deleted glyphs that had it. */
  function markPopulated(on: boolean) {
    if (!font.populatedGlyphs.value) return
    const pop = new Set(font.populatedGlyphs.value)
    for (const idx of prevPop) {
      if (on) pop.add(idx)
      else pop.delete(idx)
    }
    font.populatedGlyphs.value = pop
  }

  const cmd: UndoCommand = {
    name,
    execute() {
      writeGlyphs(font, indices.map(i => [i, blank]))
      for (const idx of indices) font.glyphRotationLive.delete(idx)
      if (remove) {
        if (prevMeta) writeGlyphMeta(font, indices.map(i => [i, null]))
        markPopulated(false)
      }
      markDirty(font)
    },
    undo() {
      writeGlyphs(font, befores)
      restoreRotationLive(font, indices, prevLive)
      if (remove) {
        if (prevMeta) writeGlyphMeta(font, prevMeta)
        markPopulated(true)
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
  const after: GlyphPixels | null = parseGlyphText(font, text)
  if (!after) return false
  const before = snapshotGlyph(font, index)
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

/** False when the stroke changed nothing, which leaves no undo step. */
export function commitPaintStroke(font: FontInstance): boolean {
  if (!pendingStroke || pendingStroke.font !== font) { pendingStroke = null; return false }
  const { index, before, prevLive } = pendingStroke
  const after = snapshotGlyph(font, index)
  pendingStroke = null
  // Don't push if nothing changed
  const changed = before.ink.some((b, i) => b !== after.ink[i]) ||
    before.indices?.some((b, i) => b !== after.indices?.[i])
  if (!changed) return false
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
  return true
}

// --- Advance widths ---

type Advance = GlyphMeta['dwidth']
interface AdvanceChange { index: number; before: Advance; after: Advance; superseded?: boolean }

let pendingAdvance: { font: FontInstance; index: number; before: Advance } | null = null

function equalAdvance(a: Advance, b: Advance) {
  return a?.[0] === b?.[0] && a?.[1] === b?.[1]
}

function pushAdvances(font: FontInstance, name: string, changes: AdvanceChange[]): UndoCommand {
  // Glyph Properties can change the same glyph without adding an undo step.
  // Merge just DWIDTH into the current record, leaving later edits intact.
  function apply(direction: 'before' | 'after') {
    const meta = font.glyphMeta.value
    const entries: [number, GlyphMeta | null][] = []
    for (const change of changes) {
      if (change.superseded) continue
      const current = meta?.[change.index]
      const expected = direction === 'before' ? change.after : change.before
      if (!equalAdvance(current?.dwidth, expected)) {
        // A later edit superseded this width. Redo must leave it alone too.
        change.superseded = true
        continue
      }
      const next = { ...current }
      if (change[direction]) next.dwidth = change[direction]
      else delete next.dwidth
      entries.push([change.index, Object.keys(next).length ? next : null])
    }
    if (entries.length) writeGlyphMeta(font, entries)
    markDirty(font)
  }
  const cmd = {
    name,
    execute() { apply('after') },
    undo() { apply('before') },
  }
  font.undoHistory.push(cmd)
  return cmd
}

/** Start dragging a glyph's advance guide, which sets it live through setGlyphAdvance. */
export function beginAdvanceDrag(font: FontInstance, index: number) {
  pendingAdvance = { font, index, before: font.glyphMeta.value?.[index]?.dwidth }
}

/** End the drag, as one undo step unless the advance is back where it was. */
export function commitAdvanceDrag(font: FontInstance) {
  const drag = pendingAdvance
  pendingAdvance = null
  if (!drag || drag.font !== font) return
  const { index, before } = drag
  const after = font.glyphMeta.value?.[index]?.dwidth
  if (equalAdvance(before, after)) return
  pushAdvances(font, 'Set advance', [{ index, before, after }])
}

/**
 * Set per-glyph advance widths in one undoable step. `updates` maps glyph
 * indices to new advance values; glyphs without an entry keep theirs.
 */
export function execSetAdvances(font: FontInstance, updates: Map<number, number>, name = 'Set advances') {
  const changes = Array.from(updates, ([index, width]): AdvanceChange => ({
    index, before: font.glyphMeta.value?.[index]?.dwidth, after: [width, 0],
  }))
  pushAdvances(font, name, changes).execute()
}

// --- Undo/Redo entry points ---

/** Whether the mouse is part way through drawing on the font or moving an advance guide. */
export function isEditing(font: FontInstance): boolean {
  return pendingStroke?.font === font || pendingAdvance?.font === font
}

/** Does nothing during a stroke, which would otherwise lose its color or its own undo step. */
export function undo(font: FontInstance): boolean {
  return !isEditing(font) && font.undoHistory.undo()
}

export function redo(font: FontInstance): boolean {
  return !isEditing(font) && font.undoHistory.redo()
}
