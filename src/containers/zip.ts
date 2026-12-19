/**
 * ZIP archive reader: lists entries from the central directory and extracts
 * them one at a time on request.
 *
 * Supports stored (method 0), deflated (8), and the PKZIP 1.x methods shrunk
 * (1) and imploded (6), which together cover nearly every ZIP in the wild.
 * Deflate uses the platform's DecompressionStream('deflate-raw'), available
 * in current browsers and Node 18+. Reduce (2-5, PKZIP 0.8 only), Deflate64,
 * ZIP64 and encryption are reported rather than decoded.
 */

export interface ZipEntry {
  /** Full path inside the archive, '/'-separated. */
  path: string
  isDirectory: boolean
  method: number
  /** General purpose bit flags; Implode keeps its window and tree options here. */
  flags: number
  compressedSize: number
  uncompressedSize: number
  crc: number
  timestamp: Date | null
  encrypted: boolean
  /** Offset of the entry's local file header. */
  localHeaderOffset: number
}

export interface ZipArchive {
  entries: ZipEntry[]
}

import { unshrink, explode } from './zipLegacy'

const EOCD_SIG = 0x06054b50
const CDIR_SIG = 0x02014b50
const LOCAL_SIG = 0x04034b50

function u16(d: Uint8Array, o: number): number {
  return d[o] | (d[o + 1] << 8)
}

function u32(d: Uint8Array, o: number): number {
  return (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0
}

/** Whether the bytes start with a ZIP local file header (or are an empty ZIP). */
export function isZip(d: Uint8Array): boolean {
  if (d.length < 4) return false
  const sig = u32(d, 0)
  return sig === LOCAL_SIG || sig === EOCD_SIG
}

function dosDate(time: number, date: number): Date | null {
  if (date === 0) return null
  return new Date(
    ((date >>> 9) & 0x7f) + 1980, ((date >>> 5) & 0x0f) - 1, date & 0x1f,
    (time >>> 11) & 0x1f, (time >>> 5) & 0x3f, (time & 0x1f) * 2,
  )
}

/** Decode a stored file name: UTF-8 when flagged, otherwise byte-per-char. */
function decodeName(bytes: Uint8Array, utf8: boolean): string {
  if (utf8) return new TextDecoder().decode(bytes)
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return s
}

/** Find the end-of-central-directory record, scanning back over any comment. */
function findEocd(d: Uint8Array): number {
  const min = Math.max(0, d.length - 22 - 0xffff)
  for (let p = d.length - 22; p >= min; p--) {
    if (u32(d, p) === EOCD_SIG) return p
  }
  return -1
}

/** Read the ZIP's central directory. Throws if it isn't a readable ZIP. */
export function parseZip(d: Uint8Array): ZipArchive {
  const eocd = findEocd(d)
  if (eocd < 0) throw new Error('Not a ZIP archive (no end of central directory found)')
  const count = u16(d, eocd + 10)
  const cdirOffset = u32(d, eocd + 16)
  if (count === 0xffff || cdirOffset === 0xffffffff) {
    throw new Error('ZIP64 archives are not supported')
  }

  const entries: ZipEntry[] = []
  let p = cdirOffset
  for (let i = 0; i < count; i++) {
    if (p + 46 > d.length || u32(d, p) !== CDIR_SIG) {
      throw new Error('ZIP central directory is damaged')
    }
    const flags = u16(d, p + 8)
    const method = u16(d, p + 10)
    const time = u16(d, p + 12)
    const date = u16(d, p + 14)
    const crc = u32(d, p + 16)
    const compressedSize = u32(d, p + 20)
    const uncompressedSize = u32(d, p + 24)
    const nameLen = u16(d, p + 28)
    const extraLen = u16(d, p + 30)
    const commentLen = u16(d, p + 32)
    const externalAttrs = u32(d, p + 38)
    const localHeaderOffset = u32(d, p + 42)
    const path = decodeName(d.subarray(p + 46, p + 46 + nameLen), (flags & 0x800) !== 0)
      .replace(/\\/g, '/')
    // MS-DOS directory attribute, or the conventional trailing slash
    const isDirectory = path.endsWith('/') || (externalAttrs & 0x10) !== 0
    entries.push({
      path, isDirectory, method, flags, compressedSize, uncompressedSize, crc,
      timestamp: dosDate(time, date),
      encrypted: (flags & 1) !== 0,
      localHeaderOffset,
    })
    p += 46 + nameLen + extraLen + commentLen
  }
  return { entries }
}

const METHOD_NAMES: Record<number, string> = {
  0: 'Stored', 1: 'Shrunk', 2: 'Reduced', 3: 'Reduced', 4: 'Reduced', 5: 'Reduced',
  6: 'Imploded', 8: 'Deflated', 9: 'Deflate64', 12: 'BZIP2', 14: 'LZMA', 93: 'Zstandard', 95: 'XZ', 98: 'PPMd',
}

export function zipMethodName(method: number): string {
  return METHOD_NAMES[method] ?? `Method ${method}`
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** Decompress one entry's bytes. */
export async function extractZipEntry(d: Uint8Array, entry: ZipEntry): Promise<Uint8Array> {
  if (entry.isDirectory) return new Uint8Array(0)
  if (entry.encrypted) throw new Error(`${entry.path} is encrypted`)
  const lh = entry.localHeaderOffset
  if (lh + 30 > d.length || u32(d, lh) !== LOCAL_SIG) {
    throw new Error(`ZIP local header for ${entry.path} is damaged`)
  }
  // The local header's name/extra lengths can differ from the central directory's
  const start = lh + 30 + u16(d, lh + 26) + u16(d, lh + 28)
  const packed = d.subarray(start, start + entry.compressedSize)
  if (packed.length < entry.compressedSize) throw new Error(`${entry.path} is truncated`)

  let out: Uint8Array
  switch (entry.method) {
    case 0: out = packed.slice(); break
    case 1: out = unshrink(packed, entry.uncompressedSize); break
    case 6: out = explodeEntry(packed, entry); break
    case 8: out = await inflateRaw(packed); break
    default:
      throw new Error(`${entry.path} uses ${zipMethodName(entry.method)} compression, which isn't supported`)
  }
  if (crc32(out) !== entry.crc) throw new Error(`${entry.path} failed its CRC check`)
  return out
}

/**
 * Implode, allowing for PKZIP 1.01/1.02, which picked the minimum match
 * length from the window size rather than the literal table. The two only
 * differ when exactly one of those options is set; such an archive read the
 * standard way comes out the wrong length or fails its CRC.
 */
function explodeEntry(packed: Uint8Array, entry: ZipEntry): Uint8Array {
  let error: unknown = null
  try {
    const out = explode(packed, entry.uncompressedSize, entry.flags)
    if (crc32(out) === entry.crc) return out
  } catch (e) {
    error = e
  }
  const ambiguous = ((entry.flags >> 1) & 1) !== ((entry.flags >> 2) & 1)
  if (ambiguous) {
    try {
      const out = explode(packed, entry.uncompressedSize, entry.flags, true)
      if (crc32(out) === entry.crc) return out
    } catch {
      // Not a PKZIP 1.01 archive either
    }
  }
  if (error) throw error
  throw new Error(`${entry.path} failed its CRC check`)
}

let crcTable: Uint32Array | null = null

/** Standard CRC-32 (IEEE 802.3), as used by ZIP. */
export function crc32(data: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      crcTable[n] = c >>> 0
    }
  }
  let crc = 0xffffffff
  for (const b of data) crc = crcTable[(crc ^ b) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}
