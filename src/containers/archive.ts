/**
 * One interface over the archive formats a user might drop (LHA/LZH, ZIP,
 * RAR, ISO disc images and PACK2 files of OS/2): list what's inside, then pull out individual files
 * on demand so only the ones the user picks are ever decompressed.
 */

import { parseHeaders } from './lhaHeader'
import { decompress } from './lhaDecompress'
import { crc16 } from './lhaCrc'
import { isZip, parseZip, extractZipEntry, zipMethodName, type ZipEntry } from './zip'
import { isRar, listRar, extractRarEntry, type RarEntry } from './rar'
import { isIso, openIso, byteSource, type IsoFile } from './iso'
import { isPack2, listPack2, unpack2, type Pack2File } from './pack2'
import type { LhaRawHeader } from './lhaTypes'
import { isBmFontPage } from '../fileFormats/bmFontParser'

export type ArchiveFormat = 'LHA' | 'ZIP' | 'RAR' | 'ISO' | 'PACK2'

export interface ArchiveEntry {
  /** Full path inside the archive, '/'-separated. */
  path: string
  /** Uncompressed size in bytes. */
  size: number
  compressedSize: number
  timestamp: Date | null
  /** Compression method as the format names it, e.g. "-lh5-" or "Deflated". */
  method: string
  encrypted: boolean
}

export interface Archive {
  format: ArchiveFormat
  /** Files only; directory entries are dropped (their paths show the structure). */
  entries: ArchiveEntry[]
  extract(entry: ArchiveEntry): Promise<Uint8Array>
  /** The first bytes of a file, where the format can read them without the rest. */
  readStart?(entry: ArchiveEntry, length: number): Promise<Uint8Array>
}

function hasExt(name: string, exts: string[]): boolean {
  const lower = name.toLowerCase()
  return exts.some(e => lower.endsWith(e))
}

const LHA_EXTS = ['.lha', '.lzh', '.lzs']

/** LHA headers carry the method id, e.g. "-lh5-", at offset 2. */
function isLha(d: Uint8Array): boolean {
  return d.length >= 21 && d[2] === 0x2d && d[3] === 0x6c && d[6] === 0x2d &&
    (d[4] === 0x68 || d[4] === 0x7a)
}

/**
 * Which archive format, if any, a file is: by extension, then by signature.
 * The first `ISO_HEAD` bytes are enough to find a disc image.
 */
export function detectArchive(name: string, data: Uint8Array): ArchiveFormat | null {
  // These go by any name, such as BUNDLE or SYSMONO.BMP
  if (isPack2(data)) return 'PACK2'
  if (hasExt(name, LHA_EXTS)) return 'LHA'
  if (hasExt(name, ['.zip'])) return 'ZIP'
  if (hasExt(name, ['.rar'])) return 'RAR'
  if (hasExt(name, ['.iso'])) return 'ISO'
  if (isZip(data)) return 'ZIP'
  if (isRar(data)) return 'RAR'
  if (isLha(data)) return 'LHA'
  if (isIso(data)) return 'ISO'
  return null
}

function openLha(data: Uint8Array): Archive {
  const headers = parseHeaders(data)
  if (headers.length === 0) throw new Error('Not an LHA archive (no entries found)')
  const files = headers.filter(h => !h.isDirectory)
  const byEntry = new Map<ArchiveEntry, LhaRawHeader>()
  const entries = files.map(h => {
    const entry: ArchiveEntry = {
      path: (h.directory + h.filename).replace(/\\/g, '/'),
      size: h.uncompressedSize,
      compressedSize: h.compressedSize,
      timestamp: h.timestamp,
      method: h.method,
      encrypted: false,
    }
    byEntry.set(entry, h)
    return entry
  })
  return {
    format: 'LHA',
    entries,
    async extract(entry) {
      const h = byEntry.get(entry)
      if (!h) throw new Error(`${entry.path} is not in this archive`)
      const out = decompress(h.method, data, h.dataOffset, h.compressedSize, h.uncompressedSize)
      if (h.crc !== 0 && crc16(out) !== h.crc) throw new Error(`${entry.path} failed its CRC check`)
      return out
    },
  }
}

function openZip(data: Uint8Array): Archive {
  const byEntry = new Map<ArchiveEntry, ZipEntry>()
  const entries = parseZip(data).entries.filter(z => !z.isDirectory).map(z => {
    const entry: ArchiveEntry = {
      path: z.path,
      size: z.uncompressedSize,
      compressedSize: z.compressedSize,
      timestamp: z.timestamp,
      method: zipMethodName(z.method),
      encrypted: z.encrypted,
    }
    byEntry.set(entry, z)
    return entry
  })
  return {
    format: 'ZIP',
    entries,
    extract(entry) {
      const z = byEntry.get(entry)
      if (!z) return Promise.reject(new Error(`${entry.path} is not in this archive`))
      return extractZipEntry(data, z)
    },
  }
}

async function openRar(data: Uint8Array): Promise<Archive> {
  const byEntry = new Map<ArchiveEntry, RarEntry>()
  const entries = (await listRar(data)).filter(r => !r.isDirectory).map(r => {
    const entry: ArchiveEntry = {
      path: r.path,
      size: r.uncompressedSize,
      compressedSize: r.compressedSize,
      timestamp: r.timestamp,
      method: r.method,
      encrypted: r.encrypted,
    }
    byEntry.set(entry, r)
    return entry
  })
  return {
    format: 'RAR',
    entries,
    extract(entry) {
      const r = byEntry.get(entry)
      if (!r) return Promise.reject(new Error(`${entry.path} is not in this archive`))
      return extractRarEntry(data, r)
    },
  }
}

async function openDisc(source: Uint8Array | Blob): Promise<Archive> {
  const iso = await openIso(byteSource(source))
  const byEntry = new Map<ArchiveEntry, IsoFile>()
  const entries = iso.files.map(f => {
    const entry: ArchiveEntry = {
      path: f.path,
      size: f.size,
      compressedSize: f.size,
      timestamp: f.timestamp,
      method: 'Stored',
      encrypted: false,
    }
    byEntry.set(entry, f)
    return entry
  })
  return {
    format: 'ISO',
    entries,
    async extract(entry) {
      const f = byEntry.get(entry)
      if (!f) throw new Error(`${entry.path} is not in this archive`)
      return iso.read(f)
    },
    async readStart(entry, length) {
      const f = byEntry.get(entry)
      if (!f) throw new Error(`${entry.path} is not in this archive`)
      return iso.readStart(f, length)
    },
  }
}

function openPack2(data: Uint8Array): Archive {
  const byEntry = new Map<ArchiveEntry, Pack2File>()
  const entries = listPack2(data).map(f => {
    const entry: ArchiveEntry = { ...f, method: 'PACK2', encrypted: false }
    byEntry.set(entry, f)
    return entry
  })
  return {
    format: 'PACK2',
    entries,
    async extract(entry) {
      const f = byEntry.get(entry)
      if (!f) throw new Error(`${entry.path} is not in this archive`)
      return unpack2(data, f)
    },
  }
}

/**
 * Read an archive's listing. Entries are decompressed later, by `extract`.
 * A disc image given as a `Blob` is never read whole.
 */
export async function openArchive(format: ArchiveFormat, source: Uint8Array | Blob): Promise<Archive> {
  if (format === 'ISO') return openDisc(source)
  const data = source instanceof Blob ? new Uint8Array(await source.arrayBuffer()) : source
  switch (format) {
    case 'LHA': return openLha(data)
    case 'ZIP': return openZip(data)
    case 'RAR': return openRar(data)
    case 'PACK2': return openPack2(data)
  }
}

/**
 * Name to give a file pulled out of an archive. Usually its own file name,
 * but Amiga fonts live in size-named files ("topaz/8"), so an extensionless
 * name keeps its folder to stay recognisable ("topaz 8").
 */
export function entryFileName(path: string): string {
  const parts = path.split('/').filter(Boolean)
  const base = parts[parts.length - 1] ?? path
  if (base.includes('.') || parts.length < 2) return base
  // No dots: an extension would change how the font is detected
  const parent = parts[parts.length - 2].replace(/\./g, '_')
  return `${parent} ${base}`
}

/** Images in the same folder as `path`: the likely pages of a BMFont descriptor. */
export function siblingImages(entries: ArchiveEntry[], path: string): ArchiveEntry[] {
  const dir = path.slice(0, path.lastIndexOf('/') + 1)
  return entries.filter(e =>
    e.path !== path && isBmFontPage(e.path) &&
    e.path.startsWith(dir) && !e.path.slice(dir.length).includes('/'))
}
