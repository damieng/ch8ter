import { describe, it, expect } from 'vitest'
import { cellAt, cellTarget } from './pngCellInfo'
import { type PngImportSettings } from './pngImport'

const settings = (over: Partial<PngImportSettings> = {}): PngImportSettings =>
  ({ scale: 1, glyphWidth: 8, glyphHeight: 8, gapX: 0, gapY: 0, borderX: 0, borderY: 0, ...over })

const grid = { cols: 16, rows: 4 }

describe('cellAt', () => {
  it('counts cells in reading order', () => {
    expect(cellAt(0, 0, settings(), grid)).toBe(0)
    expect(cellAt(8, 0, settings(), grid)).toBe(1)
    expect(cellAt(7.9, 8, settings(), grid)).toBe(16)
  })

  it('allows for scale, border and gaps', () => {
    const s = settings({ scale: 2, borderX: 8, borderY: 8, gapX: 2, gapY: 2 })
    // Cell 17 starts after an 8px border, 16px scaled glyph and 2px gap.
    expect(cellAt(26, 26, s, grid)).toBe(17)
    expect(cellAt(7, 26, s, grid)).toBeNull() // border
    expect(cellAt(24.5, 26, s, grid)).toBeNull() // gap column
    expect(cellAt(26, 24.5, s, grid)).toBeNull() // gap row
  })

  it('is null off the grid', () => {
    expect(cellAt(-1, 0, settings(), grid)).toBeNull()
    expect(cellAt(128, 0, settings(), grid)).toBeNull()
    expect(cellAt(0, 32, settings(), grid)).toBeNull()
  })
})

describe('cellTarget', () => {
  it('offsets by the start character', () => {
    expect(cellTarget(16, 32, 'iso8859_1')).toMatchObject({
      code: 48, char: '0', codePoints: 'U+0030', name: 'digit zero', printable: true,
    })
  })

  it('reads the code through the chosen codepage', () => {
    expect(cellTarget(0xC4, 0, 'cp437')).toMatchObject({ code: 0xC4, codePoints: 'U+2500' })
    expect(cellTarget(0xC4, 0, 'iso8859_1')).toMatchObject({ codePoints: 'U+00C4' })
    expect(cellTarget(1, 0, 'cp437')).toMatchObject({ char: '☺', printable: true })
  })

  it('marks controls and spaces as not printable', () => {
    expect(cellTarget(0, 0, 'iso8859_1')).toMatchObject({ codePoints: 'U+0000', printable: false })
    expect(cellTarget(0, 32, 'iso8859_1')).toMatchObject({ name: 'space', printable: false })
  })

  it('keeps codes past the codepage as they are', () => {
    expect(cellTarget(0x100, 0, 'cp437')).toMatchObject({ code: 256, codePoints: 'U+0100' })
  })

  it('takes the mapping text over the codepage and start character', () => {
    expect(cellTarget(1, 32, 'cp437', 'Aé')).toMatchObject({ code: 0xE9, codePoints: 'U+00E9' })
  })

  it('is null for cells beyond the mapping text', () => {
    expect(cellTarget(2, 32, 'cp437', 'AB')).toBeNull()
  })
})
