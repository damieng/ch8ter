// Standard and extended CPCEMU images, single-sided 9 x 512-byte tracks.
// A physical track can be interleaved. CP/M reads sectors in ID order.
const text = new TextDecoder()
const trackBytes = 9 * 512

function logicalDisk(image: Uint8Array) {
  const signature = text.decode(image.subarray(0, 34))
  const extended = signature === 'EXTENDED CPC DSK File\r\nDisk-Info\r\n'
  if (image.length < 256 || (!extended && signature !== 'MV - CPCEMU Disk-File\r\nDisk-Info\r\n')) {
    throw new Error('Invalid DSK header')
  }
  const tracks = image[0x30]
  if (!tracks || tracks > 84 || image[0x31] !== 1) throw new Error('Expected a single-sided DSK image')
  const view = new DataView(image.buffer, image.byteOffset, image.length)
  const disk = new Uint8Array(tracks * trackBytes)
  const unformatted = new Set<number>()
  let firstId = 0
  let offset = 256
  for (let t = 0; t < tracks; t++) {
    const size = extended ? image[0x34 + t] * 256 : view.getUint16(0x32, true)
    // An extended image gives a track that was never formatted a size of zero
    // and stores nothing for it. Track zero must exist to identify the disk.
    if (extended && size === 0 && t > 0) {
      unformatted.add(t)
      continue
    }
    if (size < trackBytes + 256 || offset + size > image.length ||
        text.decode(image.subarray(offset, offset + 10)) !== 'Track-Info') {
      throw new Error('Missing or truncated DSK track ' + t)
    }
    if (image[offset + 0x15] !== 9) throw new Error('Expected 9 sectors per DSK track')
    const ids = Array.from({ length: 9 }, (_, i) => image[offset + 0x1a + i * 8])
    if (t === 0) firstId = Math.min(...ids)
    if (new Set(ids).size !== 9) throw new Error('Duplicate DSK sector ID')
    for (const [i, id] of ids.entries()) {
      const info = offset + 0x18 + i * 8
      const length = extended ? view.getUint16(info + 6, true) : 512
      if (id < firstId || id >= firstId + 9 || image[info + 3] !== 2 || length !== 512) {
        throw new Error('Unsupported DSK sector layout')
      }
      const pos = offset + 256 + i * 512
      disk.set(image.subarray(pos, pos + 512), t * trackBytes + (id - firstId) * 512)
    }
    offset += size
  }
  return { disk, firstId, unformatted }
}

export function readDsk(image: Uint8Array) {
  const { disk, firstId, unformatted } = logicalDisk(image)
  // CPC DATA, CPC System and +3DOS use 1K blocks and two directory blocks.
  const reserved = firstId === 0xc1 ? 0 : firstId === 0x41 ? 2 : 1
  if (firstId !== 1 && firstId !== 0xc1 && firstId !== 0x41) throw new Error('Unknown DSK sector IDs')
  if (firstId === 1 && disk[0] !== 0xe5 && disk[2] !== 0 &&
      (disk[0] !== 0 || disk[3] !== 9 || disk[4] !== 2 || disk[5] !== 1 || disk[6] !== 3 || disk[7] !== 2)) {
    throw new Error('Unsupported +3 disk specification')
  }
  const volume = disk.subarray(reserved * trackBytes)
  if (volume.length < 2048 || volume.length > 256 * 1024) throw new Error('Unsupported CP/M volume size')
  const readable = (pos: number, count: number) =>
    pos + count <= volume.length &&
    !unformatted.has(reserved + Math.floor(pos / trackBytes)) &&
    !unformatted.has(reserved + Math.floor((pos + count - 1) / trackBytes))
  const files = new Map<string, { name: string; ext: string; parts: Map<number, Uint8Array> }>()
  for (let pos = 0; pos < 2048; pos += 32) {
    const entry = volume.subarray(pos, pos + 32)
    if (entry[0] > 15 || !entry[15] || entry[15] > 128) continue
    const name = text.decode(entry.slice(1, 9).map(b => b & 127)).trim()
    const ext = text.decode(entry.slice(9, 12).map(b => b & 127)).trim().toUpperCase()
    const key = entry[0] + ':' + name + '.' + ext
    const extent = (entry[14] & 63) * 32 + (entry[12] & 31)
    const data = new Uint8Array(entry[15] * 128)
    let written = 0
    for (let i = 16; written < data.length; i++) {
      const block = entry[i] * 1024
      const count = Math.min(1024, data.length - written)
      if (block < 2048 || !readable(block, count)) break
      data.set(volume.subarray(block, block + count), written)
      written += count
    }
    if (written !== data.length || !name) continue
    if (!files.has(key)) files.set(key, { name, ext, parts: new Map() })
    const length = entry[13] > 0 && entry[13] < 128 ? data.length - 128 + entry[13] : data.length
    files.get(key)!.parts.set(extent, data.subarray(0, length))
  }
  const entries = []
  for (const { name, ext, parts } of files.values()) {
    if (!parts.has(0)) continue
    const data = new Uint8Array(parts.size * 16384)
    let length = 0
    for (let i = 0; i < parts.size; i++) {
      const part = parts.get(i)
      if (!part) break
      data.set(part, length)
      length += part.length
    }
    entries.push({ name, ext, data: data.subarray(0, length) })
  }
  return { cpc: firstId !== 1, entries }
}
