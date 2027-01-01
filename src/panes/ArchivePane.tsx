import { DataRow, SortHeader, useTableSort } from '../components/TableControls'
import { useMemo, useState, useRef } from 'preact/hooks'
import { signal } from '@preact/signals'
import type { ArchiveWindow } from '../store'
import { entryFileName, siblingImages, type Archive, type ArchiveEntry } from '../containers/archive'
import type { ArchiveFont } from '../containers/archiveFonts'
import { Button, ControlGroup } from '../components/Controls'
import { isBmFont } from '../fileFormats/bmFontParser'
import { openFiles, showOpenError } from '../fileOpener'
import { modKey } from '../shortcuts'

type SortKey = 'name' | 'size' | 'date'

/** Rows to show at first, and to add each time. A disc can hold tens of thousands of files. */
const PAGE = 1000

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

function compareEntries(a: ArchiveEntry, b: ArchiveEntry, key: SortKey): number {
  switch (key) {
    case 'name': return byName.compare(a.path, b.path)
    case 'size': return a.size - b.size
    case 'date': return (a.timestamp?.getTime() ?? 0) - (b.timestamp?.getTime() ?? 0)
  }
}

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

function formatDate(d: Date | null): string {
  if (!d) return ''
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** Archive windows currently extracting, so their status bars can say so. */
const extracting = signal<ReadonlySet<string>>(new Set())

function setExtracting(id: string, on: boolean) {
  const next = new Set(extracting.value)
  if (on) next.add(id)
  else next.delete(id)
  extracting.value = next
}

export function ArchivePane({ win }: { win: ArchiveWindow }) {
  const listed = win.fonts.found.value
  const sort = useTableSort<SortKey>('name')
  const [selected, setSelected] = useState<Set<ArchiveFont>>(new Set())
  const anchor = useRef<ArchiveFont | null>(null)
  const busy = useRef(false)

  const [limit, setLimit] = useState(PAGE)

  const sorted = useMemo(() => [...listed].sort((a, b) => {
    const cmp = compareEntries(a, b, sort.key)
    return sort.ascending ? cmp : -cmp
  }), [listed, sort.key, sort.ascending])
  const shown = sorted.slice(0, limit)

  function select(entry: ArchiveFont, e: MouseEvent) {
    const from = anchor.current ? shown.indexOf(anchor.current) : -1
    if (e.shiftKey && from >= 0) {
      const to = shown.indexOf(entry)
      const [lo, hi] = from < to ? [from, to] : [to, from]
      setSelected(new Set(shown.slice(lo, hi + 1)))
      return
    }
    if (modKey(e)) {
      const next = new Set(selected)
      if (next.has(entry)) next.delete(entry)
      else next.add(entry)
      setSelected(next)
    } else {
      setSelected(new Set([entry]))
    }
    anchor.current = entry
  }

  async function extractFile(archive: Archive, entry: ArchiveEntry): Promise<File> {
    const bytes = await archive.extract(entry)
    return new File([bytes as BlobPart], entryFileName(entry.path))
  }

  /** Pull the entries out and open them as one batch, like a multi-file drop. */
  async function openEntries(list: ArchiveFont[]) {
    if (busy.current || list.length === 0) return
    busy.current = true
    setExtracting(win.id, true)
    try {
      const files: File[] = []
      const included = new Set<string>()
      // One at a time: the RAR decoder can only work on one entry at once
      for (const font of list) {
        const { archive, entry } = await font.locate()
        const file = await extractFile(archive, entry)
        files.push(file)
        // A BMFont descriptor needs its texture pages, which sit beside it
        if (entry.path.toLowerCase().endsWith('.fnt') && isBmFont(await file.arrayBuffer())) {
          for (const page of siblingImages(archive.entries, entry.path)) {
            // Pages are known by their whole path, as an archive can be unpacked twice
            const path = font.path.slice(0, -entry.path.length) + page.path
            if (included.has(path)) continue
            included.add(path)
            files.push(await extractFile(archive, page))
          }
        }
      }
      await openFiles(files)
    } catch (e) {
      showOpenError('Failed to extract file', (e as Error).message)
    } finally {
      busy.current = false
      setExtracting(win.id, false)
    }
  }

  function handleKeyDown(e: KeyboardEvent) {
    // File navigation owns keyboard input while this list has focus.
    e.stopPropagation()
    if ((e.target as HTMLElement).closest('button')) return
    if (e.key === 'Enter') {
      e.preventDefault()
      openEntries(shown.filter(s => selected.has(s)))
      return
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const current = anchor.current ? shown.indexOf(anchor.current) : -1
      const next = shown[Math.max(0, Math.min(shown.length - 1, current + (e.key === 'ArrowDown' ? 1 : -1)))]
      if (!next) return
      anchor.current = next
      setSelected(new Set([next]))
      document.getElementById(rowId(next))?.scrollIntoView({ block: 'nearest' })
      return
    }
    if (modKey(e) && e.key.toLowerCase() === 'a') {
      e.preventDefault()
      setSelected(new Set(shown))
    }
  }

  const index = useMemo(() => new Map(listed.map((entry, i) => [entry, i])), [listed])
  const rowId = (entry: ArchiveFont) => `${win.id}-row-${index.get(entry)}`

  if (listed.length === 0) {
    return (
      <div class="p-3 text-sm text-gray-500">
        {win.fonts.progress.value ? 'Looking for fonts in the archives inside…' : 'No fonts found in this archive.'}
      </div>
    )
  }

  return (
    <div class="archive-list h-full overflow-auto" tabIndex={0} onKeyDown={handleKeyDown}>
      <table data-surface="row" class="w-full text-xs">
        <thead>
          <tr class="text-gray-400 border-b border-gray-100">
            <SortHeader sort={sort} label="Name" col="name" />
            <SortHeader sort={sort} label="Size" col="size" right />
            <SortHeader sort={sort} label="Modified" col="date" />
          </tr>
        </thead>
        <tbody>
          {shown.map(entry => {
            const isSelected = selected.has(entry)
            return (
              <DataRow
                key={rowId(entry)}
                id={rowId(entry)}
                selected={isSelected}
                onClick={(e) => select(entry, e)}
                onDblClick={() => openEntries([entry])}
                title={`${entry.path}\n${entry.method}, ${entry.compressedSize.toLocaleString()} bytes packed${entry.encrypted ? '\nEncrypted' : ''}\nDouble-click to open`}
              >
                <td class="py-1 px-1 font-mono break-all">
                  {entry.path}
                  {entry.encrypted && <span class="ml-1 text-gray-400">(encrypted)</span>}
                </td>
                <td class="py-1 px-1 text-right tabular-nums whitespace-nowrap">{entry.size.toLocaleString()}</td>
                <td class="py-1 px-1 tabular-nums whitespace-nowrap">{formatDate(entry.timestamp)}</td>
              </DataRow>
            )
          })}
        </tbody>
      </table>
      {shown.length < sorted.length && (
        <ControlGroup surface="row" label="More files">
          <Button onClick={() => setLimit(limit + PAGE)}>Show More</Button>
          <span class="text-xs text-gray-400">{shown.length.toLocaleString()} of {sorted.length.toLocaleString()} files shown</span>
        </ControlGroup>
      )}
    </div>
  )
}

export function ArchiveStatusBar({ win }: { win: ArchiveWindow }) {
  const n = win.fonts.found.value.length
  const progress = win.fonts.progress.value
  const unread = win.fonts.unread.value
  return (
    <>
      <span>
        {win.format} {'·'} {n.toLocaleString()} font file{n !== 1 ? 's' : ''}
        {unread.length > 0 && (
          <span title={unread.slice(0, 20).join('\n') + (unread.length > 20 ? '\n…' : '')}>
            {' · '}{unread.length.toLocaleString()} inside could not be read
          </span>
        )}
      </span>
      <span class="text-gray-400">
        {extracting.value.has(win.id) ? 'Extracting…'
          : progress ? `Looking inside ${(progress.done + 1).toLocaleString()} of ${progress.total.toLocaleString()} archives…`
          : 'Double-click a file to open it'}
      </span>
    </>
  )
}
