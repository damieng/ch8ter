import { Fragment } from 'preact'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { Tag } from 'lucide-preact'
import { Button, ControlGroup, ExternalLink, Indicator, LinkButton } from '../components/Controls'
import { Dropdown, Select } from '../components/Dropdown'
import { CheckboxField, TextField } from '../components/Fields'
import { DataRow } from '../components/TableControls'
import { ZoomControl } from '../components/ZoomControl'
import { showOpenError } from '../fileOpener'
import {
  type Library, type LibrarySource, type LibraryStyle, type Typeface,
  categoriesOf, countTags, filterTypefaces, loadLibrary, openStyle, previewFont, styleLabel,
} from '../library'
import { renderText } from '../previewRenderer'
import { theme } from '../theme'

const SAMPLE = 'Sphinx of black quartz'

/** Room for the name and style count, whatever the zoom. On a narrow screen the specimen goes below them. */
const MIN_ROW = 42

/** Room for the label and button of a style, and for the button below the styles. */
const STYLE_ROW = 32

/** Space above and below the styles, and the line under them. */
const STYLES_EDGE = 9

/** Longer than a double-click takes, so that the row stays under the pointer for the second click. */
const REVEAL_DELAY = 400

/** Rows drawn beyond each end of the visible part. */
const EXTRA_ROWS = 3

/** Browse the fonts of a library and open the ones to work with. */
export function LibraryPane({ source }: { source: LibrarySource }) {
  const [library, setLibrary] = useState<Library | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let closed = false
    setError('')
    loadLibrary(source).then(
      loaded => { if (!closed) setLibrary(loaded) },
      (e: Error) => { if (!closed) setError(e.message) },
    )
    return () => { closed = true }
  }, [source, attempt])

  if (error) {
    return (
      <div role="alert" data-surface="dialog" class="h-full flex flex-col items-center justify-center gap-3 p-6 text-center text-sm">
        <p>{error}</p>
        <Button onClick={() => setAttempt(attempt + 1)}>Try Again</Button>
      </div>
    )
  }
  if (!library) return <p role="status" class="h-full flex items-center justify-center text-sm text-gray-500">Loading…</p>
  return <Browser library={library} />
}

function Browser({ library }: { library: Library }) {
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [tags, setTags] = useState<ReadonlySet<string>>(new Set())
  const [sample, setSample] = useState(SAMPLE)
  const [proportional, setProportional] = useState(false)
  const [zoom, setZoom] = useState(2)

  const faces = useMemo(() => filterTypefaces(library.typefaces, { search, category, tags }), [library, search, category, tags])
  const drawing = { text: sample || SAMPLE, proportional, zoom }

  function open(style: LibraryStyle) {
    try {
      openStyle(style, proportional)
    } catch (e) {
      showOpenError('Failed to open font', (e as Error).message)
    }
  }

  return (
    <div class="h-full flex flex-col">
      {(library.credit || library.links.length > 0) && (
        <div class="library-credit">
          <span>{library.credit}</span>
          <span class="flex gap-3">
            {library.links.map(({ label, url }) => <ExternalLink key={url} href={url}>{label}</ExternalLink>)}
          </span>
        </div>
      )}
      <div class="library-controls" data-surface="preview">
        <ControlGroup label="Filters" layout="filters">
          <TextField label="Search" hideLabel placeholder="Search" value={search} onChange={setSearch} />
          <Select label="Category" value={category} onChange={setCategory}
            options={[{ value: '', label: 'All categories' }, ...categoriesOf(library.typefaces).map(value => ({ value, label: value }))]} />
          <TagPicker faces={faces} picked={tags} onChange={setTags} />
        </ControlGroup>
        <div class="library-sample">
          <TextField label="Sample text" hideLabel placeholder={SAMPLE} value={sample} onChange={setSample} />
          <CheckboxField label="Proportional" checked={proportional} onChange={setProportional} />
          <ZoomControl value={zoom} onChange={setZoom} max={4} />
        </div>
      </div>
      <FaceList faces={faces} drawing={drawing} onOpen={open} />
    </div>
  )
}

/** Tick several tags. The counts are of the typefaces that would be left. */
function TagPicker({ faces, picked, onChange }: {
  faces: Typeface[]
  picked: ReadonlySet<string>
  onChange: (tags: ReadonlySet<string>) => void
}) {
  function toggle(tag: string, on: boolean) {
    const next = new Set(picked)
    if (on) next.add(tag)
    else next.delete(tag)
    onChange(next)
  }

  const label = picked.size === 0 ? 'All tags' : picked.size < 3 ? [...picked].join(', ') : `${picked.size} tags`
  return (
    <Dropdown icon={<Tag />} label={label} title="Tags" align="right" applied={picked.size > 0}>
      {() => (
        <div class="library-tags" data-surface="row">
          <div class="library-tags-head">
            <span>Match all ticked tags</span>
            <Button disabled={!picked.size} onClick={() => onChange(new Set())}>Clear</Button>
          </div>
          <div class="library-tag-list">
            {countTags(faces, picked).map(([tag, count]) => (
              <CheckboxField key={tag} label={tag} detail={String(count)} checked={picked.has(tag)}
                onChange={on => toggle(tag, on)} />
            ))}
          </div>
        </div>
      )}
    </Dropdown>
  )
}

interface Drawing {
  text: string
  proportional: boolean
  zoom: number
}

/** The typefaces, which expand to their styles. Only the rows in view are drawn. */
function FaceList({ faces, drawing, onOpen }: {
  faces: Typeface[]
  drawing: Drawing
  onOpen: (style: LibraryStyle) => void
}) {
  const list = useRef<HTMLDivElement>(null)
  const revealing = useRef(0)
  const [view, setView] = useState({ top: 0, height: 0 })
  const [selected, setSelected] = useState('')
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())

  const index = Math.max(0, faces.findIndex(face => face.name === selected))
  const current: Typeface | undefined = faces[index]

  const specimen = faces.length ? specimenHeight(faces[0].styles[0]) * drawing.zoom : 0
  const narrow = matchMedia('(max-width: 480px)').matches
  // Touch screens have taller buttons
  const buttonRow = matchMedia('(pointer: coarse)').matches ? 48 : STYLE_ROW
  const rowHeight = narrow ? MIN_ROW + specimen + 8 : Math.max(MIN_ROW, specimen + 10)
  const styleHeight = narrow ? buttonRow + specimen + 8 : Math.max(buttonRow, specimen + 8)
  const heightOf = (face: Typeface, open: boolean) =>
    rowHeight + (open ? face.styles.length * styleHeight + (face.url ? buttonRow : 0) + STYLES_EDGE : 0)

  // Where each row starts, and where the last one ends
  const tops = [0]
  for (const face of faces) tops.push(tops[tops.length - 1] + heightOf(face, expanded.has(face.name)))

  useLayoutEffect(() => {
    const el = list.current!
    const update = () => setView({ top: el.scrollTop, height: el.clientHeight })
    update()
    el.addEventListener('scroll', update)
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => {
      el.removeEventListener('scroll', update)
      observer.disconnect()
      clearTimeout(revealing.current)
    }
  }, [])

  /** Scroll as little as needed to show a row, from the top if it does not fit. */
  function reveal(row: number, height: number, behavior: ScrollBehavior = 'auto') {
    const el = list.current!
    const top = Math.min(tops[row], Math.max(el.scrollTop, tops[row] + height - el.clientHeight))
    if (top !== el.scrollTop) el.scrollTo({ top, behavior })
  }

  // Filtering and zooming move the rows
  useLayoutEffect(() => { if (current) reveal(index, rowHeight) }, [faces, rowHeight])

  function expand(row: number, open: boolean, delay = 0) {
    const face = faces[row]
    const next = new Set(expanded)
    if (open) next.add(face.name)
    else next.delete(face.name)
    setExpanded(next)
    clearTimeout(revealing.current)
    if (open) revealing.current = window.setTimeout(() => reveal(row, heightOf(face, true), 'smooth'), delay)
  }

  function handleClick(e: MouseEvent, row: number) {
    // A double-click opens the font, so its second click does not close the row again
    if (e.detail > 1) return
    setSelected(faces[row].name)
    expand(row, !expanded.has(faces[row].name), REVEAL_DELAY)
  }

  function handleKeyDown(e: KeyboardEvent) {
    // The list owns keyboard input while it or a button in it has focus
    e.stopPropagation()
    if (!current) return
    if (e.key === 'Enter' || e.key === ' ') {
      if (e.target !== list.current) return
      e.preventDefault()
      if (e.key === 'Enter') onOpen(current.styles[0])
      else expand(index, !expanded.has(current.name))
      return
    }
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault()
      expand(index, e.key === 'ArrowRight')
      return
    }
    const page = Math.max(1, Math.floor(view.height / rowHeight) - 1)
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: page, PageUp: -page, Home: -faces.length, End: faces.length }[e.key]
    if (!step) return
    e.preventDefault()
    const next = Math.max(0, Math.min(faces.length - 1, index + step))
    setSelected(faces[next].name)
    clearTimeout(revealing.current)
    reveal(next, heightOf(faces[next], expanded.has(faces[next].name)))
  }

  /** How many rows end above a height. */
  const rowsAbove = (y: number) => tops.filter(top => top <= y).length - 1
  const first = Math.max(0, rowsAbove(view.top) - EXTRA_ROWS)
  const end = Math.min(faces.length, rowsAbove(view.top + view.height) + 1 + EXTRA_ROWS)
  const below = tops[faces.length] - tops[end]
  return (
    <div ref={list} class="library-list" tabIndex={0} role="group" aria-label="Typefaces" onKeyDown={handleKeyDown}>
      {faces.length === 0 && <p class="p-6 text-center text-sm text-gray-500">No typefaces match. Try another name, tag or category.</p>}
      <table style={{ '--row': `${rowHeight}px`, '--style-row': `${styleHeight}px`, '--button-row': `${buttonRow}px` }}>
        <tbody>
          {first > 0 && <tr key="above" aria-hidden="true" style={{ height: tops[first] }} />}
          {faces.slice(first, end).map((face, i) => {
            const row = first + i
            const open = expanded.has(face.name)
            return (
              <Fragment key={face.name}>
                <DataRow selected={face === current} expanded={open}
                  onClick={e => handleClick(e, row)} onDblClick={() => onOpen(face.styles[0])}>
                  <td>
                    <div class="library-name">
                      <Indicator direction={open ? 'down' : 'right'} />
                      <span>
                        <b>{face.name}</b>
                        <small>{face.styles.length === 1 ? '1 style' : `${face.styles.length} styles`}</small>
                      </span>
                    </div>
                  </td>
                  <td>
                    {open
                      ? [face.category, face.year].filter(Boolean).join(' · ')
                      : <Specimen style={face.styles[0]} {...drawing} selected={face === current} />}
                  </td>
                </DataRow>
                {open && (
                  <tr class="library-styles" style={{ height: heightOf(face, true) - rowHeight }}>
                    <td colSpan={2} data-surface="row">
                      {face.styles.map(style => (
                        <div key={style.file} class="library-style">
                          <span>{styleLabel(face, style)}</span>
                          <Specimen style={style} {...drawing} />
                          <Button label={`Open ${style.file}`} onClick={() => onOpen(style)}>Open</Button>
                        </div>
                      ))}
                      {face.url && (
                        <div class="library-about">
                          <LinkButton href={face.url} title={`About ${face.name}`}>About</LinkButton>
                        </div>
                      )}
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
          {below > 0 && <tr key="below" aria-hidden="true" style={{ height: below }} />}
        </tbody>
      </table>
    </div>
  )
}

/** Every font of a library is taken to be as tall as the first. */
function specimenHeight(style: LibraryStyle): number {
  try {
    return previewFont(style, false).glyphHeight.value
  } catch {
    return 0
  }
}

/** Sample text in a font of the library, in the text color of its surroundings. */
function Specimen({ style, text, proportional, zoom, selected }: Drawing & { style: LibraryStyle; selected?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const dark = theme.value

  // After the row has its new colors
  useEffect(() => {
    const canvas = ref.current!
    try {
      const font = previewFont(style, proportional)
      // The renderer paints over the old text, which a clear background does not hide
      canvas.width = 0
      renderText({
        canvas, font, lines: [text], attrs: [], scale: 1, proportional,
        cols: proportional ? 0 : Array.from(text).length,
        fg: getComputedStyle(canvas).color, bg: 'transparent',
        cursorPos: null, showCursor: false, selected: new Set(), lineHeight: font.glyphHeight.value,
      })
      canvas.style.width = `${canvas.width * zoom}px`
      canvas.style.height = `${canvas.height * zoom}px`
    } catch {
      // Damaged data has no specimen; opening it says why
      canvas.style.width = canvas.style.height = '0'
    }
  }, [style, text, proportional, zoom, selected, dark])

  return <div class="library-specimen"><canvas ref={ref} aria-hidden="true" /></div>
}
