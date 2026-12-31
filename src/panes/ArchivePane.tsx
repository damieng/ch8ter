import { DataRow, SortHeader, useTableSort } from '../components/TableControls'
import { useState, useRef } from 'preact/hooks'
import { signal } from '@preact/signals'
import type { ArchiveWindow } from '../store'
import { entryFileName, mightOpen, siblingImages, type ArchiveEntry } from '../containers/archive'
import { isBmFont } from '../fileFormats/bmFontParser'
import { openFiles, showOpenError } from '../fileOpener'
import { modKey } from '../shortcuts'

type SortKey = 'name' | 'size' | 'date'

function compareEntries(a: ArchiveEntry, b: ArchiveEntry, key: SortKey): number {
  switch (key) {
    case 'name': return a.path.localeCompare(b.path, undefined, { numeric: true, sensitivity: 'base' })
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
  const { archive } = win
  const sort = useTableSort<SortKey>('name')
  const [selected, setSelected] = useState<Set<ArchiveEntry>>(new Set())
  const anchor = useRef<ArchiveEntry | null>(null)
  const busy = useRef(false)

  const sorted = [...archive.entries].sort((a, b) => {
    const cmp = compareEntries(a, b, sort.key)
    return sort.ascending ? cmp : -cmp
  })

  function select(entry: ArchiveEntry, e: MouseEvent) {
    if (e.shiftKey && anchor.current) {
      const from = sorted.indexOf(anchor.current)
      const to = sorted.indexOf(entry)
      const [lo, hi] = from < to ? [from, to] : [to, from]
      setSelected(new Set(sorted.slice(lo, hi + 1)))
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

  async function extractFile(entry: ArchiveEntry): Promise<File> {
    const bytes = await archive.extract(entry)
    return new File([bytes as BlobPart], entryFileName(entry.path))
  }

  /** Pull the entries out and open them as one batch, like a multi-file drop. */
  async function openEntries(list: ArchiveEntry[]) {
    if (busy.current || list.length === 0) return
    busy.current = true
    setExtracting(win.id, true)
    try {
      const files: File[] = []
      const included = new Set(list)
      // One at a time: the RAR decoder can only work on one entry at once
      for (const entry of list) {
        const file = await extractFile(entry)
        files.push(file)
        // A BMFont descriptor needs its texture pages, which sit beside it
        if (entry.path.toLowerCase().endsWith('.fnt') && isBmFont(await file.arrayBuffer())) {
          for (const page of siblingImages(archive.entries, entry.path)) {
            if (included.has(page)) continue
            included.add(page)
            files.push(await extractFile(page))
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
      openEntries(sorted.filter(s => selected.has(s)))
      return
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const current = anchor.current ? sorted.indexOf(anchor.current) : -1
      const next = sorted[Math.max(0, Math.min(sorted.length - 1, current + (e.key === 'ArrowDown' ? 1 : -1)))]
      if (!next) return
      anchor.current = next
      setSelected(new Set([next]))
      document.getElementById(rowId(next))?.scrollIntoView({ block: 'nearest' })
      return
    }
    if (modKey(e) && e.key.toLowerCase() === 'a') {
      e.preventDefault()
      setSelected(new Set(sorted))
    }
  }

  const rowId = (entry: ArchiveEntry) => `${win.id}-row-${archive.entries.indexOf(entry)}`

  if (archive.entries.length === 0) {
    return <div class="p-3 text-sm text-gray-500">This archive contains no files.</div>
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
          {sorted.map(entry => {
            const isSelected = selected.has(entry)
            const dim = !mightOpen(entry.path)
            return (
              <DataRow
                key={entry.path}
                id={rowId(entry)}
                selected={isSelected} muted={dim}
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
    </div>
  )
}

export function ArchiveStatusBar({ win }: { win: ArchiveWindow }) {
  const n = win.archive.entries.length
  return (
    <>
      <span>
        {win.archive.format} {'·'} {n} file{n !== 1 ? 's' : ''}
      </span>
      <span class="text-gray-400">
        {extracting.value.has(win.id) ? 'Extracting…' : 'Double-click a file to open it'}
      </span>
    </>
  )
}
