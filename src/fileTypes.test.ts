import { describe, it, expect } from 'vitest'
import { fileKind, OPEN_ACCEPT } from './fileTypes'

describe('fileKind', () => {
  it.each([
    ['font', ['VGA.FON', 'a/b.bdf', 'fonts/topaz/8', 'fonts/Out/2.8C', 'ter-116n.psf.gz']],
    ['mixed', ['plus3.DSK', 'a/tape.tap', 'FORMAT.COM']],
    ['archive', ['fonts/pack.ZIP', 'inner.iso', 'a.lha']],
    [null, ['readme.txt', 'SETUP.EXE', 'photos/cat.png', 'Makefile', 'fonts/topaz.font.info', '8', 'v1.0/COPYING', 'notes.txt.gz', 'log.gz']],
  ] as const)('finds %s files', (kind, paths) => {
    for (const path of paths) expect(fileKind(path), path).toBe(kind)
  })
})

it('offers images and discs in the file dialog, and any other file', () => {
  const accept = OPEN_ACCEPT.split(',')
  expect(accept).toEqual(expect.arrayContaining(['.ch8', '.png', '.iso', '*']))
})
