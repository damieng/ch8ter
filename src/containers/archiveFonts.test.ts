import { describe, it, expect } from 'vitest'
import { openArchive } from './archive'
import { findFonts } from './archiveFonts'
import { writeStoredZip } from './zipWriter'

const text = (s: string) => new TextEncoder().encode(s)
const font = new Uint8Array(2048).map((_, i) => i * 37)
const zip = (files: Record<string, Uint8Array>) =>
  writeStoredZip(Object.entries(files).map(([path, data]) => ({ path, data })))

async function search(files: Record<string, Uint8Array>) {
  const fonts = findFonts(await openArchive('ZIP', zip(files)))
  await fonts.finished
  return { ...fonts, paths: fonts.found.value.map(f => f.path) }
}

describe('findFonts', () => {
  it('lists fonts of inner archives by their whole path', async () => {
    const { paths, found, progress } = await search({
      'top.ch8': font,
      'readme.txt': text('hello'),
      'IMG/MDLL.ZIP': zip({
        'SYSTEM.FON': font,
        'deeper/more.zip': zip({ 'fonts/topaz/8': font.slice(0, 100) }),
      }),
    })
    expect(paths).toEqual(['top.ch8', 'IMG/MDLL.ZIP/SYSTEM.FON', 'IMG/MDLL.ZIP/deeper/more.zip/fonts/topaz/8'])
    expect(progress.value).toBeNull()

    const { archive, entry } = await found.value[2].locate()
    expect(entry.path).toBe('fonts/topaz/8')
    expect(await archive.extract(entry)).toEqual(font.slice(0, 100))
  })

  it('leaves out archives, disks and programs without fonts', async () => {
    const { paths, unread } = await search({
      'docs.zip': zip({ 'manual.txt': text('hello') }),
      'pc-floppy.dsk': new Uint8Array(1474560),
      'format.com': new Uint8Array(5000).fill(0x90),
    })
    expect(paths).toEqual([])
    expect(unread.value).toEqual([])
  })

  it('carries on past a damaged archive, and names it', async () => {
    const { paths, unread } = await search({
      'broken.zip': text('not a zip'),
      'good.zip': zip({ 'a.bdf': text('STARTFONT 2.1') }),
    })
    expect(paths).toEqual(['good.zip/a.bdf'])
    expect(unread.value).toEqual(['broken.zip'])
  })

  it('ends in archives nested without end', async () => {
    let inner = zip({ 'a.ch8': font })
    for (let i = 0; i < 8; i++) inner = zip({ 'again.zip': inner })
    const { paths, unread } = await search({ 'again.zip': inner })
    expect(paths).toEqual([])
    expect(unread.value).toEqual(['again.zip/again.zip/again.zip/again.zip/again.zip'])
  })

  it('unpacks an inner archive once for several files', async () => {
    const { found } = await search({ 'in.zip': zip({ 'a.ch8': font, 'b.ch8': font }) })
    const [a, b] = await Promise.all(found.value.map(f => f.locate()))
    expect(a.archive).toBe(b.archive)
    expect(a.entry).not.toBe(b.entry)
  })

  it('stops when the window closes', async () => {
    const fonts = findFonts(await openArchive('ZIP', zip({ 'in.zip': zip({ 'a.ch8': font }) })))
    fonts.stop()
    await fonts.finished
    expect(fonts.found.value).toEqual([])
  })
})
