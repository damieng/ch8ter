// Font libraries on the web: a published index file that holds the details and
// the data of every font, so that one request is enough to preview them all.
// docs/library-index.md describes the file.

import { loadFontFile } from './fontLoad'
import { loadResultSpec } from './openLoadResult'
import { variantData, variantName } from './createVariants'
import { createFont } from './fontModel'
import { type FontInstance, type OpenFontSpec, defaultCharset, openFont } from './store'

export interface LibrarySource {
  id: string
  name: string
  /** Address of the index file. Its server has to allow requests from other sites. */
  url: string
}

/** The libraries in the Open menu. */
export const LIBRARIES: LibrarySource[] = [
  { id: 'zx-origins', name: 'ZX Origins', url: 'https://damieng.com/typography/zx-origins/library.json' },
]

export const LIBRARY_APP = 'ch8ter-library'

export interface LibraryStyle {
  /** File name, whose extension says how to read the data. */
  file: string
  /** The font file in base64. */
  data: string
}

export interface Typeface {
  name: string
  category: string
  tags: string[]
  year?: number
  /** Page about the typeface. */
  url?: string
  /** At least one, the regular style first. */
  styles: LibraryStyle[]
}

export interface Library {
  /** Who made the fonts and what others may do with them. */
  credit: string
  links: { label: string; url: string }[]
  typefaces: Typeface[]
}

export interface LibraryFile extends Library {
  app: typeof LIBRARY_APP
  version: 1
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string' && value !== ''
/** Links come from another site, so only web pages may be linked to. */
const isWebAddress = (value: unknown): value is string => isText(value) && /^https?:\/\//i.test(value)

function readTypeface(value: unknown): Typeface | null {
  if (!isObject(value) || !isText(value.name) || !Array.isArray(value.styles)) return null
  const styles = value.styles.filter(isObject).flatMap(({ file, data }) => isText(file) && isText(data) ? [{ file, data }] : [])
  if (!styles.length) return null
  return {
    name: value.name,
    category: isText(value.category) ? value.category : '',
    tags: Array.isArray(value.tags) ? value.tags.filter(isText) : [],
    year: Number.isInteger(value.year) ? value.year as number : undefined,
    url: isWebAddress(value.url) ? value.url : undefined,
    styles,
  }
}

/** Check a library index and keep what is usable. */
export function parseLibrary(json: string): Library {
  let file: unknown
  try {
    file = JSON.parse(json)
  } catch {
    throw new Error('The library index is not valid JSON.')
  }
  if (!isObject(file) || file.app !== LIBRARY_APP) throw new Error('The file is not a ch8ter library index.')
  if (file.version !== 1) throw new Error('The library index needs a newer version of ch8ter.')
  const typefaces = Array.isArray(file.typefaces) ? file.typefaces.map(readTypeface).filter(t => t !== null) : []
  if (!typefaces.length) throw new Error('The library index holds no fonts.')
  return {
    credit: isText(file.credit) ? file.credit : '',
    links: (Array.isArray(file.links) ? file.links : []).filter(isObject)
      .flatMap(({ label, url }) => isText(label) && isWebAddress(url) ? [{ label, url }] : []),
    typefaces: typefaces.sort((a, b) => byName(a.name, b.name)),
  }
}

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })

const loaded = new Map<string, Promise<Library>>()

/** Fetch a library, once per visit. After a failure the next call tries again. */
export function loadLibrary({ id, url }: LibrarySource): Promise<Library> {
  let library = loaded.get(id)
  if (!library) {
    library = fetchLibrary(url)
    loaded.set(id, library)
    library.catch(() => loaded.delete(id))
  }
  return library
}

async function fetchLibrary(url: string): Promise<Library> {
  let response: Response
  try {
    response = await fetch(url)
  } catch {
    throw new Error('The library could not be reached. Check your connection.')
  }
  if (!response.ok) throw new Error(`The library is not available (HTTP ${response.status}).`)
  return parseLibrary(await response.text())
}

export interface LibraryFilter {
  search: string
  /** Empty for every category. */
  category: string
  /** A typeface needs all of them. */
  tags: ReadonlySet<string>
}

export function filterTypefaces(typefaces: Typeface[], { search, category, tags }: LibraryFilter): Typeface[] {
  const text = search.trim().toLowerCase()
  return typefaces.filter(face =>
    (!category || face.category === category) &&
    [...tags].every(tag => face.tags.includes(tag)) &&
    (!text || [face.name, ...face.tags, ...face.styles.map(s => s.file)].some(word => word.toLowerCase().includes(text))))
}

export const categoriesOf = (typefaces: Typeface[]): string[] =>
  [...new Set(typefaces.map(face => face.category).filter(Boolean))].sort(byName)

/** The tags of the given typefaces by name, with how many have each. Picked tags stay in the list at zero. */
export function countTags(typefaces: Typeface[], picked: ReadonlySet<string>): [tag: string, count: number][] {
  const counts = new Map([...picked].map(tag => [tag, 0]))
  for (const face of typefaces) for (const tag of new Set(face.tags)) counts.set(tag, (counts.get(tag) ?? 0) + 1)
  return [...counts].sort(([a], [b]) => byName(a, b))
}

/** What sets a style apart within its typeface, such as "Bold". */
export function styleLabel(face: Typeface, style: LibraryStyle): string {
  const name = style.file.replace(/\.\w+$/, '')
  if (name === face.name) return 'Regular'
  return name.startsWith(face.name + ' ') ? name.slice(face.name.length + 1) : name
}

/** Read a style as what it takes to open it, with its own widths when `proportional`. */
function readStyle(style: LibraryStyle, proportional: boolean): {
  name: string; data: Uint8Array; start: number; width: number; height: number; spec: OpenFontSpec
} {
  const bytes = Uint8Array.from(atob(style.data), c => c.charCodeAt(0))
  const result = loadFontFile(style.file, bytes.buffer)
  const { fontData: data, startChar: start, glyphWidth: width, glyphHeight: height } = result
  const spec = loadResultSpec(result)
  if (!proportional || result.spacingMode === 'proportional') return { name: style.file, data, start, width, height, spec }
  const font = createFont(data, style.file, start, width, height, spec)
  if (spec.populated) font.populatedGlyphs.value = spec.populated
  const copy = variantData(font, { spacing: { mode: 'proportional' } })
  return {
    ...copy, start, name: variantName(font, 'proportional'),
    // This font was never opened, so its metrics are still to be detected
    spec: { ...copy.spec, useCalcMissing: spec.useCalcMissing },
  }
}

const previews = new WeakMap<LibraryStyle, { [proportional: string]: FontInstance }>()

/** A font to draw a style with, which is not open. */
export function previewFont(style: LibraryStyle, proportional: boolean): FontInstance {
  const known = previews.get(style) ?? {}
  previews.set(style, known)
  const key = String(proportional)
  if (!known[key]) {
    const { name, data, start, width, height, spec } = readStyle(style, proportional)
    known[key] = createFont(data, name, start, width, height, spec)
  }
  return known[key]
}

export function openStyle(style: LibraryStyle, proportional: boolean): FontInstance {
  const { name, data, start, width, height, spec } = readStyle(style, proportional)
  if (spec.charset) defaultCharset.value = spec.charset
  return openFont(data, name, start, width, height, spec)
}
