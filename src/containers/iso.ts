/**
 * CD and DVD images (ISO 9660), with the long names of Rock Ridge and Joliet.
 * See docs/containers/iso.md.
 *
 * A disc can be larger than memory, so this reads only the folders, and then
 * the files that are asked for, from a `ByteSource`.
 */

export interface ByteSource {
  size: number
  read(offset: number, length: number): Promise<Uint8Array>
}

export function byteSource(data: Uint8Array | Blob): ByteSource {
  if (data instanceof Uint8Array) {
    return { size: data.length, read: async (offset, length) => data.slice(offset, offset + length) }
  }
  return {
    size: data.size,
    read: async (offset, length) => new Uint8Array(await data.slice(offset, offset + length).arrayBuffer()),
  }
}

/** A run of blocks on the disc. */
interface Extent { block: number; length: number }

export interface IsoFile {
  /** Full path on the disc, '/'-separated. */
  path: string
  size: number
  timestamp: Date | null
  /** Usually one. Files over 4 GB are in several parts. */
  extents: Extent[]
}

export interface Iso {
  files: IsoFile[]
  read(file: IsoFile): Promise<Uint8Array>
  /** The first bytes of a file, or all of one that is shorter. */
  readStart(file: IsoFile, length: number): Promise<Uint8Array>
}

const SECTOR = 2048
/** Where the volume descriptors start. */
const FIRST_DESCRIPTOR = 16

/** How an image stores each sector: its size there, and where the 2048 bytes of data start in it. */
const LAYOUTS = [
  { size: 2048, data: 0 },   // .iso
  { size: 2352, data: 16 },  // raw, mode 1
  { size: 2352, data: 24 },  // raw, mode 2
  { size: 2336, data: 8 },   // mode 2 without the sync and header
  { size: 2448, data: 16 },  // raw with subchannels, mode 1
  { size: 2448, data: 24 },  // raw with subchannels, mode 2
]
type Layout = typeof LAYOUTS[number]

/** Bytes from the start of an image that are enough for `isIso`. */
export const ISO_HEAD = (FIRST_DESCRIPTOR + 1) * 2448

const DAMAGED = 'The disc image is damaged or cut short'

const latin1 = new TextDecoder('windows-1252')
const utf8 = new TextDecoder('utf-8', { fatal: true })
const utf16 = new TextDecoder('utf-16be')

function textAt(data: Uint8Array, offset: number, text: string): boolean {
  return offset + text.length <= data.length &&
    [...text].every((c, i) => data[offset + i] === c.charCodeAt(0))
}

function findLayout(head: Uint8Array): Layout | undefined {
  return LAYOUTS.find(l => textAt(head, FIRST_DESCRIPTOR * l.size + l.data + 1, 'CD001'))
}

/** Whether a file, or the first `ISO_HEAD` bytes of one, is a disc image. */
export function isIso(head: Uint8Array): boolean {
  return findLayout(head) !== undefined
}

/** Say what an image that isn't ISO 9660 is, where that can be told. */
function unsupported(head: Uint8Array): Error {
  for (let s = FIRST_DESCRIPTOR; s * SECTOR < head.length; s++) {
    if (textAt(head, s * SECTOR + 1, 'NSR0')) return new Error('This disc uses the UDF file system, which is not supported')
  }
  if (textAt(head, 512, 'PM') || textAt(head, 1024, 'BD') || textAt(head, 1024, 'H+')) {
    return new Error('This is a Mac disc (HFS), which is not supported')
  }
  return new Error('Not an ISO 9660 disc image')
}

/** Date of a directory record, in the local time of whoever made the disc. */
function readDate(d: Uint8Array): Date | null {
  const [year, month, day, hour, minute, second] = d
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  return new Date(1900 + year, month - 1, day, hour, minute, second)
}

/** Drop the version number, and the dot of a name that has no extension. */
function plainName(name: string): string {
  return name.replace(/;\d*$/, '').replace(/\.$/, '')
}

function decodeUnixName(bytes: Uint8Array): string {
  try {
    return utf8.decode(bytes)
  } catch {
    return latin1.decode(bytes)
  }
}

interface Folder extends Extent { path: string }

interface DirRecord extends Extent {
  flags: number
  name: Uint8Array
  timestamp: Date | null
  /** Room for extensions, which Rock Ridge uses. */
  extra: Uint8Array
}

const FLAG_FOLDER = 2
/** The resource fork of a Mac file, listed beside the file under the same name. */
const FLAG_ASSOCIATED = 4
const FLAG_MORE_EXTENTS = 0x80

function parseRecord(d: Uint8Array): DirRecord {
  const nameEnd = 33 + d[32]
  if (d.length < 34 || nameEnd > d.length) throw new Error(DAMAGED)
  const view = new DataView(d.buffer, d.byteOffset, d.length)
  return {
    // An extended attribute record comes before the data
    block: view.getUint32(2, true) + d[1],
    length: view.getUint32(10, true),
    flags: d[25],
    name: d.subarray(33, nameEnd),
    timestamp: readDate(d.subarray(18, 24)),
    // Padded to an even offset
    extra: d.subarray(nameEnd + (nameEnd & 1)),
  }
}

/** Records fill a sector as far as they fit whole. Zeros follow up to the next one. */
function parseFolder(d: Uint8Array): DirRecord[] {
  const records: DirRecord[] = []
  for (let pos = 0; pos < d.length;) {
    const length = d[pos]
    if (length === 0) {
      pos = (Math.floor(pos / SECTOR) + 1) * SECTOR
      continue
    }
    if (pos + length > d.length) throw new Error(DAMAGED)
    records.push(parseRecord(d.subarray(pos, pos + length)))
    pos += length
  }
  return records
}

/** What Rock Ridge adds to a directory record. */
interface UnixInfo {
  name: string | null
  /** A link, or a folder that is listed again where it belongs. */
  skip: boolean
  /** Block of a folder that was moved because it was nested too deeply. */
  movedTo: number | null
}

const NO_UNIX_INFO: UnixInfo = { name: null, skip: false, movedTo: null }

/**
 * Bytes to skip in `extra` if the disc uses Rock Ridge, or null if it doesn't.
 * The first record of the root folder says so. CD-ROM XA puts 14 bytes before it.
 */
function unixSkip(root: DirRecord | undefined): number | null {
  for (const at of [0, 14]) {
    if (root && textAt(root.extra, at, 'SP\x07\x01\xbe\xef')) return root.extra[at + 6]
  }
  return null
}

export async function openIso(source: ByteSource): Promise<Iso> {
  const head = await source.read(0, ISO_HEAD)
  const layout = findLayout(head)
  if (!layout) throw unsupported(head)

  /** Read data by its place among the 2048-byte sectors, whatever surrounds them in the image. */
  async function readData(offset: number, length: number): Promise<Uint8Array> {
    if (length === 0) return new Uint8Array(0)
    const { size, data } = layout!
    const first = Math.floor(offset / SECTOR)
    const count = Math.ceil((offset + length) / SECTOR) - first
    const start = size === SECTOR ? offset : first * size
    const stored = size === SECTOR ? length : count * size
    if (start + stored > source.size) throw new Error(DAMAGED)
    const bytes = await source.read(start, stored)
    if (size === SECTOR) return bytes
    const out = new Uint8Array(count * SECTOR)
    for (let i = 0; i < count; i++) {
      out.set(bytes.subarray(i * size + data, i * size + data + SECTOR), i * SECTOR)
    }
    const skip = offset - first * SECTOR
    return out.subarray(skip, skip + length)
  }

  let primary: Uint8Array | undefined
  let joliet: Uint8Array | undefined
  for (let s = FIRST_DESCRIPTOR; s < FIRST_DESCRIPTOR + 64; s++) {
    const d = await readData(s * SECTOR, SECTOR)
    if (!textAt(d, 1, 'CD001') || d[0] === 255) break
    if (d[0] === 1) primary ??= d
    if (d[0] === 2 && ['%/@', '%/C', '%/E'].some(mark => textAt(d, 88, mark))) joliet ??= d
  }
  if (!primary) throw new Error(DAMAGED)

  const blockSize = primary[128] | (primary[129] << 8)
  if (![512, 1024, 2048].includes(blockSize)) throw new Error(DAMAGED)
  const readExtent = (e: Extent) => readData(e.block * blockSize, e.length)
  const rootOf = (descriptor: Uint8Array): Folder => {
    const { block, length } = parseRecord(descriptor.subarray(156, 190))
    return { path: '', block, length }
  }

  // Rock Ridge has the original names. Joliet cuts them at 64 characters.
  let root = rootOf(primary)
  const skip = unixSkip(parseFolder(await readExtent(root))[0])
  const useJoliet = skip === null && joliet !== undefined
  if (useJoliet) root = rootOf(joliet!)

  async function readUnixInfo(extra: Uint8Array): Promise<UnixInfo> {
    const info: UnixInfo = { ...NO_UNIX_INFO }
    const nameParts: number[] = []
    let rest: Uint8Array | null = extra.subarray(skip!)
    // What doesn't fit in the record continues elsewhere, more than once if need be
    for (let areas = 0; rest && areas < 32; areas++) {
      const area: Uint8Array = rest
      let next: Extent & { offset: number } | null = null
      for (let pos = 0; pos + 4 <= area.length;) {
        const length = area[pos + 2]
        if (length < 4 || pos + length > area.length) break
        const field = area.subarray(pos, pos + length)
        const view = new DataView(field.buffer, field.byteOffset, length)
        switch (latin1.decode(field.subarray(0, 2))) {
          case 'NM': nameParts.push(...field.subarray(5)); break
          case 'SL': case 'RE': info.skip = true; break
          case 'CL': if (length >= 12) info.movedTo = view.getUint32(4, true); break
          case 'CE':
            if (length >= 28) next = { block: view.getUint32(4, true), offset: view.getUint32(12, true), length: view.getUint32(20, true) }
            break
        }
        pos += length
      }
      rest = next && await readData(next.block * blockSize + next.offset, next.length)
    }
    if (nameParts.length) info.name = decodeUnixName(new Uint8Array(nameParts))
    return info
  }

  async function listFolder(folder: Folder): Promise<{ files: IsoFile[]; folders: Folder[] }> {
    const files: IsoFile[] = []
    const folders: Folder[] = []
    let extents: Extent[] = []
    for (const record of parseFolder(await readExtent(folder))) {
      // The folder itself and its parent
      if (record.name.length === 1 && record.name[0] <= 1) continue
      if (record.flags & FLAG_ASSOCIATED) continue
      const unix = skip === null ? NO_UNIX_INFO : await readUnixInfo(record.extra)
      if (unix.skip) continue
      const name = unix.name ?? plainName((useJoliet ? utf16 : latin1).decode(record.name))
      const path = folder.path + name
      if (unix.movedTo !== null) {
        // Its own first record has its length
        const self = parseFolder(await readData(unix.movedTo * blockSize, SECTOR))[0]
        if (!self) throw new Error(DAMAGED)
        folders.push({ path: path + '/', block: unix.movedTo, length: self.length })
        continue
      }
      if (record.flags & FLAG_FOLDER) {
        folders.push({ path: path + '/', block: record.block, length: record.length })
        continue
      }
      extents.push({ block: record.block, length: record.length })
      if (record.flags & FLAG_MORE_EXTENTS) continue
      files.push({ path, size: extents.reduce((sum, e) => sum + e.length, 0), timestamp: record.timestamp, extents })
      extents = []
    }
    return { files, folders }
  }

  const files: IsoFile[] = []
  // A damaged disc can have a folder that holds itself
  const seen = new Set([root.block])
  const queue = [root]
  while (queue.length) {
    const lists = await Promise.all(queue.splice(0, 32).map(listFolder))
    for (const list of lists) {
      for (const file of list.files) files.push(file)
      for (const folder of list.folders) {
        if (seen.has(folder.block)) continue
        seen.add(folder.block)
        queue.push(folder)
      }
    }
  }

  return {
    files,
    readStart: ({ extents: [first] }, length) => readExtent({ ...first, length: Math.min(length, first.length) }),
    async read(file) {
      if (file.extents.length === 1) return readExtent(file.extents[0])
      const out = new Uint8Array(file.size)
      let pos = 0
      for (const extent of file.extents) {
        out.set(await readExtent(extent), pos)
        pos += extent.length
      }
      return out
    },
  }
}
