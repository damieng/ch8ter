// The fixtures are one folder written as three discs by bsdtar 3.8.9:
// with Rock Ridge and Joliet names, with Joliet names only, and with neither.

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { detectArchive, openArchive } from './archive'
import { byteSource, isIso, ISO_HEAD, openIso, type ByteSource } from './iso'

function disc(name: 'rockridge' | 'joliet' | 'plain'): Uint8Array {
  return new Uint8Array(gunzipSync(readFileSync(resolve(__dirname, `../testFixtures/iso/${name}.iso.gz`))))
}

/** Store the sectors of a disc as a raw image does, with `before` bytes ahead of the data of each. */
function rawDisc(iso: Uint8Array, size: number, before: number): Uint8Array {
  const out = new Uint8Array(iso.length / 2048 * size).fill(0xaa)
  for (let s = 0; s * 2048 < iso.length; s++) {
    out.set(iso.subarray(s * 2048, (s + 1) * 2048), s * size + before)
  }
  return out
}

const thin = new Uint8Array(2048).map((_, i) => i * 37)
const readme = new TextEncoder().encode('A font. '.repeat(600))

async function readPath(image: Uint8Array, path: string): Promise<Uint8Array> {
  const iso = await openIso(byteSource(image))
  return iso.read(iso.files.find(f => f.path === path)!)
}

describe('ISO names', () => {
  it.each(['rockridge', 'joliet'] as const)('reads long names from a %s disc', async name => {
    const { files } = await openIso(byteSource(disc(name)))
    const paths = files.map(f => f.path)
    expect(paths).toHaveLength(87)
    expect(new Set(paths).size).toBe(87)
    expect(paths).toContain('fonts/thin.ch8')
    expect(paths).toContain('fonts/topaz/8')
    expect(paths).toContain('Long Folder Name/A Rather Long Font Name \u00e9.bdf')
    expect(paths).toContain('many/file number 79.txt')
  })

  it('keeps a name that Joliet would cut', async () => {
    const { files } = await openIso(byteSource(disc('rockridge')))
    expect(files.map(f => f.path)).toContain(`many/${'n'.repeat(200)}.fon`)
  })

  it('puts folders that were moved for being too deep back where they belong', async () => {
    const path = 'Long Folder Name/d2/d3/d4/d5/d6/d7/d8/d9/deep.psf'
    expect(await readPath(disc('rockridge'), path)).toEqual(new TextEncoder().encode('deep'))
  })

  it('drops the version and the empty extension of plain names', async () => {
    const paths = (await openIso(byteSource(disc('plain')))).files.map(f => f.path)
    expect(paths).toContain('FONTS/THIN.CH8')
    expect(paths).toContain('FONTS/TOPAZ/8')
    expect(paths.filter(p => p.includes(';'))).toEqual([])
  })
})

describe('ISO data', () => {
  it('reads files and their dates', async () => {
    const iso = await openIso(byteSource(disc('joliet')))
    const file = (path: string) => iso.files.find(f => f.path === path)!
    expect(await iso.read(file('fonts/thin.ch8'))).toEqual(thin)
    expect(await iso.read(file('readme.txt'))).toEqual(readme)
    expect(await iso.read(file('empty.dat'))).toEqual(new Uint8Array(0))
    expect(file('fonts/thin.ch8').timestamp?.getFullYear()).toBe(1999)
  })

  it.each([[2352, 16], [2352, 24], [2336, 8], [2448, 16], [2448, 24]])(
    'reads raw sectors of %i bytes with the data at %i', async (size, before) => {
      const raw = rawDisc(disc('rockridge'), size, before)
      expect(isIso(raw.subarray(0, ISO_HEAD))).toBe(true)
      expect(await readPath(raw, 'fonts/thin.ch8')).toEqual(thin)
      // Longer than a sector
      expect(await readPath(raw, 'readme.txt')).toEqual(readme)
    })

  it('joins a file that is in several parts', async () => {
    const image = disc('plain')
    const whole = await openIso(byteSource(image))
    const first = whole.files.find(f => f.path === 'MANY/FILE_000.TXT')!
    const name = new TextEncoder().encode('FILE_000.TXT;1')
    // Mark the file as unfinished, so that the next record carries it on
    const at = image.findIndex((_, i) => name.every((c, j) => image[i + j] === c))
    image[at - 8] |= 0x80
    const joined = await openIso(byteSource(image))
    expect(joined.files).toHaveLength(whole.files.length - 1)
    const file = joined.files.find(f => f.extents.length === 2)!
    expect(file.extents[0]).toEqual(first.extents[0])
    expect(await joined.read(file)).toHaveLength(file.size)
  })

  it('reads only the folders until a file is asked for', async () => {
    const source = byteSource(disc('rockridge'))
    let bytes = 0
    const counted: ByteSource = {
      size: source.size,
      read(offset, length) {
        bytes += length
        return source.read(offset, length)
      },
    }
    const iso = await openIso(counted)
    expect(bytes).toBeLessThan(source.size / 2)
    bytes = 0
    await iso.read(iso.files.find(f => f.path === 'fonts/thin.ch8')!)
    expect(bytes).toBe(2048)
  })

  it('says so when a file is past the end of a cut image', async () => {
    const image = disc('joliet')
    const iso = await openIso(byteSource(image.slice(0, 60 * 2048)))
    const last = iso.files.find(f => f.path === 'readme.txt')!
    await expect(iso.read(last)).rejects.toThrow(/damaged or cut short/)
  })
})

describe('ISO detection', () => {
  it('goes by extension, then by content', () => {
    expect(detectArchive('cd.ISO', new Uint8Array(0))).toBe('ISO')
    expect(detectArchive('track01.bin', disc('plain').subarray(0, ISO_HEAD))).toBe('ISO')
    expect(detectArchive('chargen.bin', new Uint8Array(65536))).toBeNull()
  })

  it('opens from a Blob through the archive interface', async () => {
    const archive = await openArchive('ISO', new Blob([disc('rockridge') as BlobPart]))
    const entry = archive.entries.find(e => e.path === 'fonts/thin.ch8')!
    expect(archive.format).toBe('ISO')
    expect(await archive.extract(entry)).toEqual(thin)
  })

  it('names the disc types it cannot read', async () => {
    const image = (offset: number, text: string) => {
      const d = new Uint8Array(ISO_HEAD)
      d.set(new TextEncoder().encode(text), offset)
      return openIso(byteSource(d))
    }
    await expect(image(17 * 2048 + 1, 'NSR02')).rejects.toThrow(/UDF/)
    await expect(image(1024, 'BD')).rejects.toThrow(/Mac/)
    await expect(image(0, 'x')).rejects.toThrow(/Not an ISO/)
    await expect(openIso(byteSource(new Uint8Array(10)))).rejects.toThrow(/Not an ISO/)
  })
})
