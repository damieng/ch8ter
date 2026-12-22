import type { FontWriteData } from '../fontSave'
import { writeBbc } from './bbcWriter'
import { writeCpcBasic } from './cpcBasicWriter'
import { spectrumFontBytes, SPECTRUM_LOAD_ADDRESS } from './spectrumCode'

const ascii = new TextEncoder()

// Different names can collapse to the same short disk filename.
function diskNames(fonts: FontWriteData[], width: number) {
  const used = new Set<string>()
  return fonts.map(font => {
    const base = font.fontName.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, width) || 'FONT'
    let name = base
    for (let i = 2; used.has(name); i++) {
      name = base.slice(0, width - String(i).length) + i
    }
    used.add(name)
    return ascii.encode(name.padEnd(width))
  })
}

/** Single-sided, 80-track Acorn DFS disk. The catalogue lists the highest sectors first. */
export function writeSsd(input: FontWriteData | FontWriteData[]): Uint8Array {
  const fonts = Array.isArray(input) ? input : [input]
  if (fonts.length > 31) throw new Error('A DFS disk holds up to 31 files')
  const names = diskNames(fonts, 7)
  const files = fonts.map(writeBbc)
  const sectors = 80 * 10
  const disk = new Uint8Array(sectors * 256)
  disk.set(diskNames([fonts[0]], 8)[0])
  const catalog = new DataView(disk.buffer, 256)
  catalog.setUint32(0, 0x20202020)
  catalog.setUint8(4, 1)
  catalog.setUint8(5, 8 * files.length)
  catalog.setUint16(6, sectors)
  let start = 2
  for (let i = files.length - 1; i >= 0; i--) {
    const bytes = files[i]
    if (!bytes.length) throw new Error('No BBC Micro characters in range 32-255')
    const p = 8 + 8 * i
    disk.set(names[i], p)
    disk[p + 7] = 0x24 // root directory ($), unlocked
    catalog.setUint16(p, 0x2000, true)
    catalog.setUint16(p + 2, 0xffff, true)
    catalog.setUint16(p + 4, bytes.length, true)
    catalog.setUint8(p + 6, 0xcc | (start >> 8)) // high address and sector bits
    catalog.setUint8(p + 7, start & 255)
    disk.set(bytes, start * 256)
    start += Math.ceil(bytes.length / 256)
  }
  return disk
}

/** DISCiPLE/+D CODE files. All 80 entries fit on side zero after the directory. */
export function writeMgt(input: FontWriteData | FontWriteData[]): Uint8Array {
  const fonts = Array.isArray(input) ? input : [input]
  if (fonts.length > 80) throw new Error('An MGT disk holds up to 80 files')
  const names = diskNames(fonts, 10)
  const disk = new Uint8Array(80 * 2 * 10 * 512)
  let sector = 0
  for (const [i, font] of fonts.entries()) {
    const bytes = spectrumFontBytes(font, 'MGT')
    const pos = Math.floor(i / 20) * 10240 + (i % 20) * 256
    const entry = new DataView(disk.buffer, pos, 256)
    const sectors = Math.ceil((9 + bytes.length) / 510)
    entry.setUint8(0, 4)
    disk.set(names[i], pos + 1)
    entry.setUint16(11, sectors)
    entry.setUint8(13, 4 + Math.floor(sector / 10))
    entry.setUint8(14, 1 + sector % 10)
    entry.setUint8(211, 3)
    entry.setUint16(212, bytes.length, true)
    entry.setUint16(214, SPECTRUM_LOAD_ADDRESS, true)
    entry.setUint16(216, 0xffff, true)
    const file = new Uint8Array(9 + bytes.length)
    file.set(disk.subarray(pos + 211, pos + 220))
    file.set(bytes, 9)
    for (let n = 0; n < sectors; n++, sector++) {
      disk[pos + 15 + (sector >> 3)] |= 1 << (sector & 7)
      const offset = ((4 + Math.floor(sector / 10)) * 20 + sector % 10) * 512
      disk.set(file.subarray(n * 510, (n + 1) * 510), offset)
      if (n + 1 < sectors)
        disk.set([4 + Math.floor((sector + 1) / 10), 1 + (sector + 1) % 10], offset + 510)
    }
  }
  return disk
}

function plus3Code(font: FontWriteData): Uint8Array {
  const bytes = spectrumFontBytes(font, '+3')
  const file = new Uint8Array(128 + bytes.length)
  const header = new DataView(file.buffer, 0, 128)
  file.set(ascii.encode('PLUS3DOS'))
  file.set([0x1a, 1, 0], 8)
  header.setUint32(11, file.length, true)
  header.setUint8(15, 3) // CODE
  header.setUint16(16, bytes.length, true)
  header.setUint16(18, SPECTRUM_LOAD_ADDRESS, true)
  file[127] = file.subarray(0, 127).reduce((sum, b) => sum + b, 0)
  file.set(bytes, 128)
  return file
}

type DskSystem = 'plus3' | 'cpc'

const dskTracks = 40
const dskSectors = 9
const dskTrackBytes = dskSectors * 512
const dskBlockBytes = 1024
const dskDirectoryBlocks = 2
const dskFileLimit = 64

function dskFiles(fonts: FontWriteData[], system: DskSystem) {
  return fonts.map(font => system === 'cpc' ? ascii.encode(writeCpcBasic(font) + '\x1a') : plus3Code(font))
}

function dskDirectoryOffset(system: DskSystem) {
  return system === 'cpc' ? 0 : dskTrackBytes
}

function fitsDsk(files: Uint8Array[], system: DskSystem) {
  let used = dskDirectoryBlocks
  for (const file of files) {
    const blocks = Math.ceil(file.length / dskBlockBytes)
    if (blocks > 16) return false
    used += blocks
  }
  return dskDirectoryOffset(system) + used * dskBlockBytes <= dskTracks * dskTrackBytes
}

export function canWriteDsk(fonts: FontWriteData[], system: DskSystem) {
  return fonts.length <= dskFileLimit && fonts.every(font => font.glyphCount > 0)
    && fitsDsk(dskFiles(fonts, system), system)
}

/** Standard CPCEMU DSK with one CP/M extent per font. CPC DATA and +3 use different sector IDs. */
export function writeDsk(input: FontWriteData | FontWriteData[], system: DskSystem): Uint8Array {
  const cpc = system === 'cpc'
  const fonts = Array.isArray(input) ? input : [input]
  if (fonts.length > dskFileLimit) throw new Error('A DSK directory holds up to 64 files')
  const files = dskFiles(fonts, system)
  if (!fitsDsk(files, system)) throw new Error('The collection does not fit on a DSK image')
  const names = diskNames(fonts, 8)
  const tracks = dskTracks, sectors = dskSectors, trackBytes = dskTrackBytes
  const logical = new Uint8Array(tracks * trackBytes).fill(0xe5)
  // +3 reserves track zero and describes the disk in its first sector.
  if (!cpc) {
    logical.fill(0, 0, 512)
    logical.set([0, 0, tracks, sectors, 2, 1, 3, 2, 42, 82])
  }
  const directory = dskDirectoryOffset(system)
  let block = dskDirectoryBlocks
  for (const [i, file] of files.entries()) {
    const blocks = Math.ceil(file.length / dskBlockBytes)
    const entry = logical.subarray(directory + i * 32, directory + (i + 1) * 32)
    entry.fill(0)
    entry.set(names[i], 1)
    entry.set(ascii.encode(cpc ? 'BAS' : 'BIN'), 9)
    entry[13] = file.length % 128
    entry[15] = Math.ceil(file.length / 128)
    logical.set(file, directory + block * dskBlockBytes)
    for (let n = 0; n < blocks; n++) entry[16 + n] = block++
  }

  const trackSize = 256 + trackBytes
  const disk = new Uint8Array(256 + tracks * trackSize)
  disk.set(ascii.encode('MV - CPCEMU Disk-File\r\nDisk-Info\r\nCh8ter'))
  disk.set([tracks, 1], 0x30)
  new DataView(disk.buffer).setUint16(0x32, trackSize, true)
  for (let t = 0; t < tracks; t++) {
    const offset = 256 + t * trackSize
    disk.set(ascii.encode('Track-Info\r\n'), offset)
    disk.set([t, 0, 0, 0, 2, sectors, 82, 0xe5], offset + 0x10)
    for (let i = 0; i < sectors; i++) {
      const id = (cpc ? 0xc1 : 1) + i
      disk.set([t, 0, id, 2], offset + 0x18 + 8 * i)
    }
    disk.set(logical.subarray(t * trackBytes, (t + 1) * trackBytes), offset + 256)
  }
  return disk
}
