// PKZIP 1.x Shrink and Implode, read from archives that Info-ZIP UnZip 6.00
// accepts and extracts byte for byte (see testFixtures/README.md).

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { openArchive, type Archive } from './archive'
import { parseLha } from './lha'
import { parseZip } from './zip'
import { unshrink, explode } from './zipLegacy'

const FIXTURES = resolve(__dirname, '../testFixtures')
const load = (path: string) => new Uint8Array(readFileSync(resolve(FIXTURES, path)))

// The inputs the fixtures were made from
const gpl = parseLha(load('lha/lh5.lzh')).entries.find(e => e.filename === 'gpl-2')!.data
const cpi = load('cpi/sample.cpi')
let seed = 12345
const rnd = new Uint8Array(12000).map(() => (seed = (seed * 1103515245 + 12345) >>> 0) >>> 24)
const mixed = new Uint8Array([...gpl.subarray(0, 6000), ...rnd, ...new Uint8Array(20000).fill(0x41), ...gpl.subarray(6000, 9000)])

async function extract(archive: Archive, path: string): Promise<Uint8Array> {
  const entry = archive.entries.find(e => e.path === path)
  if (!entry) throw new Error(`no ${path}`)
  return archive.extract(entry)
}

describe('Shrink (method 1)', () => {
  it('reads text, a real font, and data that forces partial clears', async () => {
    const archive = await openArchive('ZIP', load('zip/shrink.zip'))
    expect(archive.entries.map(e => e.method)).toEqual(['Shrunk', 'Shrunk', 'Shrunk'])
    expect(await extract(archive, 'GPL-2.TXT')).toEqual(gpl)
    expect(await extract(archive, 'SAMPLE.CPI')).toEqual(cpi)
    expect(await extract(archive, 'MIXED.BIN')).toEqual(mixed)
  })

  it.each(['shrink.zip', 'implode.zip'])('reports damaged data in %s instead of returning garbage', async (file) => {
    const data = load(`zip/${file}`)
    const entry = parseZip(data).entries.find(e => e.path === 'MIXED.BIN')!
    // Corrupt bytes through the compressed stream: each must fail to decode or fail its CRC
    for (const at of [10, 200, 5000]) {
      const copy = data.slice()
      copy[entry.localHeaderOffset + 30 + entry.path.length + at] ^= 0x5a
      const archive = await openArchive('ZIP', copy)
      await expect(extract(archive, 'MIXED.BIN')).rejects.toThrow()
    }
  })

  it('stops at a truncated stream', () => {
    expect(() => unshrink(new Uint8Array([0x41, 0x00]), 10)).toThrow(/ended early/)
  })
})

describe('Implode (method 6)', () => {
  const head = gpl.subarray(0, 8000)

  it.each([
    ['GPL4K2.TXT', '4 KB window, two trees'],
    ['GPL8K2.TXT', '8 KB window, two trees'],
    ['GPL4K3.TXT', '4 KB window, three trees'],
  ])('reads %s (%s)', async (name) => {
    const archive = await openArchive('ZIP', load('zip/implode.zip'))
    expect(await extract(archive, name)).toEqual(head)
  })

  it('reads an 8 KB window with three trees, a real font, and long matches', async () => {
    const archive = await openArchive('ZIP', load('zip/implode.zip'))
    expect(await extract(archive, 'GPL8K3.TXT')).toEqual(gpl)
    expect(await extract(archive, 'SAMPLE.CPI')).toEqual(cpi)
    expect(await extract(archive, 'MIXED.BIN')).toEqual(mixed)
  })

  it('rejects a code table whose lengths do not form a complete code', () => {
    // Literal-less, 4 KB: length table says 64 codes of length 1
    const bad = new Uint8Array([3, 0xf0, 0xf0, 0xf0, 0xf0, 3, 0xf5, 0xf5, 0xf5, 0xf5, 0, 0])
    expect(() => explode(bad, 10, 0)).toThrow(/code table/)
  })

  it('treats distances before the start of the file as zeros', () => {
    // Length and distance tables: 64 codes of length 6 each, a complete code.
    // Token: match (0), low distance 0b000011 (dist 4), distance symbol 0,
    // length symbol 0 (length 2) -> two bytes from before the start.
    const table = [3, 0xf5, 0xf5, 0xf5, 0xf5]
    // Codes are inverted canonical: symbol 0 of length 6 is 111111.
    // Bits LSB-first: 0, 110000 (3), 111111, 111111 -> then literal flag 1 + 0x41
    const bits = [0, 1, 1, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, ...[1, 0, 0, 0, 0, 0, 1, 0]]
    const bytes: number[] = []
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0
      for (let j = 0; j < 8 && i + j < bits.length; j++) b |= bits[i + j] << j
      bytes.push(b)
    }
    const out = explode(new Uint8Array([...table, ...table, ...bytes]), 3, 0)
    expect([...out]).toEqual([0, 0, 0x41])
  })
})
