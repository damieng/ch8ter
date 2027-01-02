// localStorage persistence for fonts, containers, window layout, and preview state.

import { batch, effect, signal, untracked } from '@preact/signals'
import type { FontMeta, GlyphMeta } from './fileFormats/bdfParser'
import type { FontInstance, SavedShape, SpacingMode } from './fontModel'
import { createFont, uniqueId } from './fontModel'
import type { FontContainer, ContainerMeta } from './store'
import { type Charset, isCharset } from './charsets'
import { type OpenVariant, type Recipe, readRecipes, upgradeRecipe, validSettings } from './recipes'
import { glyphByteSize } from './bitUtils'
import { type FontColor, type PaletteColor, type Swatches, indexBits, packIndices, unpackIndices } from './fontColor'
import { calcAllMetrics, buildGlyphLookup } from './charMetrics'
import { type Closed, type MergedItem, type Shared, EditTracker, isClosed, mergeLists, receiveFont, sharedValues } from './tabSync'

// --- Types ---

/** Palette indices packed to as few bits as the palette needs, then base64. */
export interface StoredColor {
  pixels: string
  palette: PaletteColor[]
  /** In fonts stored before every entry could follow the text color: the one that did. */
  textColor?: number | null
  swatches?: Swatches
}

export interface StoredFont {
  /** Also exported, so that previews can be remapped on import. */
  id?: string
  /** When it was last edited. Absent in saves from before tabs were kept in step. */
  edited?: number
  fileName: string
  fontName?: string
  startChar: number
  fontData: string // base64
  /** Absent for a mono font. Builds that predate it open the font without color. */
  color?: StoredColor
  /** Unsaved changes at the time of storing. Absent means clean. */
  dirty?: boolean
  /** Pixels as last saved to a file (base64), kept only while dirty. */
  savedData?: string
  /** Size and glyph metadata as last saved, kept only while dirty. */
  savedShape?: SavedShape
  savedColor?: StoredColor
  unsavedProps?: boolean
  glyphWidth?: number
  glyphHeight?: number
  baseline?: number
  ascender?: number
  capHeight?: number
  xHeight?: number
  numericHeight?: number
  descender?: number
  meta?: FontMeta | null
  encodings?: number[] | null
  glyphMeta?: (GlyphMeta | null)[] | null
  populatedGlyphs?: number[] | null
  hideEmpty?: boolean
  hideOutOfRange?: boolean
  spacing?: SpacingMode
  tracking?: number
  sourceContainerId?: string
  charIndex?: (number | undefined)[]
  /** Codepage key this font's byte positions map through. Absent in older saves. */
  charset?: string
  /** Whether the tracking glyph editor window was open. */
  editorOpen?: boolean
  /** Window id of the tracking editor (changes after a double-click spawns a new one). */
  trackerId?: string
  /** Extra glyph editors, each pinned to one glyph. */
  pinnedEditors?: { id: string; glyph: number }[]
  /** Settings in the Restyle Font window, when it was open. */
  variant?: OpenVariant
}

export interface WindowRect {
  x: number
  y: number
  w: number
  h: number
  /** Collapsed to a desktop icon. x/y/w/h keep the restored window geometry. */
  minimized?: boolean
  /** Minimized only because its font's grid window was: no icon of its own, restored with the grid. */
  hiddenWithParent?: boolean
  /** Desktop position of the icon while minimized. */
  iconX?: number
  iconY?: number
}

export interface StoredPreview {
  id: string
  fontId: string
  selectedFontId?: string
  textKey?: string
  zoom?: number
  systemIdx?: number
  fg?: string
  bg?: string
  proportional?: boolean
  lineHeight?: number
}

interface StoredLayout {
  windows: Record<string, WindowRect>
  previews: StoredPreview[]
  focusedId: string
}

/** Portable bundle of everything the app persists. */
export interface WorkspaceFile {
  app: 'ch8ter'
  version: 1
  exported: string
  fonts: StoredFont[]
  containers: StoredContainer[]
  layout: StoredLayout
  /** Active codepage key (e.g. 'cpm'). Absent in files exported before it was recorded. */
  charset?: string
  /** Saved recipes of Restyle Font. Empty for files exported before they were included. */
  recipes: Recipe[]
}

// --- Storage keys ---

const STORAGE_KEY = 'ch8ter-fonts'
const LAYOUT_KEY = 'ch8ter-layout'
const CONTAINER_KEY = 'ch8ter-containers'
/** When recently closed fonts and containers were closed, by id. */
const CLOSED_KEY = 'ch8ter-closed'
/** The tab used last, whose window layout is the one that is saved. */
const ACTIVE_KEY = 'ch8ter-active-tab'

// --- Writing ---

/** True from the moment autosave starts failing until the user has been told, or it works again. */
export const autosaveWarning = signal(false)

/** Keys whose last write failed, with what to write when there is room again and how much the other keys held then. */
const failing = new Map<string, { read: () => unknown; others: number }>()

/** What each key was last asked to hold. */
const latest = new Map<string, () => unknown>()

/** Ignore pending autosaves until the reset reloads this tab. Closures still go through saveClosed. */
let resetting = false

export function clearCh8terStorage() {
  const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i))
  for (const key of keys) if (key?.startsWith('ch8ter-')) localStorage.removeItem(key)
  // Other tabs ignore missing lists. Publish empty ones now, before reload cancels the container timer.
  failing.clear()
  for (const key of sharedLists.keys()) store(key, () => [])
  resetting = true
}

/** Characters that the keys other than this one take up. Infinite when storage can't be read. */
function othersSize(key: string): number {
  let size = 0
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const other = localStorage.key(i)!
      if (other !== key) size += other.length + (localStorage.getItem(other)?.length ?? 0)
    }
  } catch {
    return Infinity
  }
  return size
}

function write(key: string, read: () => unknown): boolean {
  try {
    sharedLists.get(key)?.receive()
    const json = JSON.stringify(read())
    localStorage.setItem(key, json)
    if (sharedLists.has(key)) lastSeen.set(key, json)
    failing.delete(key)
    return true
  } catch (e) {
    if (failing.size === 0) {
      console.warn('Autosave failed:', e)
      autosaveWarning.value = true
    }
    failing.set(key, { read, others: othersSize(key) })
    return false
  }
}

/**
 * Write one key without ever throwing. Browsers allow about 5 million
 * characters for a whole site, which a couple of large fonts exceed. This runs
 * inside effects, so an error would surface in whatever code changed a font, or
 * stop the app from starting. A failed write leaves the previous save in place
 * and is tried again after another write once the other keys take up less room.
 * Until then it would fail again, and large fonts take long to prepare.
 */
function store(key: string, read: () => unknown) {
  if (resetting) return
  latest.set(key, read)
  if (!write(key, read)) return
  for (const [other, { read: readOther, others }] of [...failing]) if (othersSize(other) < others) write(other, readOther)
  if (failing.size === 0) autosaveWarning.value = false
}

// --- Several tabs ---
//
// The fonts and containers are the same in every tab. Saving first merges in
// what other tabs saved, and the browser tells the others about it. Windows are
// each tab's own.

interface SharedList {
  /** Merge in what another tab saved. True when the saved list misses something. */
  receive(): boolean
  save(): void
}

const sharedLists = new Map<string, SharedList>()

/** What each shared list in storage held when this tab last read or wrote it. */
const lastSeen = new Map<string, string | null>()

/** True while applying another tab's changes, which that tab has saved already. */
let receiving = false

const MAX_CLOSED = 500
const closed: Closed = new Map()

/** Add what other tabs closed. True when the saved list has everything that this tab knows. */
function readClosed(): boolean {
  let saved: Record<string, number> = {}
  try {
    saved = JSON.parse(localStorage.getItem(CLOSED_KEY) ?? '{}') ?? {}
  } catch {
    // Damaged, so written again with the next one closed
  }
  for (const [id, time] of Object.entries(saved)) {
    if (typeof time === 'number') closed.set(id, Math.max(time, closed.get(id) ?? 0))
  }
  return [...closed].every(([id, time]) => saved[id] === time)
}

function saveClosed() {
  if (readClosed()) return
  const recent = [...closed].sort((a, b) => b[1] - a[1]).slice(0, MAX_CLOSED)
  closed.clear()
  for (const [id, time] of recent) closed.set(id, time)
  write(CLOSED_KEY, () => Object.fromEntries(closed))
}

function shareList<T extends Shared, S extends Shared>(key: string, list: {
  get: () => T[]
  set: (items: T[]) => void
  /** Open an item from another tab, or bring this tab's up to date. */
  take: (theirs: S, mine: T | undefined) => T
  save: () => void
  tracker: EditTracker<T>
}) {
  function apply(items: MergedItem<T, S>[]) {
    const next: T[] = []
    for (const { mine, theirs } of items) {
      try {
        next.push(theirs ? list.take(theirs, mine) : mine!)
      } catch (e) {
        console.warn('Failed to read a change from another tab:', e)
        if (mine) next.push(mine)
      }
    }
    list.tracker.accept(next)
    const current = list.get()
    if (next.length !== current.length || next.some((item, i) => item !== current[i])) list.set(next)
  }

  sharedLists.set(key, {
    receive: () => untracked(() => {
      const raw = localStorage.getItem(key)
      readClosed()
      const mine = list.get()
      // Cleared storage closes nothing. The fonts are written again with the next change
      if (raw === null || raw === lastSeen.get(key) && !mine.some(item => isClosed(item, closed))) return false
      lastSeen.set(key, raw)
      let theirs: S[]
      try {
        theirs = JSON.parse(raw)
        if (!Array.isArray(theirs)) return false
      } catch {
        return false
      }
      const { items, behind } = mergeLists(mine, theirs, closed)
      const wasReceiving = receiving
      receiving = true
      try {
        batch(() => apply(items))
      } finally {
        receiving = wasReceiving
      }
      return behind
    }),
    save: list.save,
  })
}

/** Stamp what this tab edited and record what it closed. */
function noteEdits<T extends Shared>(tracker: EditTracker<T>, items: T[]) {
  if (tracker.update(items, closed)) saveClosed()
}

const tabId = uniqueId('tab')
/** Storage is too full to say which tab is in use, so there is no telling them apart. */
let unclaimed = false

function isActiveTab(): boolean {
  const active = localStorage.getItem(ACTIVE_KEY)
  return unclaimed || active === null || active === tabId
}

function claimActiveTab() {
  try {
    localStorage.setItem(ACTIVE_KEY, tabId)
    unclaimed = false
  } catch {
    unclaimed = true
  }
}

function receiveAll() {
  for (const list of sharedLists.values()) if (list.receive()) list.save()
}

/** The user has turned to this tab, so its windows are the ones to come back to. */
function useThisTab() {
  receiveAll()
  if (isActiveTab()) return
  claimActiveTab()
  for (const key of [STORAGE_KEY, LAYOUT_KEY]) {
    const read = latest.get(key)
    if (read) store(key, read)
  }
}

/** Follow what other tabs save from now on. */
export function setupTabSync() {
  // A tab opened in the background waits for its turn
  if (typeof document === 'undefined' || document.hasFocus()) claimActiveTab()
  if (typeof addEventListener === 'undefined') return
  addEventListener('storage', ({ key }: StorageEvent) => {
    // The list without the closed items is still to come
    if (key === CLOSED_KEY) for (const list of sharedLists.values()) list.receive()
    const list = key !== null && sharedLists.get(key)
    if (list && list.receive()) {
      saveClosed()
      list.save()
    }
  })
  // A tab the browser had suspended may have missed some changes
  addEventListener('focus', useThisTab)
  addEventListener('pageshow', receiveAll)
}

// --- Base64 helpers ---

function toBase64(data: Uint8Array): string {
  const chunks: string[] = []
  const CHUNK = 8192
  for (let i = 0; i < data.length; i += CHUNK) {
    chunks.push(String.fromCharCode(...data.subarray(i, Math.min(i + CHUNK, data.length))))
  }
  return btoa(chunks.join(''))
}

function fromBase64(b64: string): Uint8Array {
  let binary: string
  try {
    binary = atob(b64)
  } catch {
    throw new Error('Corrupted font data in localStorage (invalid base64)')
  }
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function toStoredColor(color: FontColor | null): StoredColor | undefined {
  return color
    ? { ...color, pixels: toBase64(packIndices(color.pixels, indexBits(color.palette.length))) }
    : undefined
}

function fromStoredColor(s: StoredColor | undefined, dataLength: number, w: number, h: number): FontColor | null {
  if (!s || !Array.isArray(s.palette) || s.palette.length < 2) return null
  const count = Math.ceil(dataLength / glyphByteSize(w, h))
  return {
    ...Array.isArray(s.swatches?.colors) ? { swatches: s.swatches } : {},
    pixels: unpackIndices(fromBase64(s.pixels), indexBits(s.palette.length), count * w * h),
    palette: s.palette.map((c, i) => i === s.textColor ? { ...c, rgba: (c.rgba | 255) >>> 0, text: true } : c),
  }
}

// --- Restoring ---

/** Names of saved items that could not be read at startup, until the user has been told. */
export const restoreWarning = signal<string[]>([])

/**
 * Rebuild everything saved under a key. One unreadable item must not take the
 * others with it, because the next autosave replaces them all. Unreadable ones
 * are set aside under a key of their own.
 */
function restoreAll<S extends Shared & { fileName: string }, T>(key: string, rebuild: (stored: S) => T): { stored: S; value: T }[] {
  const restored: { stored: S; value: T }[] = []
  let raw: string | null = null
  try {
    raw = localStorage.getItem(key)
    lastSeen.set(key, raw)
    if (!raw) return restored
    const items: S[] = JSON.parse(raw)
    if (!Array.isArray(items)) throw new Error('Not a list')
    readClosed()
    const damaged: S[] = []
    for (const stored of items) {
      if (stored && isClosed(stored, closed)) continue
      try {
        restored.push({ stored, value: rebuild(stored) })
      } catch (e) {
        console.warn(`Failed to restore an item of ${key}:`, e)
        damaged.push(stored)
      }
    }
    if (damaged.length > 0) setAside(key, damaged, damaged.map(s => String(s?.fileName ?? 'Unnamed')))
  } catch (e) {
    console.warn(`Failed to restore ${key}:`, e)
    if (raw) setAside(key, raw, [key === STORAGE_KEY ? 'All fonts' : 'All containers'])
  }
  return restored
}

function setAside(key: string, damaged: unknown, names: string[]) {
  restoreWarning.value = [...restoreWarning.value, ...names]
  // Tried again after the next autosave if there is no room yet
  write(`${key}-damaged`, () => damaged)
}

// --- Font persistence ---

/** Rebuild a FontInstance from its stored form, with a new id unless one is given. */
export function fontFromStored(
  s: StoredFont, { id, fallbackCharset }: { id?: string; fallbackCharset?: Charset } = {},
): FontInstance {
  const data = fromBase64(s.fontData)
  const font = createFont(
    data,
    s.fileName,
    s.startChar,
    s.glyphWidth ?? 8,
    s.glyphHeight ?? 8,
    {
      meta: s.meta ?? undefined,
      encodings: s.encodings ?? undefined,
      baseline: s.baseline,
      glyphMeta: s.glyphMeta ?? undefined,
      spacing: s.spacing ?? 'monospace',
      tracking: s.tracking ?? 0,
      // Saved before codepages were per font: fall back to the remembered default
      charset: isCharset(s.charset) ? s.charset : fallbackCharset,
      color: fromStoredColor(s.color, data.length, s.glyphWidth ?? 8, s.glyphHeight ?? 8),
      id,
    },
  )
  font.edited = s.edited ?? 0
  if (s.fontName) font.fontName.value = s.fontName
  if (s.populatedGlyphs) font.populatedGlyphs.value = new Set(s.populatedGlyphs)
  if (s.hideEmpty != null) font.hideEmpty.value = s.hideEmpty
  if (s.hideOutOfRange != null) font.hideOutOfRange.value = s.hideOutOfRange
  if (s.sourceContainerId) font.sourceContainerId = s.sourceContainerId
  if (s.charIndex) font.charIndex!.value = s.charIndex
  // Glyph editor windows. Their ids embed the font's old id, so carry them over to its new one
  const editorPrefix = s.id ? `editor-${s.id}` : null
  const remapEditorId = (id: string) =>
    editorPrefix && id.startsWith(editorPrefix) ? `editor-${font.id}${id.slice(editorPrefix.length)}` : id
  if (s.editorOpen) font.editorOpen.value = true
  if (s.trackerId) font.trackerId.value = remapEditorId(s.trackerId)
  if (s.pinnedEditors) font.pinnedEditors.value = s.pinnedEditors.map(p => ({ id: remapEditorId(p.id), glyph: p.glyph }))
  const variant: OpenVariant | undefined = s.variant && upgradeRecipe(s.variant)
  if (variant && validSettings(variant) && ['string', 'undefined'].includes(typeof variant.from)) font.variant.value = variant
  font.savedSnapshot.value = s.savedData != null ? fromBase64(s.savedData) : new Uint8Array(data)
  font.dirty.value = s.dirty ?? false
  if (s.savedShape) font.savedShape.value = s.savedShape
  if (s.dirty) {
    const { width, height } = font.savedShape.value
    font.savedColor.value = fromStoredColor(s.savedColor, font.savedSnapshot.value.length, width, height)
  }
  font.unsavedProps.value = s.unsavedProps ?? false
  if (s.ascender != null) font.ascender.value = s.ascender
  if (s.capHeight != null) font.capHeight.value = s.capHeight
  if (s.xHeight != null) font.xHeight.value = s.xHeight
  if (s.numericHeight != null) font.numericHeight.value = s.numericHeight
  if (s.descender != null) font.descender.value = s.descender
  // Auto-calc metrics if not stored
  if (s.ascender == null) {
    const w = s.glyphWidth ?? 8
    const h = s.glyphHeight ?? 8
    const bpg = glyphByteSize(w, h)
    const count = bpg > 0 ? Math.floor(data.length / bpg) : 0
    const lookup = buildGlyphLookup(s.startChar, count, font.charset.value)
    const m = calcAllMetrics(data, s.startChar, w, h, lookup)
    font.ascender.value = m.ascender
    font.capHeight.value = m.capHeight
    font.xHeight.value = m.xHeight
    font.numericHeight.value = m.numericHeight
    font.descender.value = m.descender
  }
  return font
}

/**
 * Restore fonts from localStorage under the ids that other tabs know them by.
 * Older saves have ids that aren't unique, so those fonts get new ones. `idMap`
 * maps each font's saved id to the one it has now (for remapping layouts/previews).
 */
export function loadFontsFromStorage(): { fonts: FontInstance[]; idMap: Map<string, string>; editorKeys: Set<string> } | null {
  const used = new Set<string>()
  const restored = restoreAll(STORAGE_KEY, (s: StoredFont) => {
    const font = fontFromStored(s, { id: s.edited !== undefined && s.id && !used.has(s.id) ? s.id : undefined })
    used.add(font.id)
    return font
  })
  if (restored.length === 0) return null
  const idMap = new Map<string, string>()
  for (const { stored, value } of restored) if (stored.id) idMap.set(stored.id, value.id)
  return { fonts: restored.map(r => r.value), idMap, editorKeys: savedEditorKeys(restored.map(r => r.stored)) }
}

/** Serialize font instances to their storable form. */
export function toStoredFonts(fontList: FontInstance[]): StoredFont[] {
  return fontList.map(f => ({
    id: f.id,
    edited: f.edited,
    fileName: f.fileName.value,
    fontName: f.fontName.value || undefined,
    startChar: f.startChar.value,
    fontData: toBase64(f.fontData.value),
    color: toStoredColor(f.color.value),
    dirty: f.dirty.value || undefined,
    savedData: f.dirty.value ? toBase64(f.savedSnapshot.value) : undefined,
    savedShape: f.dirty.value ? f.savedShape.value : undefined,
    savedColor: f.dirty.value ? toStoredColor(f.savedColor.value) : undefined,
    unsavedProps: f.unsavedProps.value || undefined,
    glyphWidth: f.glyphWidth.value,
    glyphHeight: f.glyphHeight.value,
    baseline: f.baseline.value,
    ascender: f.ascender.value,
    capHeight: f.capHeight.value,
    xHeight: f.xHeight.value,
    numericHeight: f.numericHeight.value,
    descender: f.descender.value,
    meta: f.meta.value,
    encodings: f.encodings.value,
    glyphMeta: f.glyphMeta.value,
    populatedGlyphs: f.populatedGlyphs.value ? [...f.populatedGlyphs.value] : null,
    hideEmpty: f.hideEmpty.value,
    hideOutOfRange: f.hideOutOfRange.value,
    spacing: f.spacing.value,
    tracking: f.tracking.value,
    sourceContainerId: f.sourceContainerId,
    charIndex: f.charIndex?.value,
    charset: f.charset.value,
    editorOpen: f.editorOpen.value,
    trackerId: f.trackerId.value,
    pinnedEditors: f.pinnedEditors.value.map(e => ({ id: e.id, glyph: e.glyph })),
    variant: f.variant.value ?? undefined,
  }))
}

// --- Layout persistence ---

export function loadLayoutFromStorage(): StoredLayout | null {
  try {
    const raw = localStorage.getItem(LAYOUT_KEY)
    if (!raw) return null
    return JSON.parse(raw)
  } catch (e) {
    console.warn('Failed to restore layout from localStorage:', e)
    return null
  }
}

export function saveLayoutToStorage(
  windows: Record<string, WindowRect>,
  previews: { id: string; fontId: string }[],
  storedPreviewSettings: StoredPreview[],
  focusedId: string,
) {
  const read = () => toStoredLayout(windows, previews, storedPreviewSettings, focusedId)
  if (isActiveTab()) store(LAYOUT_KEY, read)
  else latest.set(LAYOUT_KEY, read)
}

/** Serialize layout state to its storable form. */
export function toStoredLayout(
  windows: Record<string, WindowRect>,
  previews: { id: string; fontId: string }[],
  storedPreviewSettings: StoredPreview[],
  focusedId: string,
): StoredLayout {
  return {
    windows,
    previews: previews.map(p => {
      const stored = storedPreviewSettings.find(s => s.id === p.id)
      return { id: p.id, fontId: p.fontId, ...stored }
    }),
    focusedId,
  }
}

// --- Remapping layout keys after fonts get fresh runtime ids ---

const FONT_WINDOW_KEY = /^(grid|editor|variant)-(font-\d+)(-.*)?$/

/**
 * Window layouts are keyed by font ids ("grid-font-3"), but fonts are given
 * fresh ids when they are imported or restored from an older save. Rewrite the keys to
 * the new ids. Layouts of fonts that no longer exist are dropped, as are
 * layouts of extra glyph editors ("editor-font-3-2") unless they are listed in
 * `liveEditorKeys` (the editors saved with the fonts being restored), since
 * otherwise their layouts would only be applied to unrelated windows.
 * Keys that don't belong to a font (app pane, containers, previews) are kept,
 * except archive and library windows, which are not restored.
 */
export function remapWindowLayouts(
  windows: Record<string, WindowRect>,
  idMap: Map<string, string>,
  liveEditorKeys?: Set<string>,
): Record<string, WindowRect> {
  const out: Record<string, WindowRect> = {}
  for (const [key, rect] of Object.entries(windows)) {
    const mapped = remapWindowKey(key, idMap, liveEditorKeys)
    if (mapped !== null) out[mapped] = rect
  }
  return out
}

/** Remap one window key (also used for the focused window id); null if it should be dropped. */
export function remapWindowKey(key: string, idMap: Map<string, string>, liveEditorKeys?: Set<string>): string | null {
  // These windows are kept in memory only, so never outlive a reload
  if (key.startsWith('archive-') || key.startsWith('library-')) return null
  const m = FONT_WINDOW_KEY.exec(key)
  if (!m) return key
  const newId = idMap.get(m[2])
  if (!newId) return null
  if (m[3] && !liveEditorKeys?.has(key)) return null
  return `${m[1]}-${newId}${m[3] ?? ''}`
}

/** Old window ids of the tracking and extra glyph editors saved with these fonts. */
export function savedEditorKeys(stored: StoredFont[]): Set<string> {
  const keys = new Set<string>()
  for (const s of stored) {
    if (s.trackerId) keys.add(s.trackerId)
    for (const p of s.pinnedEditors ?? []) keys.add(p.id)
  }
  return keys
}

// --- Workspace export/import ---

/** Bundle all persisted state into a portable workspace file. */
export function buildWorkspaceFile(
  fontList: FontInstance[],
  containerList: FontContainer[],
  windows: Record<string, WindowRect>,
  previews: { id: string; fontId: string }[],
  storedPreviewSettings: StoredPreview[],
  focusedId: string,
  recipes: Recipe[],
  charset?: string,
): WorkspaceFile {
  return {
    app: 'ch8ter',
    version: 1,
    exported: new Date().toISOString(),
    fonts: toStoredFonts(fontList),
    containers: toStoredContainers(containerList),
    layout: toStoredLayout(windows, previews, storedPreviewSettings, focusedId),
    charset,
    recipes,
  }
}

/** Parse and validate a workspace file's JSON. */
export function parseWorkspaceFile(json: string): WorkspaceFile {
  const file = JSON.parse(json)
  if (!file || file.app !== 'ch8ter' || typeof file.version !== 'number') {
    throw new Error('Not a Ch8ter workspace file')
  }
  if (file.version > 1) {
    throw new Error(`Workspace file version ${file.version} is newer than this app supports`)
  }
  // An invalid list must never be treated as a request to replace the workspace with an empty one.
  if (!Array.isArray(file.fonts) || !Array.isArray(file.containers) ||
      file.fonts.some((f: StoredFont) => typeof f?.fileName !== 'string' || typeof f.fontData !== 'string' || !Number.isInteger(f.startChar)) ||
      file.containers.some((c: StoredContainer) => typeof c?.id !== 'string' || typeof c.fileName !== 'string' || !Array.isArray(c.fonts))) {
    throw new Error('Invalid workspace fonts or containers')
  }
  const layout = file.layout ?? {}
  const { windows = {}, previews = [], focusedId = '' } = layout
  if (typeof layout !== 'object' || Array.isArray(layout) ||
      !windows || typeof windows !== 'object' || Array.isArray(windows) ||
      Object.values(windows).some(rect => !rect || typeof rect !== 'object' || Array.isArray(rect)) ||
      typeof focusedId !== 'string' || !Array.isArray(previews) ||
      previews.some((p: StoredPreview) => typeof p?.id !== 'string' || typeof p.fontId !== 'string' ||
        (p.textKey != null && typeof p.textKey !== 'string'))) {
    throw new Error('Invalid workspace window or preview layout')
  }
  return {
    app: 'ch8ter',
    version: 1,
    exported: typeof file.exported === 'string' ? file.exported : '',
    fonts: file.fonts,
    containers: file.containers,
    layout: { windows, previews, focusedId },
    charset: typeof file.charset === 'string' ? file.charset : undefined,
    recipes: readRecipes(file.recipes),
  }
}

// --- Auto-save effect for fonts ---

export function setupFontAutoSave(getFonts: () => FontInstance[], setFonts: (fonts: FontInstance[]) => void) {
  const tracker = new EditTracker(sharedValues)
  const save = () => store(STORAGE_KEY, () => untracked(() => toStoredFonts(getFonts())))
  shareList<FontInstance, StoredFont>(STORAGE_KEY, {
    get: getFonts,
    set: setFonts,
    save,
    tracker,
    take(theirs, mine) {
      // Its editors are open in the other tab, not here
      const font = fontFromStored({
        ...theirs, editorOpen: false, trackerId: undefined, pinnedEditors: undefined, variant: undefined,
      }, { id: theirs.id })
      if (!mine) return font
      receiveFont(mine, font)
      return mine
    },
  })
  effect(() => {
    const allFonts = getFonts()
    for (const f of allFonts) {
      // Everything that is saved. Saving to a file changes only some of these,
      // and must still be recorded
      sharedValues(f)
      f.hideEmpty.value
      f.hideOutOfRange.value
      f.editorOpen.value
      f.trackerId.value
      f.pinnedEditors.value
      f.variant.value
    }
    if (receiving) return
    untracked(() => {
      noteEdits(tracker, allFonts)
      save()
    })
  })
}

// --- Container persistence ---

export interface StoredContainerFont {
  label: string
  codepage: number
  deviceName: string
  deviceType: number
  startChar: number
  width: number
  height: number
  numChars: number
  fontData: string // base64
  color?: StoredColor
  baseline?: number
  meta?: FontMeta | null
  glyphMeta?: (GlyphMeta | null)[] | null
  populated?: number[] | null
  spacingMode?: SpacingMode
  /** Explicit codepage key (e.g. 'zx'), overriding the cp<codepage> guess. */
  charsetKey?: string
}

export interface StoredContainer {
  originalPrc?: string // base64
  id: string
  /** When it was last edited. Absent in saves from before tabs were kept in step. */
  edited?: number
  fileName: string
  format: string
  meta: ContainerMeta | null
  fonts: StoredContainerFont[]
}

/** Rebuild a FontContainer from its stored form. */
export function containerFromStored(sc: StoredContainer): FontContainer {
  return {
    id: sc.id,
    edited: sc.edited,
    fileName: sc.fileName,
    format: sc.format,
    originalPrc: sc.originalPrc ? fromBase64(sc.originalPrc) : undefined,
    meta: sc.meta ?? null,
    fonts: sc.fonts.map(sf => {
      const fontData = fromBase64(sf.fontData)
      return {
        label: sf.label,
        codepage: sf.codepage,
        deviceName: sf.deviceName,
        deviceType: sf.deviceType ?? 1,
        startChar: sf.startChar ?? 0,
        width: sf.width,
        height: sf.height,
        numChars: sf.numChars,
        fontData,
        color: fromStoredColor(sf.color, fontData.length, sf.width, sf.height),
        baseline: sf.baseline,
        meta: sf.meta,
        glyphMeta: sf.glyphMeta,
        populated: sf.populated ? new Set(sf.populated) : null,
        spacingMode: sf.spacingMode,
        charsetKey: sf.charsetKey,
      }
    }),
  }
}

export function loadContainersFromStorage(): FontContainer[] | null {
  const restored = restoreAll(CONTAINER_KEY, containerFromStored)
  return restored.length > 0 ? restored.map(r => r.value) : null
}

/** Serialize containers to their storable form. */
export function toStoredContainers(containerList: FontContainer[]): StoredContainer[] {
  return containerList.map(c => ({
    id: c.id,
    edited: c.edited ?? 0,
    fileName: c.fileName,
    format: c.format,
    originalPrc: c.originalPrc ? toBase64(c.originalPrc) : undefined,
    meta: c.meta,
    fonts: c.fonts.map(f => ({
      label: f.label,
      codepage: f.codepage,
      deviceName: f.deviceName,
      deviceType: f.deviceType,
      startChar: f.startChar,
      width: f.width,
      height: f.height,
      numChars: f.numChars,
      fontData: toBase64(f.fontData),
      color: toStoredColor(f.color ?? null),
      baseline: f.baseline,
      meta: f.meta,
      glyphMeta: f.glyphMeta,
      populated: f.populated ? [...f.populated] : null,
      spacingMode: f.spacingMode,
      charsetKey: f.charsetKey,
    })),
  }))
}

export function setupContainerAutoSave(getContainers: () => FontContainer[], setContainers: (containers: FontContainer[]) => void) {
  // A container is replaced when it changes
  const tracker = new EditTracker<FontContainer>(c => [c])
  const save = () => store(CONTAINER_KEY, () => untracked(() => toStoredContainers(getContainers())))
  shareList<FontContainer, StoredContainer>(CONTAINER_KEY, {
    get: getContainers,
    set: setContainers,
    save,
    tracker,
    take: containerFromStored,
  })
  let timer: ReturnType<typeof setTimeout> | null = null
  effect(() => {
    const all = getContainers()
    if (receiving) return
    noteEdits(tracker, all)
    if (timer) clearTimeout(timer)
    timer = setTimeout(save, 300)
  })
}

// --- Auto-save effect for layout ---

export function setupLayoutAutoSave(
  getWindows: () => Record<string, WindowRect>,
  getPreviews: () => { id: string; fontId: string }[],
  getStoredPreviews: () => StoredPreview[],
  getFocusedId: () => string,
) {
  let timer: ReturnType<typeof setTimeout> | null = null
  effect(() => {
    const windows = getWindows()
    const previews = getPreviews()
    const storedPreviewSettings = getStoredPreviews()
    const focusedId = getFocusedId()
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => saveLayoutToStorage(windows, previews, storedPreviewSettings, focusedId), 300)
  })
}
