/**
 * The fonts in an archive, including those in archives inside it, which are
 * listed by their whole path: "DISKS/FONTS.ZIP/VGA.FON". What is found shows at
 * once, and the search goes on through the inner archives until it is stopped.
 */

import { signal, type Signal } from '@preact/signals'
import { PACK2_HEAD, isPack2 } from './pack2'
import { unpackFile } from './singleFile'
import { detectArchive, openArchive, type Archive, type ArchiveEntry } from './archive'
import { fileKind } from '../fileTypes'
import { describeOpenedFile } from '../openFile'

export interface ArchiveFont extends ArchiveEntry {
  /** Get at the file in the archive that holds it, which may have to be unpacked again. */
  locate(): Promise<{ archive: Archive; entry: ArchiveEntry }>
}

export interface ArchiveFonts {
  found: Signal<ArchiveFont[]>
  /** How many of the files to look inside are done, or null once all are. */
  progress: Signal<{ done: number; total: number } | null>
  /** Paths of inner archives that are damaged, encrypted or too large to look inside. */
  unread: Signal<string[]>
  finished: Promise<void>
  stop(): void
}

/** An archive can hold itself, so the search has to end somewhere. */
const MAX_DEPTH = 4
/** An inner archive is held in memory whole. */
const MAX_INNER_BYTES = 256 * 1024 * 1024
/** Files to look at the start of at once. */
const STARTS = 64
/** Time between updates of the list, and between breaks for the page to respond, in ms. */
const SHOW_EVERY = 250
const BREAK_EVERY = 30

/** A way back to an archive without keeping its bytes. */
type Reopen = () => Promise<Archive>

async function openInner(archive: Archive, entry: ArchiveEntry): Promise<Archive> {
  const bytes = await archive.extract(entry)
  const format = detectArchive(entry.path, bytes)
  if (!format) throw new Error(`${entry.path} is not an archive`)
  return openArchive(format, bytes)
}

export function findFonts(root: Archive): ArchiveFonts {
  const found = signal<ArchiveFont[]>([])
  const progress = signal<{ done: number; total: number } | null>(null)
  const unread = signal<string[]>([])
  let stopped = false

  let waiting: ArchiveFont[] = []
  let shownAt = -Infinity
  function show() {
    if (waiting.length) found.value = [...found.value, ...waiting]
    waiting = []
    shownAt = performance.now()
  }

  let breakAt = performance.now()
  async function pause() {
    if (performance.now() - shownAt > SHOW_EVERY) show()
    if (performance.now() - breakAt < BREAK_EVERY) return
    await new Promise(resolve => setTimeout(resolve))
    breakAt = performance.now()
  }

  // Opening several files from one inner archive unpacks it only once
  let recent: { reopen: Reopen; archive: Promise<Archive> } | null = null
  function reopener(parent: Reopen, index: number): Reopen {
    const reopen = () => {
      if (recent?.reopen === reopen) return recent.archive
      const archive = parent().then(a => openInner(a, a.entries[index]))
      const current = { reopen, archive }
      recent = current
      archive.catch(() => { if (recent === current) recent = null })
      return archive
    }
    return reopen
  }

  async function search(archive: Archive, reopen: Reopen, prefix: string, depth: number) {
    const add = (entry: ArchiveEntry, index: number) => waiting.push({
      ...entry,
      path: prefix + entry.path,
      locate: async () => {
        const home = await reopen()
        return { archive: home, entry: home.entries[index] }
      },
    })

    const unknown: { entry: ArchiveEntry; index: number }[] = []
    const inside: { entry: ArchiveEntry; index: number; kind: 'mixed' | 'archive' }[] = []
    archive.entries.forEach((entry, index) => {
      const kind = fileKind(entry.path)
      if (kind === 'font') add(entry, index)
      else if (kind) inside.push({ entry, index, kind })
      else if (archive.readStart) unknown.push({ entry, index })
    })
    if (depth === 0) {
      show()
      if (inside.length || unknown.length) progress.value = { done: 0, total: Math.max(1, inside.length) }
    }

    // Packed files of OS/2 have no extension of their own
    for (let i = 0; i < unknown.length; i += STARTS) {
      await pause()
      if (stopped) return
      const packed = await Promise.all(unknown.slice(i, i + STARTS).map(async ({ entry, index }) => {
        // One that can't be read is none of ours
        const start = await archive.readStart!(entry, PACK2_HEAD).catch(() => new Uint8Array())
        return isPack2(start) ? [{ entry, index, kind: 'archive' as const }] : []
      }))
      inside.push(...packed.flat())
    }

    for (const [done, { entry, index, kind }] of inside.entries()) {
      await pause()
      if (stopped) return
      if (depth === 0) progress.value = { done, total: inside.length }
      try {
        if (entry.size > MAX_INNER_BYTES) throw new Error('Too large to look inside')
        if (kind === 'mixed') {
          // A floppy of another system, say, or a program that isn't a font loader
          const { name, data } = await unpackFile(entry.path.slice(entry.path.lastIndexOf('/') + 1), await archive.extract(entry))
          if (describeOpenedFile(name, data.slice().buffer).kind !== 'error') add(entry, index)
        } else {
          if (depth >= MAX_DEPTH) throw new Error('Nested too deeply')
          await search(await openInner(archive, entry), reopener(reopen, index), `${prefix}${entry.path}/`, depth + 1)
        }
      } catch {
        unread.value = [...unread.value, prefix + entry.path]
      }
    }
  }

  const finished = search(root, async () => root, '', 0).then(() => {
    show()
    progress.value = null
  })
  return { found, progress, unread, finished, stop() { stopped = true } }
}
