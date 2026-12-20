import type { FontWriteData } from '../fontSave'
import { writeBbc } from './bbcWriter'
import { writeCpcBasic } from './cpcBasicWriter'
import { spectrumFontBytes, SPECTRUM_LOAD_ADDRESS } from './spectrumCode'

const ascii = new TextEncoder()

function diskName(font: FontWriteData, width: number): Uint8Array {
  const name = font.fontName.toUpperCase().replace(/[^A-Z0-9]/g, '') || 'FONT'
  return ascii.encode(name.slice(0, width).padEnd(width))
}

/** Single-sided, 80-track Acorn DFS disk. The two catalogue sectors precede the file. */
export function writeSsd(font: FontWriteData): Uint8Array {
  const bytes = writeBbc(font)
  if (!bytes.length) throw new Error('No BBC Micro characters in range 32-255')
  const sectors = 80 * 10
  const disk = new Uint8Array(sectors * 256)
  disk.set(diskName(font, 8))
  disk.set(diskName(font, 7), 8)
  disk[15] = 0x24 // root directory ($), unlocked
  const catalog = new DataView(disk.buffer, 256)
  catalog.setUint32(0, 0x20202020) // remaining four title characters
  catalog.setUint8(4, 1) // write cycle
  catalog.setUint8(5, 8) // one eight-byte entry
  catalog.setUint16(6, sectors) // big endian, no boot option
  catalog.setUint16(8, 0x2000, true)
  catalog.setUint16(10, 0xffff, true)
  catalog.setUint16(12, bytes.length, true)
  catalog.setUint8(14, 0xcc) // high address bits for load &FFFF2000, exec &FFFFFFFF
  catalog.setUint8(15, 2)
  disk.set(bytes, 2 * 256)
  return disk
}

/** DISCiPLE/+D CODE file. Even a full 256-glyph font fits on the first data track. */
export function writeMgt(font: FontWriteData): Uint8Array {
  const bytes = spectrumFontBytes(font, 'MGT')
  const disk = new Uint8Array(80 * 2 * 10 * 512)
  const entry = new DataView(disk.buffer, 0, 256)
  const sectors = Math.ceil((9 + bytes.length) / 510)
  entry.setUint8(0, 4) // directory type CODE
  disk.set(diskName(font, 10), 1)
  entry.setUint16(11, sectors) // big endian
  entry.setUint8(13, 4) // first free track after the directory
  entry.setUint8(14, 1)
  entry.setUint8(15, (1 << sectors) - 1) // sector map starts at track 4, LSB first
  entry.setUint8(211, 3) // Spectrum CODE header, also stored in the file
  entry.setUint16(212, bytes.length, true)
  entry.setUint16(214, SPECTRUM_LOAD_ADDRESS, true)
  entry.setUint16(216, 0xffff, true)

  const file = new Uint8Array(9 + bytes.length)
  file.set(disk.subarray(211, 220))
  file.set(bytes, 9)
  for (let i = 0; i < sectors; i++) {
    const offset = (4 * 2 * 10 + i) * 512 // sides alternate in an MGT image
    disk.set(file.subarray(i * 510, (i + 1) * 510), offset)
    if (i + 1 < sectors) disk.set([4, i + 2], offset + 510)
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

/** Standard CPCEMU DSK with one CP/M extent. CPC DATA and +3 use different sector IDs. */
export function writeDsk(font: FontWriteData, system: 'plus3' | 'cpc'): Uint8Array {
  const cpc = system === 'cpc'
  const file = cpc ? ascii.encode(writeCpcBasic(font) + '\x1a') : plus3Code(font)
  const tracks = 40, sectors = 9, trackBytes = sectors * 512
  const logical = new Uint8Array(tracks * trackBytes).fill(0xe5)
  // +3 reserves track zero and describes the disk in its first sector.
  if (!cpc) {
    logical.fill(0, 0, 512)
    logical.set([0, 0, tracks, sectors, 2, 1, 3, 2, 42, 82])
  }
  const directory = cpc ? 0 : trackBytes
  const entry = logical.subarray(directory, directory + 32)
  entry.fill(0)
  entry.set(diskName(font, 8), 1)
  entry.set(ascii.encode(cpc ? 'BAS' : 'BIN'), 9)
  entry[13] = file.length % 128
  entry[15] = Math.ceil(file.length / 128)
  // Blocks 0 and 1 hold the directory. A full SYMBOL listing fits in 16 blocks.
  for (let i = 0; i < Math.ceil(file.length / 1024); i++) entry[16 + i] = 2 + i
  logical.set(file, directory + 2048)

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
