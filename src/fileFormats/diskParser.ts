import { readDsk } from '../containers/dsk'
import { parseBbc } from './bbcParser'
import { amsdosHeader, parseCpcBasic } from './cpcBasicParser'

export interface DiskFont {
  fontName: string
  fontData: Uint8Array
  startChar: number
  populated?: Set<number>
  detectedCharset: 'zx' | 'bbc' | 'cpc'
}

const text = new TextDecoder()

function readSsd(disk: Uint8Array): DiskFont[] {
  if (disk.length < 512 || disk[261] % 8 || disk[261] > 248) throw new Error('Invalid DFS catalogue')
  const sectors = (disk[262] & 3) * 256 + disk[263]
  const fonts: DiskFont[] = []
  for (let p = 8; p <= disk[261]; p += 8) {
    const high = disk[p + 262]
    const start = (high & 3) * 256 + disk[p + 263]
    const length = (high & 0x30) * 4096 + disk[p + 261] * 256 + disk[p + 260]
    const end = start * 256 + length
    if (start < 2 || end > sectors * 256 || end > disk.length || length < 10) continue
    const bytes = disk.slice(start * 256, end)
    // DFS has no file type. Require a run of definitions, not stray VDU bytes in code.
    let run = 0
    for (let i = 0; i + 10 <= bytes.length; i++) {
      if (bytes[i] === 23 && bytes[i + 1] >= 32) {
        run++
        i += 9
      } else run = 0
      if (run >= 4) break
    }
    if (run < 4 && run * 10 !== length) continue
    const name = text.decode(disk.subarray(p, p + 7)).trim()
    const dir = String.fromCharCode(disk[p + 7] & 127)
    fonts.push({ ...parseBbc(bytes.buffer), fontName: dir === '$' ? name : dir + '.' + name, detectedCharset: 'bbc' })
  }
  return fonts
}

// Like TAP, CODE has no explicit font flag. Accept character tables, not arbitrary programs.
function fontSize(size: number) {
  return size >= 768 && size <= 2048 && size % 8 === 0
}

function readMgt(disk: Uint8Array): DiskFont[] {
  if (disk.length !== 819200) throw new Error('Expected an 800 KiB MGT image')
  const fonts: DiskFont[] = []
  for (let i = 0; i < 80; i++) {
    // The directory occupies four tracks on side zero. Tracks alternate sides.
    const pos = Math.floor(i / 20) * 10240 + (i % 20) * 256
    const entry = disk.subarray(pos, pos + 256)
    if ((entry[0] & 63) !== 4 || entry[211] !== 3) continue
    const length = entry[212] + entry[213] * 256
    const count = entry[11] * 256 + entry[12]
    if (!fontSize(length) || count !== Math.ceil((length + 9) / 510)) continue
    const file = new Uint8Array(count * 510)
    let track = entry[13], sector = entry[14]
    const seen = new Set<number>()
    for (let s = 0; s < count; s++) {
      const cylinder = track & 127, side = track >> 7
      if (track < 4 || cylinder >= 80 || sector < 1 || sector > 10) break
      const offset = ((2 * cylinder + side) * 10 + sector - 1) * 512
      if (seen.has(offset)) break
      seen.add(offset)
      file.set(disk.subarray(offset, offset + 510), s * 510)
      track = disk[offset + 510]
      sector = disk[offset + 511]
    }
    if (seen.size !== count || track || sector || file[0] !== 3 || file[1] + 256 * file[2] !== length) continue
    const fontName = text.decode(entry.subarray(1, 11)).trim()
    fonts.push({ fontName, fontData: file.slice(9, 9 + length), startChar: 0, detectedCharset: 'zx' })
  }
  return fonts
}

function readDskFonts(disk: Uint8Array) {
  const { cpc, entries } = readDsk(disk)
  const fonts: DiskFont[] = []
  for (const { name, ext, data } of entries) {
    if (data.length >= 128 && text.decode(data.subarray(0, 8)) === 'PLUS3DOS') {
      const sum = data.subarray(0, 127).reduce((n, b) => n + b, 0)
      const view = new DataView(data.buffer, data.byteOffset)
      const length = view.getUint16(16, true)
      if (data[8] !== 26 || data[15] !== 3 || (sum & 255) !== data[127] || !fontSize(length) ||
          view.getUint32(11, true) !== length + 128 || length + 128 > data.length) continue
      fonts.push({ fontName: name, fontData: data.slice(128, 128 + length), startChar: 0, detectedCharset: 'zx' })
    } else if (cpc) {
      try {
        const header = amsdosHeader(data)
        if (header?.type === 2 && [768, 1024, 2048].includes(header.data.length)) {
          fonts.push({ fontName: name, fontData: header.data.slice(), startChar: 0, detectedCharset: 'cpc' })
        } else if (ext === 'BAS' || header?.type === 0) {
          fonts.push({ ...parseCpcBasic(data), fontName: name, detectedCharset: 'cpc' })
        }
      } catch {
        // A disk can contain unrelated BASIC programs alongside fonts.
      }
    }
  }
  return { format: cpc ? 'Amstrad CPC DSK' : 'ZX Spectrum +3 DSK', fonts }
}

export function isFontDisk(name: string): boolean {
  return /\.(ssd|mgt|dsk)$/i.test(name)
}

export function parseFontDisk(name: string, buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer)
  const result = /\.ssd$/i.test(name) ? { format: 'BBC Micro DFS', fonts: readSsd(bytes) }
    : /\.mgt$/i.test(name) ? { format: 'ZX Spectrum MGT', fonts: readMgt(bytes) }
    : readDskFonts(bytes)
  if (!result.fonts.length) throw new Error('No supported fonts found in ' + result.format + ' disk image')
  return result
}
