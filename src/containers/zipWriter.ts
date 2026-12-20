import { crc32 } from './crc32'

/** Write a deterministic, uncompressed ZIP with UTF-8 paths. */
export function writeStoredZip(files: { path: string; data: Uint8Array }[]): Uint8Array {
  if (files.length >= 0xffff) throw new Error('Too many files for a standard ZIP archive')
  const encoder = new TextEncoder()
  let localSize = 0
  let directorySize = 0
  const entries = files.map(({ path, data }) => {
    const name = encoder.encode(path)
    if (name.length > 0xffff) throw new Error('ZIP file name is too long')
    const offset = localSize
    localSize += 30 + name.length + data.length
    directorySize += 46 + name.length
    return { name, data, offset }
  })
  const size = localSize + directorySize + 22
  if (size >= 0xffffffff) throw new Error('Archive exceeds the standard ZIP size limit')
  const bytes = new Uint8Array(size)
  const view = new DataView(bytes.buffer)
  const u16 = (at: number, n: number) => view.setUint16(at, n, true)
  const u32 = (at: number, n: number) => view.setUint32(at, n, true)
  let directory = localSize
  for (const { name, data, offset } of entries) {
    u32(offset, 0x04034b50)
    u16(offset + 4, 20) // version needed
    u16(offset + 6, 0x0800) // UTF-8, method 0 (stored)
    u16(offset + 12, 0x0021) // DOS date 1980-01-01
    u32(offset + 14, crc32(data))
    u32(offset + 18, data.length)
    u32(offset + 22, data.length)
    u16(offset + 26, name.length)
    bytes.set(name, offset + 30)
    bytes.set(data, offset + 30 + name.length)

    u32(directory, 0x02014b50)
    u16(directory + 4, 20) // version made by
    // The fields from version needed through extra length are identical.
    bytes.copyWithin(directory + 6, offset + 4, offset + 30)
    u32(directory + 42, offset)
    bytes.set(name, directory + 46)
    directory += 46 + name.length
  }
  u32(directory, 0x06054b50)
  u16(directory + 8, entries.length)
  u16(directory + 10, entries.length)
  u32(directory + 12, directorySize)
  u32(directory + 16, localSize)
  return bytes
}
