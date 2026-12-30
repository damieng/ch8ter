// Keeping several tabs of the app in step. They all save the same lists, so
// each merges what the others saved into its own instead of replacing it.
//
// Every item has the same id in all tabs and the time it was last edited. The
// latest edit wins. Closed items are remembered with the time too, because an
// item missing from a list could also be one its writer hadn't heard of yet.

import { batch } from '@preact/signals'
import { cloneColor, sameColor } from './fontColor'
import type { FontInstance } from './fontModel'
import { glyphCount, markDirty } from './fontOps'
import type { UndoCommand } from './undoStack'

// --- Merging ---

export interface Shared {
  id?: string
  /** When it was last edited, or 0. Absent in saves from before tabs were kept in step. */
  edited?: number
}

/** When each closed item was closed, by id. */
export type Closed = Map<string, number>

export function isClosed(item: Shared, closed: Closed): boolean {
  // Ids in older saves were reused, so they say nothing
  return item.edited !== undefined && (closed.get(item.id ?? '') ?? -1) >= item.edited
}

export interface MergedItem<T, S> {
  /** This tab's item, if it has it. */
  mine?: T
  /** What to replace it with, or to add. */
  theirs?: S
}

/**
 * Merge a list that another tab saved into this tab's. `behind` is true when
 * the saved list misses something that this tab knows.
 */
export function mergeLists<T extends Shared, S extends Shared>(
  mine: T[], theirs: S[], closed: Closed,
): { items: MergedItem<T, S>[]; behind: boolean } {
  const left = new Map(mine.filter(item => !isClosed(item, closed)).map(item => [item.id, item]))
  const items: MergedItem<T, S>[] = []
  let behind = false
  for (const item of theirs) {
    if (!item?.id || item.edited === undefined || isClosed(item, closed)) {
      behind = true
      continue
    }
    const own = left.get(item.id)
    left.delete(item.id)
    const ownEdit = own?.edited ?? 0
    if (own && ownEdit > item.edited) behind = true
    items.push(own && ownEdit >= item.edited ? { mine: own } : { mine: own, theirs: item })
  }
  for (const own of left.values()) items.push({ mine: own })
  return { items, behind: behind || left.size > 0 }
}

// --- Noticing edits ---

/**
 * Notices which items of a list this tab changed or closed since the last look.
 * `valuesOf` gives what counts as a change, compared by reference.
 */
export class EditTracker<T extends Shared> {
  private known = new Map<string, { item: T; values: readonly unknown[] }>()
  private valuesOf: (item: T) => readonly unknown[]
  constructor(valuesOf: (item: T) => readonly unknown[]) {
    this.valuesOf = valuesOf
  }

  /** Stamp the edited items and add the closed ones to `closed`. True when there were any. */
  update(items: T[], closed: Closed): boolean {
    const before = this.known
    this.accept(items)
    for (const item of items) {
      const old = before.get(item.id!)
      const { values } = this.known.get(item.id!)!
      const reopened = !old && isClosed(item, closed)
      if (reopened || old?.values.some((value, i) => value !== values[i])) {
        item.edited = Math.max(Date.now(), (item.edited ?? 0) + 1, (closed.get(item.id!) ?? 0) + 1)
      }
    }
    const gone = [...before].filter(([id]) => !this.known.has(id))
    // No earlier than its last edit, as an edit after closing brings an item back
    for (const [id, { item }] of gone) closed.set(id, Math.max(Date.now(), item.edited ?? 0))
    return gone.length > 0
  }

  /** Take the items as they are, without counting anything as an edit. */
  accept(items: T[]) {
    // New ones and those from older saves can be closed by other tabs from here on
    for (const item of items) item.edited ??= 0
    this.known = new Map(items.map(item => [item.id!, { item, values: this.valuesOf(item) }]))
  }
}

// --- Applying another tab's edit to an open font ---

/** What an edit in another tab can change and undo can take back. */
const CONTENT = [
  'fontData', 'color', 'glyphWidth', 'glyphHeight', 'startChar', 'fontName', 'meta', 'encodings', 'glyphMeta',
  'populatedGlyphs', 'charIndex', 'charset', 'spacing', 'tracking',
  'baseline', 'ascender', 'capHeight', 'xHeight', 'numericHeight', 'descender',
] as const
/** What goes with saving to a file, which undo leaves alone. */
const SAVED = ['fileName', 'dirty', 'unsavedProps', 'savedSnapshot', 'savedColor', 'savedShape'] as const

type Values = Partial<Record<typeof CONTENT[number] | typeof SAVED[number], unknown>>

const read = (font: FontInstance, keys: readonly (keyof Values)[]): Values =>
  Object.fromEntries(keys.map(key => [key, font[key]?.value]))

/** The parts of a font that tabs share. Which of its windows are open is up to each tab. */
export const sharedValues = (font: FontInstance): unknown[] => Object.values(read(font, [...CONTENT, ...SAVED]))

function sameValue(key: keyof Values, a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (key === 'color') return sameColor(a as FontInstance['color']['value'], b as FontInstance['color']['value'])
  if (a instanceof Uint8Array && b instanceof Uint8Array) return a.length === b.length && a.every((v, i) => v === b[i])
  const plain = (v: unknown) => JSON.stringify(v instanceof Set ? [...v] : v ?? null)
  return plain(a) === plain(b)
}

function write(font: FontInstance, values: Values) {
  const start = font.startChar.value
  const count = glyphCount(font)
  for (const key of Object.keys(values) as (keyof Values)[]) {
    const target = font[key] as { value: unknown } | undefined
    if (target) target.value = values[key]
  }
  if (!('fontData' in values)) return
  // Drawing changes these in place, which must not reach the copy kept for undo
  font.fontData.value = font.fontData.value.slice()
  font.color.value = cloneColor(font.color.value)
  font.glyphRotationLive.clear()
  if (font.startChar.value !== start || glyphCount(font) !== count) followGlyphs(font, start - font.startChar.value)
}

/** Keep the selection and the pinned editors on their glyphs when the font's range has changed. */
function followGlyphs(font: FontInstance, shift: number) {
  const count = glyphCount(font)
  const exists = (index: number) => index >= 0 && index < count
  const active = font.lastClickedGlyph.value + shift
  font.lastClickedGlyph.value = exists(active) ? active : 0
  font.selectedGlyphs.value = new Set([...font.selectedGlyphs.value].map(i => i + shift).filter(exists))
  font.pinnedEditors.value = font.pinnedEditors.value
    .map(e => ({ ...e, glyph: e.glyph + shift }))
    .filter(e => exists(e.glyph))
}

/** The last edit from another tab in each font's undo history, and how the font was before it. */
const lastReceived = new WeakMap<FontInstance, { cmd: UndoCommand; before: Values }>()

/**
 * Bring an open font up to date with a newer copy of it. The change is one step
 * in the undo history, which keeps the steps before it valid. Several in a row
 * share a step.
 */
export function receiveFont(font: FontInstance, newer: FontInstance) {
  const old = read(font, CONTENT)
  const after = read(newer, CONTENT)
  const changed = CONTENT.some(key => !sameValue(key, old[key], after[key]))
  batch(() => {
    write(font, changed ? { ...after, ...read(newer, SAVED) } : read(newer, SAVED))
    font.edited = newer.edited
  })
  if (!changed) return

  const last = lastReceived.get(font)
  const joins = last !== undefined && font.undoHistory.next('undo') === last.cmd
  const before = joins ? last.before : old
  const apply = (values: Values) => batch(() => {
    write(font, values)
    markDirty(font)
  })
  const cmd: UndoCommand = {
    name: 'Changes from another tab',
    execute: () => apply(after),
    undo: () => apply(before),
  }
  if (joins) font.undoHistory.replaceLast(cmd)
  else font.undoHistory.push(cmd)
  lastReceived.set(font, { cmd, before })
}
