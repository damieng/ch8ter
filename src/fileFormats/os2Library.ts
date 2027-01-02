// Resources in the libraries of OS/2, which are 16-bit (NE) or 32-bit (LX).
// See docs/formats/OS2-FNT.md.

export const FONT_DIRECTORY = 6
export const FONT = 7

export interface Os2Resource {
  type: number
  id: number
  data: Uint8Array
}

const DAMAGED = 'This OS/2 library is damaged or cut short'

function viewOf(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
}

function join(parts: Uint8Array[]): Uint8Array {
  const data = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0))
  let at = 0
  for (const part of parts) {
    data.set(part, at)
    at += part.length
  }
  return data
}

/**
 * Each resource is a segment, and the table of resources names the last of
 * those in the segment table. One that is longer than 64K goes on in the next
 * segment, under the same name.
 */
export function readNeResources(bytes: Uint8Array, header: number): Os2Resource[] {
  const view = viewOf(bytes)
  const segmentCount = view.getUint16(header + 0x1c, true)
  const segments = header + view.getUint16(header + 0x22, true)
  const names = header + view.getUint16(header + 0x24, true)
  const shift = view.getUint16(header + 0x32, true)
  const count = view.getUint16(header + 0x34, true)
  const first = segmentCount - count
  if (first < 0 || segments + segmentCount * 8 > bytes.length || names + count * 4 > bytes.length) throw new Error(DAMAGED)

  const found: { type: number; id: number; parts: Uint8Array[] }[] = []
  for (let i = 0; i < count; i++) {
    const type = view.getUint16(names + i * 4, true)
    const id = view.getUint16(names + i * 4 + 2, true)
    const segment = segments + (first + i) * 8
    const start = view.getUint16(segment, true) * 2 ** shift
    const part = bytes.subarray(start, start + (view.getUint16(segment + 2, true) || 0x10000))
    const last = found[found.length - 1]
    if (last?.type === type && last.id === id) last.parts.push(part)
    else found.push({ type, id, parts: [part] })
  }
  return found.map(({ type, id, parts }) => ({ type, id, data: join(parts) }))
}

/** What a page of an LX library is. */
const PLAIN_PAGE = 0
const REPEATS_PAGE = 1
const COMPRESSED_PAGE = 5

/** Resources are in objects, which are made of pages that can have their repeats taken out. */
export function readLxResources(bytes: Uint8Array, header: number): Os2Resource[] {
  if (header + 0xb0 > bytes.length) throw new Error(DAMAGED)
  const view = viewOf(bytes)
  const field = (offset: number) => view.getUint32(header + offset, true)
  const pageSize = field(0x28)
  const pageShift = field(0x2c)
  const objects = header + field(0x40)
  const pages = header + field(0x48)
  const resources = header + field(0x50)
  const count = field(0x54)
  const pageData = field(0x80)
  if (resources + count * 14 > bytes.length || objects + field(0x44) * 24 > bytes.length || pages + field(0x14) * 8 > bytes.length) {
    throw new Error(DAMAGED)
  }

  function readPage(index: number, out: Uint8Array) {
    const entry = pages + index * 8
    const start = pageData + view.getUint32(entry, true) * 2 ** pageShift
    const size = view.getUint16(entry + 4, true)
    const kind = view.getUint16(entry + 6, true)
    if (kind === COMPRESSED_PAGE) throw new Error('This OS/2 library is compressed (EXEPACK:2), which is not supported')
    if (kind !== PLAIN_PAGE && kind !== REPEATS_PAGE) return // Empty
    if (start + size > bytes.length || size > pageSize && kind === PLAIN_PAGE) throw new Error(DAMAGED)
    if (kind === PLAIN_PAGE) {
      out.set(bytes.subarray(start, start + size).subarray(0, out.length))
      return
    }
    // How many times to repeat, how many bytes, and the bytes
    let to = 0
    for (let at = start; at + 4 <= start + size && to < out.length;) {
      const times = view.getUint16(at, true)
      const piece = bytes.subarray(at + 4, at + 4 + view.getUint16(at + 2, true))
      at += 4 + piece.length
      for (let i = 0; i < times && piece.length && to < out.length; i++) {
        out.set(piece.subarray(0, out.length - to), to)
        to += piece.length
      }
    }
  }

  const loaded = new Map<number, Uint8Array>()
  function readObject(number: number): Uint8Array {
    let data = loaded.get(number)
    if (data) return data
    if (number < 1 || number > field(0x44)) throw new Error(DAMAGED)
    const object = objects + (number - 1) * 24
    const first = view.getUint32(object + 12, true) - 1
    const length = view.getUint32(object + 16, true)
    if (first < 0 || first + length > field(0x14) || length * pageSize > 0x4000000) throw new Error(DAMAGED)
    data = new Uint8Array(length * pageSize)
    for (let i = 0; i < length; i++) readPage(first + i, data.subarray(i * pageSize, (i + 1) * pageSize))
    loaded.set(number, data)
    return data
  }

  return Array.from({ length: count }, (_, i) => {
    const entry = resources + i * 14
    const start = view.getUint32(entry + 10, true)
    return {
      type: view.getUint16(entry, true),
      id: view.getUint16(entry + 2, true),
      data: readObject(view.getUint16(entry + 8, true)).subarray(start, start + view.getUint32(entry + 4, true)),
    }
  })
}

/** A segment holds up to 64K, where a length of 0 stands for all of it. */
const SEGMENT_SIZE = 0x10000
const HEADER = 0x40

/**
 * A 16-bit library, which every version of OS/2 can load. It is laid out like
 * the ones IBM made, which also have a segment of code ahead of the resources.
 */
export function writeNeLibrary(name: string, resources: Os2Resource[]): Uint8Array {
  const code = Uint8Array.of(0xb8, 1, 0, 0xcb) // Returns 1
  const segments: { data: Uint8Array; flags: number }[] = [{ data: code, flags: 0x2c10 }]
  const names: number[] = []
  for (const { type, id, data } of resources) {
    for (let at = 0; at === 0 || at < data.length; at += SEGMENT_SIZE) {
      segments.push({ data: data.subarray(at, at + SEGMENT_SIZE), flags: type === FONT ? 0x1cb1 : 0x0cf1 })
      names.push(type, id)
    }
  }

  // OS/2 knows a library by this name
  const module = name.toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, 8) || 'FONT'
  const moduleName = [module.length, ...new TextEncoder().encode(module), 0, 0, 0]
  const segmentTable = HEADER + 0x40
  const resourceTable = segmentTable + segments.length * 8
  const residentNames = resourceTable + names.length * 2
  const entries = residentNames + moduleName.length
  const otherNames = entries + 2
  const start = otherNames + moduleName.length

  // Segments start at a multiple of this size, counted in 16 bits
  let shift = 4
  const align = (n: number) => Math.ceil(n / 2 ** shift)
  const end = () => segments.reduce((at, { data }) => at + align(data.length), align(start))
  while (end() > 0xffff) shift++

  const out = new Uint8Array(end() * 2 ** shift)
  const view = new DataView(out.buffer)
  const word = (at: number, value: number) => view.setUint16(at, value, true)
  out.set([0x4d, 0x5a]) // MZ
  const pages = Math.ceil(out.length / 512)
  word(0x02, out.length % 512)
  word(0x04, Math.min(pages, 0xffff))
  word(0x08, 4)
  word(0x18, 0x40)
  view.setUint32(0x3c, HEADER, true)

  out.set([0x4e, 0x45, 5, 10], HEADER) // NE, and the version of the linker
  word(HEADER + 0x04, entries - HEADER)
  word(HEADER + 0x06, 2)
  word(HEADER + 0x0c, 0x8001) // Library
  word(HEADER + 0x1c, segments.length)
  word(HEADER + 0x20, moduleName.length)
  word(HEADER + 0x22, segmentTable - HEADER)
  word(HEADER + 0x24, resourceTable - HEADER)
  word(HEADER + 0x26, residentNames - HEADER)
  word(HEADER + 0x28, entries - HEADER)
  word(HEADER + 0x2a, entries - HEADER)
  view.setUint32(HEADER + 0x2c, otherNames, true)
  word(HEADER + 0x32, shift)
  word(HEADER + 0x34, names.length / 2)
  out[HEADER + 0x36] = 1 // OS/2

  names.forEach((value, i) => word(resourceTable + i * 2, value))
  out.set(moduleName, residentNames)
  out.set(moduleName, otherNames)
  let at = align(start)
  segments.forEach(({ data, flags }, i) => {
    const entry = segmentTable + i * 8
    word(entry, at)
    word(entry + 2, data.length & 0xffff)
    word(entry + 4, flags)
    word(entry + 6, data.length & 0xffff)
    out.set(data, at * 2 ** shift)
    at += align(data.length)
  })
  return out
}
