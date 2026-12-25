/**
 * One interface over the archive formats a user might drop (LHA/LZH, ZIP,
 * RAR): list what's inside, then pull out individual files on demand so only
 * the ones the user picks are ever decompressed.
 */

import { parseHeaders } from './lhaHeader'
import { decompress } from './lhaDecompress'
import { crc16 } from './lhaCrc'
import { isZip, parseZip, extractZipEntry, zipMethodName, type ZipEntry } from './zip'
import { isRar, listRar, extractRarEntry, type RarEntry } from './rar'
import type { LhaRawHeader } from './lhaTypes'
import { isBmFontPage } from '../fileFormats/bmFontParser'

export type ArchiveFormat = 'LHA' | 'ZIP' | 'RAR'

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

/** Which archive format, if any, a file is: by extension, then by signature. */
export function detectArchive(name: string, data: Uint8Array): ArchiveFormat | null {
  if (hasExt(name, LHA_EXTS)) return 'LHA'
  if (hasExt(name, ['.zip'])) return 'ZIP'
  if (hasExt(name, ['.rar'])) return 'RAR'
  if (isZip(data)) return 'ZIP'
  if (isRar(data)) return 'RAR'
  if (isLha(data)) return 'LHA'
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

/** Read an archive's listing. Entries are decompressed later, by `extract`. */
export async function openArchive(format: ArchiveFormat, data: Uint8Array): Promise<Archive> {
  switch (format) {
    case 'LHA': return openLha(data)
    case 'ZIP': return openZip(data)
    case 'RAR': return openRar(data)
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

/** Extensions of files that are clearly not fonts: shown dimmed in the listing. */
const NON_FONT_EXTS = new Set([
  'txt', 'doc', 'diz', 'nfo', 'me', '1st', 'md', 'htm', 'html', 'pdf', 'rtf',
  'info', 'readme', 'guide', 'exe', 'bat', 'ini', 'cfg', 'c', 'h', 'asm', 's',
  'bas', 'jpg', 'jpeg', 'gif', 'bmp', 'iff', 'ilbm', 'lst', 'sys', 'dll',
])

/** Whether an entry might be something Ch8ter can open (fonts, images, archives). */
export function mightOpen(path: string): boolean {
  const base = path.slice(path.lastIndexOf('/') + 1).toLowerCase()
  const dot = base.lastIndexOf('.')
  // Amiga fonts are extensionless, size-named files
  if (dot < 0) return true
  return !NON_FONT_EXTS.has(base.slice(dot + 1))
}

/** Images in the same folder as `path`: the likely pages of a BMFont descriptor. */
export function siblingImages(entries: ArchiveEntry[], path: string): ArchiveEntry[] {
  const dir = path.slice(0, path.lastIndexOf('/') + 1)
  return entries.filter(e =>
    e.path !== path && isBmFontPage(e.path) &&
    e.path.startsWith(dir) && !e.path.slice(dir.length).includes('/'))
}
