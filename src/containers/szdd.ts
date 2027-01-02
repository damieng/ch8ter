/**
 * Files compressed with Microsoft's COMPRESS.EXE, as on the install disks of
 * Windows 3.x. Each is a single file, a list of literal bytes and copies from
 * the last 4K.
 */

const SIGNATURE = [0x53, 0x5a, 0x44, 0x44, 0x88, 0xf0, 0x27, 0x33] // SZDD...
const HEADER_SIZE = 14
const WINDOW = 4096

export function isSzdd(data: Uint8Array): boolean {
  return data.length > HEADER_SIZE && SIGNATURE.every((byte, i) => data[i] === byte)
}

/** The name it had before its last letter became "_". */
export function szddName(name: string, data: Uint8Array): string {
  return name.endsWith('_') && data[9] ? name.slice(0, -1) + String.fromCharCode(data[9]) : name
}

export function expandSzdd(data: Uint8Array): Uint8Array {
  const size = new DataView(data.buffer, data.byteOffset).getUint32(10, true)
  // Two bytes give at most 18
  if (size > data.length * 9) throw new Error('This compressed file is damaged')
  const out = new Uint8Array(size)
  // Copies can come from before the start, where there are only spaces
  const window = new Uint8Array(WINDOW).fill(0x20)
  let to = 0
  let windowAt = WINDOW - 16
  const put = (byte: number) => {
    if (to < size) out[to++] = byte
    window[windowAt] = byte
    windowAt = (windowAt + 1) % WINDOW
  }
  for (let at = HEADER_SIZE; at < data.length && to < size;) {
    const kinds = data[at++]
    for (let bit = 0; bit < 8 && at < data.length && to < size; bit++) {
      if (kinds >> bit & 1) {
        put(data[at++])
        continue
      }
      const from = data[at] | (data[at + 1] & 0xf0) << 4
      const length = (data[at + 1] & 15) + 3
      at += 2
      for (let i = 0; i < length; i++) put(window[(from + i) % WINDOW])
    }
  }
  if (to < size) throw new Error('This compressed file is damaged')
  return out
}
