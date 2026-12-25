// Archive listing and on-demand extraction for LHA, ZIP and RAR.
//
// ZIP and RAR fixtures are built here byte by byte, so each test states
// exactly what the archive holds. LHA uses the real archives in testFixtures.

import { describe, it, expect, beforeAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { deflateRawSync } from 'node:zlib'
import {
  detectArchive, openArchive, entryFileName, mightOpen, siblingImages, type ArchiveEntry,
} from './archive'
import { crc32 } from './zip'
import { setRarWasmLoader } from './rar'
import { parseLha } from './lha'
import { remapWindowKey } from '../persistence'

const enc = new TextEncoder()

function u16(n: number): number[] { return [n & 0xff, (n >>> 8) & 0xff] }
function u32(n: number): number[] { return [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff] }

/** 1999-12-31 23:58:30 as an MS-DOS date/time pair. */
const DOS_TIME = (23 << 11) | (58 << 5) | 15
const DOS_DATE = ((1999 - 1980) << 9) | (12 << 5) | 31

interface ZipInput { name: string; data?: Uint8Array; deflate?: boolean; dir?: boolean }

/** Build a ZIP with stored and deflated entries. */
function buildZip(files: ZipInput[], comment = ''): Uint8Array {
  const local: number[] = []
  const central: number[] = []
  for (const f of files) {
    const name = enc.encode(f.name)
    const data = f.data ?? new Uint8Array(0)
    const packed = f.deflate ? new Uint8Array(deflateRawSync(data)) : data
    const crc = crc32(data)
    const offset = local.length
    local.push(
      ...u32(0x04034b50), ...u16(20), ...u16(0x800), ...u16(f.deflate ? 8 : 0),
      ...u16(DOS_TIME), ...u16(DOS_DATE), ...u32(crc), ...u32(packed.length), ...u32(data.length),
      ...u16(name.length), ...u16(0), ...name, ...packed,
    )
    central.push(
      ...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x800), ...u16(f.deflate ? 8 : 0),
      ...u16(DOS_TIME), ...u16(DOS_DATE), ...u32(crc), ...u32(packed.length), ...u32(data.length),
      ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0),
      ...u32(f.dir ? 0x10 : 0x20), ...u32(offset), ...name,
    )
  }
  const c = enc.encode(comment)
  const eocd = [
    ...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length),
    ...u32(central.length), ...u32(local.length), ...u16(c.length), ...c,
  ]
  return new Uint8Array([...local, ...central, ...eocd])
}

/** A RAR 2.9 (RAR4) block with its header CRC filled in. */
function rarBlock(type: number, flags: number, body: number[]): number[] {
  const head = [type, ...u16(flags), ...u16(7 + body.length), ...body]
  return [...u16(crc32(new Uint8Array(head)) & 0xffff), ...head]
}

/** Build a RAR4 archive whose files are stored uncompressed. */
function buildRar(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const out = [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x00]
  out.push(...rarBlock(0x73, 0, [...u16(0), ...u32(0)]))
  for (const f of files) {
    const name = enc.encode(f.name)
    out.push(...rarBlock(0x74, 0x8000, [
      ...u32(f.data.length), ...u32(f.data.length), 2, ...u32(crc32(f.data)),
      ...u16(DOS_TIME), ...u16(DOS_DATE), 29, 0x30, ...u16(name.length), ...u32(0x20), ...name,
    ]), ...f.data)
  }
  out.push(...rarBlock(0x7b, 0x4000, []))
  return new Uint8Array(out)
}

const font8x8 = new Uint8Array(2048).map((_, i) => (i * 37) & 0xff)
const readme = enc.encode('A font. '.repeat(40))

describe('detectArchive', () => {
  it('goes by extension first', () => {
    const none = new Uint8Array(32)
    expect(detectArchive('x.LHA', none)).toBe('LHA')
    expect(detectArchive('x.lzh', none)).toBe('LHA')
    expect(detectArchive('x.zip', none)).toBe('ZIP')
    expect(detectArchive('x.rar', none)).toBe('RAR')
    expect(detectArchive('x.psf', none)).toBeNull()
  })

  it('recognises signatures when the extension says nothing', () => {
    expect(detectArchive('download', buildZip([{ name: 'a.ch8', data: font8x8 }]))).toBe('ZIP')
    expect(detectArchive('download', buildRar([{ name: 'a.ch8', data: font8x8 }]))).toBe('RAR')
    const lha = new Uint8Array(readFileSync(resolve(__dirname, '../testFixtures/lha/lh5.lzh')))
    expect(detectArchive('download', lha)).toBe('LHA')
  })
})

describe('ZIP', () => {
  it('lists files, dropping directory entries', async () => {
    const zip = buildZip([
      { name: 'fonts/', dir: true },
      { name: 'fonts/bold.ch8', data: font8x8, deflate: true },
      { name: 'README.TXT', data: readme },
    ], 'archive comment')
    const archive = await openArchive('ZIP', zip)
    expect(archive.format).toBe('ZIP')
    expect(archive.entries.map(e => e.path)).toEqual(['fonts/bold.ch8', 'README.TXT'])
    const bold = archive.entries[0]
    expect(bold.size).toBe(2048)
    expect(bold.method).toBe('Deflated')
    expect(bold.compressedSize).toBeLessThan(2048)
    expect(bold.timestamp).toEqual(new Date(1999, 11, 31, 23, 58, 30))
  })

  it('extracts stored and deflated entries', async () => {
    const archive = await openArchive('ZIP', buildZip([
      { name: 'a.ch8', data: font8x8, deflate: true },
      { name: 'b.txt', data: readme },
    ]))
    expect(await archive.extract(archive.entries[0])).toEqual(font8x8)
    expect(await archive.extract(archive.entries[1])).toEqual(readme)
  })

  it('rejects an entry whose data fails its CRC', async () => {
    const zip = buildZip([{ name: 'a.ch8', data: font8x8 }])
    zip[30 + 'a.ch8'.length + 10] ^= 0xff
    const archive = await openArchive('ZIP', zip)
    await expect(archive.extract(archive.entries[0])).rejects.toThrow(/CRC/)
  })

  it('rejects something that is not a ZIP', async () => {
    await expect(openArchive('ZIP', new Uint8Array(100))).rejects.toThrow(/Not a ZIP/)
  })
})

describe('LHA', () => {
  it('lists and extracts the same bytes the full parser produces', async () => {
    const data = new Uint8Array(readFileSync(resolve(__dirname, '../testFixtures/lha/subdir.lzh')))
    const full = parseLha(data).entries.filter(e => !e.isDirectory)
    const archive = await openArchive('LHA', data)
    expect(archive.entries.map(e => e.path)).toEqual(full.map(e => (e.directory + e.filename).replace(/\\/g, '/')))
    for (let i = 0; i < full.length; i++) {
      expect(await archive.extract(archive.entries[i])).toEqual(full[i].data)
    }
  })
})

describe('RAR', () => {
  beforeAll(() => {
    const wasm = readFileSync(resolve(__dirname, '../../node_modules/node-unrar-js/esm/js/unrar.wasm'))
    setRarWasmLoader(async () => wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) as ArrayBuffer)
  })

  it('lists and extracts entries', async () => {
    const rar = buildRar([
      { name: 'fonts\\thin.ch8', data: font8x8 },
      { name: 'readme.txt', data: readme },
    ])
    const archive = await openArchive('RAR', rar)
    expect(archive.entries.map(e => e.path)).toEqual(['fonts/thin.ch8', 'readme.txt'])
    expect(archive.entries[0].size).toBe(2048)
    expect(await archive.extract(archive.entries[1])).toEqual(readme)
    expect(await archive.extract(archive.entries[0])).toEqual(font8x8)
  })

  it('keeps two open archives apart', async () => {
    const one = await openArchive('RAR', buildRar([{ name: 'one.ch8', data: font8x8 }]))
    const two = await openArchive('RAR', buildRar([{ name: 'two.txt', data: readme }]))
    const [a, b] = await Promise.all([one.extract(one.entries[0]), two.extract(two.entries[0])])
    expect(a).toEqual(font8x8)
    expect(b).toEqual(readme)
  })
})

describe('entry helpers', () => {
  it('names extracted files after the entry, keeping the folder of Amiga size files', () => {
    expect(entryFileName('fonts/bold.ch8')).toBe('bold.ch8')
    expect(entryFileName('bold.ch8')).toBe('bold.ch8')
    expect(entryFileName('fonts/topaz/8')).toBe('topaz 8')
    expect(entryFileName('my.fonts/8')).toBe('my_fonts 8')
    expect(entryFileName('8')).toBe('8')
  })

  it('dims files that are clearly not fonts', () => {
    expect(mightOpen('README.TXT')).toBe(false)
    expect(mightOpen('fonts/topaz.font.info')).toBe(false)
    expect(mightOpen('fonts/topaz/8')).toBe(true)
    expect(mightOpen('vga.psf')).toBe(true)
    expect(mightOpen('more.zip')).toBe(true)
  })

  it('finds the PNG pages beside a BMFont descriptor', () => {
    const e = (path: string) => ({ path }) as ArchiveEntry
    const entries = [e('f/a.fnt'), e('f/a_0.png'), e('f/A_1.PNG'), e('f/sub/x.png'), e('b.png'), e('f/a_2.tga')]
    expect(siblingImages(entries, 'f/a.fnt').map(x => x.path)).toEqual(['f/a_0.png', 'f/A_1.PNG', 'f/a_2.tga'])
    expect(siblingImages(entries, 'top.fnt').map(x => x.path)).toEqual(['b.png'])
  })
})

describe('archive windows', () => {
  it('are not restored after a reload, since their bytes live in memory only', () => {
    expect(remapWindowKey('archive-1', new Map())).toBeNull()
    expect(remapWindowKey('container-container-1', new Map())).toBe('container-container-1')
  })
})
