import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  type LibraryFile, type LibraryStyle, type Typeface,
  LIBRARIES, categoriesOf, countTags, filterTypefaces, loadLibrary, openStyle, parseLibrary, previewFont, styleLabel,
} from './library'
import {
  activeFontId, closeLibrary, fonts, glyphAdvance, libraryWindowId, openLibraries, openLibrary, removeAllFonts,
  storedFocusedId, updateWindowLayout, windowLayouts,
} from './store'
import { remapWindowKey } from './persistence'

/** A font of our own, since those of ZX Origins may not be redistributed. */
function testFont(): string {
  const data = new Uint8Array(768)
  // "A" is ink from column 2 to 4, and "B" fills the cell
  for (let row = 1; row < 7; row++) {
    data[('A'.charCodeAt(0) - 32) * 8 + row] = 0b00111000
    data[('B'.charCodeAt(0) - 32) * 8 + row] = 0b11111111
  }
  return btoa(String.fromCharCode(...data))
}

const style = (file: string): LibraryStyle => ({ file, data: testFont() })
const face = (name: string, more: Partial<Typeface> = {}): Typeface =>
  ({ name, category: 'Serif', tags: [], styles: [style(`${name}.ch8`)], ...more })
const file = (typefaces: unknown, more: object = {}) =>
  JSON.stringify({ app: 'ch8ter-library', version: 1, credit: 'By me', links: [], typefaces, ...more } satisfies Record<keyof LibraryFile, unknown>)

const all = { search: '', category: '', tags: new Set<string>() }

describe('parseLibrary', () => {
  it('reads the fonts in order of name', () => {
    const library = parseLibrary(file([face('Font 10'), face('Font 9'), face('alpha', { year: 2021, url: 'https://example.com/' })]))
    expect(library.typefaces.map(f => f.name)).toEqual(['alpha', 'Font 9', 'Font 10'])
    expect(library.typefaces[0]).toMatchObject({ year: 2021, url: 'https://example.com/' })
    expect(library.credit).toBe('By me')
  })

  it('leaves out entries it cannot use', () => {
    const library = parseLibrary(file([null, 'x', { name: 'No styles' }, face('Empty', { styles: [] }), face('Good')]))
    expect(library.typefaces.map(f => f.name)).toEqual(['Good'])
  })

  it('only links to web pages', () => {
    const library = parseLibrary(file([face('A', { url: 'javascript:alert(1)' })], {
      links: [{ label: 'Bad', url: 'javascript:alert(1)' }, { label: 'Good', url: 'https://example.com/' }],
    }))
    expect(library.links).toEqual([{ label: 'Good', url: 'https://example.com/' }])
    expect(library.typefaces[0].url).toBeUndefined()
  })

  it('says what is wrong with other files', () => {
    expect(() => parseLibrary('<html>')).toThrow('not valid JSON')
    expect(() => parseLibrary('{"app":"ch8ter"}')).toThrow('not a ch8ter library')
    expect(() => parseLibrary(file([face('A')], { version: 2 }))).toThrow('newer version')
    expect(() => parseLibrary(file([]))).toThrow('no fonts')
  })
})

describe('loadLibrary', () => {
  afterEach(() => { vi.unstubAllGlobals() })
  const source = (id: string) => ({ id, name: id, url: 'https://example.com/index.json' })

  it('fetches once, and again after a failure', async () => {
    const fetch = vi.fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(new Response('', { status: 404 }))
      .mockImplementation(async () => new Response(file([face('A')])))
    vi.stubGlobal('fetch', fetch)
    await expect(loadLibrary(source('retry'))).rejects.toThrow('could not be reached')
    await expect(loadLibrary(source('retry'))).rejects.toThrow('HTTP 404')
    expect((await loadLibrary(source('retry'))).typefaces).toHaveLength(1)
    await loadLibrary(source('retry'))
    expect(fetch).toHaveBeenCalledTimes(3)
  })
})

describe('filters', () => {
  const faces = [
    face('Anvil', { tags: ['bold', 'rustic'], styles: [style('Anvil.ch8'), style('Anvil Alternate.ch8')] }),
    face('Atlas', { tags: ['bold'], category: 'Handwriting' }),
    face('Compass', { tags: ['clean', 'rustic'], category: 'Display' }),
  ]
  const names = (filter: Partial<typeof all>) => filterTypefaces(faces, { ...all, ...filter }).map(f => f.name)

  it('searches names, styles and tags', () => {
    expect(names({ search: ' ANV ' })).toEqual(['Anvil'])
    expect(names({ search: 'alternate' })).toEqual(['Anvil'])
    expect(names({ search: 'clean' })).toEqual(['Compass'])
  })

  it('needs every picked tag, within the category', () => {
    expect(names({ tags: new Set(['bold']) })).toEqual(['Anvil', 'Atlas'])
    expect(names({ tags: new Set(['bold', 'rustic']) })).toEqual(['Anvil'])
    expect(names({ tags: new Set(['bold']), category: 'Handwriting' })).toEqual(['Atlas'])
  })

  it('counts the tags that are left and keeps the picked ones', () => {
    expect(countTags(faces, new Set())).toEqual([['bold', 2], ['clean', 1], ['rustic', 2]])
    expect(countTags([], new Set(['bold']))).toEqual([['bold', 0]])
  })

  it('lists each category once', () => {
    expect(categoriesOf([...faces, face('Other')])).toEqual(['Display', 'Handwriting', 'Serif'])
  })

  it('names styles after what sets them apart', () => {
    expect(faces[0].styles.map(s => styleLabel(faces[0], s))).toEqual(['Regular', 'Alternate'])
    expect(styleLabel(faces[0], style('Anvilish.ch8'))).toBe('Anvilish')
  })
})

describe('opening a style', () => {
  beforeEach(removeAllFonts)
  const A = 'A'.charCodeAt(0) - 32, B = 'B'.charCodeAt(0) - 32

  it('opens the file as it is, with nothing to save', () => {
    const font = openStyle(style('Anvil.ch8'), false)
    expect(fonts.value).toContain(font)
    expect(activeFontId.value).toBe(font.id)
    expect(font.fileName.value).toBe('Anvil.ch8')
    expect(font.charset.value).toBe('zx')
    expect(font.spacing.value).toBe('monospace')
    expect(font.dirty.value).toBe(false)
    expect(font.fontData.value[A * 8 + 1]).toBe(0b00111000)
  })

  it('gives each glyph its own width', () => {
    const font = openStyle(style('Anvil.ch8'), true)
    expect(font.fileName.value).toBe('Anvil-proportional.ch8')
    expect(font.spacing.value).toBe('proportional')
    expect(font.dirty.value).toBe(false)
    // At the left edge with a 1px gap
    expect(font.fontData.value[A * font.glyphHeight.value + 1]).toBe(0b11100000)
    expect(glyphAdvance(font, A)).toBe(4)
    expect(glyphAdvance(font, B)).toBe(9)
    // Space
    expect(glyphAdvance(font, 0)).toBe(4)
  })

  it('finds the same metrics either way', () => {
    const metrics = (proportional: boolean) => {
      const font = openStyle(style('Anvil.ch8'), proportional)
      return [font.baseline.value, font.ascender.value, font.capHeight.value, font.xHeight.value, font.descender.value]
    }
    expect(metrics(true)).toEqual(metrics(false))
  })

  it('previews without opening, and opens a copy', () => {
    const one = style('Anvil.ch8')
    const preview = previewFont(one, true)
    expect(fonts.value).toEqual([])
    expect(previewFont(one, true)).toBe(preview)
    expect(previewFont(one, false)).not.toBe(preview)
    const font = openStyle(one, true)
    expect(preview.fontData.value).toEqual(font.fontData.value)
    expect(preview.fontData.value).not.toBe(font.fontData.value)
  })
})

describe('library windows', () => {
  it('opens a library once and brings it back from its icon', () => {
    const id = LIBRARIES[0].id
    const windowId = libraryWindowId(id)
    openLibrary(id)
    updateWindowLayout(windowId, { x: 1, y: 1, minimized: true })
    storedFocusedId.value = 'ch8ter'
    openLibrary(id)
    expect(openLibraries.value).toEqual([id])
    expect(windowLayouts.value[windowId].minimized).toBe(false)
    expect(storedFocusedId.value).toBe(windowId)
    closeLibrary(id)
    expect(openLibraries.value).toEqual([])
    expect(windowLayouts.value[windowId]).toBeUndefined()
    // It is not open after a reload either
    expect(remapWindowKey(windowId, new Map())).toBeNull()
  })
})
