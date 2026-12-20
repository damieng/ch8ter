import { describe, expect, it } from 'vitest'
import { getBit } from './bitUtils'
import { CHARSETS, cpToUnicode, type Charset } from './charsets'
import { glyphSystems, platformGlyph } from './commonGlyphs'
import { specialGlyphs, execFillSpecial, missingIndices } from './fillSpecial'
import { createFont } from './fontModel'
import { switchCharset } from './store'
import { undo, redo } from './undoHistory'

function blank(charset: Charset, start = 0, count = 256) {
  return createFont(new Uint8Array(count * 8), 'sample', start, 8, 8, { charset })
}

describe('platform-specific 8×8 glyphs', () => {
  it('offers exactly the three Spectrum extras and uses the 48K ROM patterns', () => {
    const font = blank('zx', 32, 96)
    const matches = specialGlyphs(font)
    expect(matches.map(g => [g.code, g.character])).toEqual([[94, '↑'], [96, '£'], [127, '©']])
    // Even a request for the entire range must never insert ordinary ASCII.
    execFillSpecial(font, new Set(Array.from({ length: 96 }, (_, i) => i)))
    const expected = new Uint8Array(768)
    expected.set([0, 0x10, 0x38, 0x54, 0x10, 0x10, 0x10, 0], (94 - 32) * 8)
    expected.set([0, 0x1c, 0x22, 0x78, 0x20, 0x20, 0x7e, 0], (96 - 32) * 8)
    expected.set([0x3c, 0x42, 0x99, 0xa1, 0xa1, 0x99, 0x42, 0x3c], (127 - 32) * 8)
    expect(font.fontData.value).toEqual(expected)
    expect(specialGlyphs(font)).toHaveLength(3)
    expect(missingIndices(specialGlyphs(font)).size).toBe(0)
  })

  it('distinguishes the same character across machines and the same slot across C64 banks', () => {
    const pound = (charset: Charset) => specialGlyphs(blank(charset)).find(g => g.character === '£')!
    expect(pound('c64').bitmap).toEqual(Uint8Array.of(12, 18, 48, 124, 48, 98, 252, 0))
    expect(pound('msx').bitmap).toEqual(Uint8Array.of(24, 36, 32, 248, 32, 226, 92, 0))
    expect(pound('bbc').bitmap).not.toEqual(pound('zx').bitmap)
    expect(pound('sam').bitmap).not.toEqual(pound('zx').bitmap)
    expect(specialGlyphs(blank('c64', 1, 26))).toEqual([])
    expect(specialGlyphs(blank('c64upper', 1, 26))).toEqual([])
    expect(specialGlyphs(blank('c64', 65, 26))).toEqual([])
    expect(specialGlyphs(blank('c64upper', 65, 1))[0].character).toBe('♠')
    expect(platformGlyph('c64', 94)).not.toEqual(platformGlyph('c64upper', 94))
    expect(platformGlyph('bbc', 127)).toEqual(new Uint8Array(8).fill(255))
    expect(cpToUnicode(127, 'bbc')).toBe('█')
    expect(cpToUnicode(94, 'sam')).toBe('↑')
    expect(cpToUnicode(0xc0, 'cpc')).toBe('🮠')
    expect(cpToUnicode(0xef, 'cpc')).toBe('𜱗')
    expect(cpToUnicode(0xfc, 'cpc')).toBe('𜱣')
    expect(cpToUnicode(0xfd, 'cpc')).toBe('𜱤')
  })

  it('covers only mapped extras, excluding spaces and the blank MSX FF slot', () => {
    const sets: Charset[] = ['zx', 'sam', 'bbc', 'coco3', 'atari', 'c64', 'c64upper', 'msx', 'cpc', 'cpm']
    expect(new Set(glyphSystems)).toEqual(new Set(sets))
    for (const charset of sets) {
      const [lo, hi] = CHARSETS[charset].range!
      const slots: number[] = []
      for (let code = lo; code <= hi; code++) {
        if (charset === 'msx' && code === 255) continue
        if (cpToUnicode(code, charset).codePointAt(0)! > 0xa0) slots.push(code)
      }
      const matches = specialGlyphs(blank(charset))
      expect(matches.map(g => g.code), charset).toEqual(slots)
      for (const { bitmap } of matches) {
        expect(bitmap).toHaveLength(8)
        expect(bitmap.some(Boolean)).toBe(true)
      }
    }
  })

  it('never borrows glyphs for unsupported pages, reverse video or out-of-range bytes', () => {
    expect(specialGlyphs(blank('c64', 128, 128))).toEqual([])
    expect(specialGlyphs(blank('msx', 256, 8))).toEqual([])
    expect(specialGlyphs(blank('ascii'))).toEqual([])
    expect(specialGlyphs(blank('iso8859_1'))).toEqual([])
    expect(specialGlyphs(blank('zx', 32, 62))).toEqual([])
  })
})

describe('Fill Special', () => {
  it('uses the chosen system’s native slots without switching codepages or remapping other glyphs', () => {
    const f = blank('ascii', 32, 96)
    expect(specialGlyphs(f, 'zx').map(g => g.code)).toEqual([94, 96, 127])
    expect(specialGlyphs(f, 'bbc').map(g => g.code)).toEqual([96, 127])
    execFillSpecial(f, new Set([0, 33, 64, 95]), 'zx')
    expect(f.charset.value).toBe('ascii')
    expect(f.startChar.value).toBe(32)
    expect(f.fontData.value.slice(0, 64 * 8).some(Boolean)).toBe(false)
    expect(f.fontData.value.slice(64 * 8, 65 * 8)).toEqual(platformGlyph('zx', 96))
    expect(f.fontData.value.slice(-8)).toEqual(platformGlyph('zx', 127))
  })

  it('can replace the selected specials and undo both new and overwritten glyphs in one step', () => {
    const f = blank('zx', 32, 96)
    const pound = 96 - 32
    const arrow = 94 - 32
    const copyright = 127 - 32
    const letter = 65 - 32
    f.fontData.value[pound * 8] = 0xff
    f.fontData.value[arrow * 8 + 2] = 0x42
    f.fontData.value[letter * 8] = 0x18
    f.populatedGlyphs.value = new Set([letter, arrow, pound])
    const before = f.fontData.value.slice()
    expect(missingIndices(specialGlyphs(f))).toEqual(new Set([copyright]))
    expect(specialGlyphs(f, 'zx').map(g => [g.code, g.occupied]))
      .toEqual([[94, true], [96, true], [127, false]])
    const choice = new Set([letter, pound, copyright])
    execFillSpecial(f, choice, 'zx')
    const expected = before.slice()
    expected.set(platformGlyph('zx', 96)!, pound * 8)
    expected.set(platformGlyph('zx', 127)!, copyright * 8)
    expect(f.fontData.value).toEqual(expected)
    expect(f.populatedGlyphs.value).toEqual(new Set([letter, arrow, pound, copyright]))
    execFillSpecial(f, choice, 'zx')
    expect(f.undoHistory.list()).toHaveLength(1)
    expect(undo(f)).toBe(true)
    expect(f.fontData.value).toEqual(before)
    expect(f.populatedGlyphs.value).toEqual(new Set([letter, arrow, pound]))
    expect(redo(f)).toBe(true)
    expect(f.fontData.value).toEqual(expected)
  })

  it('flags an overlapping C64 letter and replaces it only when selected', () => {
    const f = blank('c64', 65, 1)
    f.fontData.value[0] = 0x80
    expect(specialGlyphs(f, 'c64upper').map(g => g.overlap)).toEqual(['A'])
    const choice = new Set([0])
    execFillSpecial(f, choice, 'c64')
    execFillSpecial(f, null, 'c64upper')
    expect(f.undoHistory.list()).toHaveLength(0)
    execFillSpecial(f, choice, 'c64upper')
    expect(f.fontData.value).toEqual(platformGlyph('c64upper', 65))
    expect(f.charset.value).toBe('c64')
    expect(undo(f)).toBe(true)
    expect(f.fontData.value[0]).toBe(0x80)
  })

  it('fills only selected blank slots and restores sparse and rotation state in one undo step', () => {
    const f = blank('zx', 94, 34)
    const live = { data: Uint8Array.of(1, 2), w: 1, h: 2 }
    f.glyphRotationLive.set(2, live)
    f.populatedGlyphs.value = new Set([0])
    const before = f.fontData.value.slice()
    const choice = new Set([2, 33])
    execFillSpecial(f, choice)
    expect(f.fontData.value.slice(16, 24)).toEqual(platformGlyph('zx', 96))
    expect(f.fontData.value.slice(-8)).toEqual(platformGlyph('zx', 127))
    expect(f.fontData.value.slice(0, 16)).toEqual(before.slice(0, 16))
    expect(f.populatedGlyphs.value).toEqual(new Set([0, 2, 33]))
    expect(f.glyphRotationLive.has(2)).toBe(false)
    expect(f.dirty.value).toBe(true)
    const after = f.fontData.value.slice()
    execFillSpecial(f, choice)
    expect(f.undoHistory.list()).toHaveLength(1)
    expect(undo(f)).toBe(true)
    expect(f.fontData.value).toEqual(before)
    expect(f.populatedGlyphs.value).toEqual(new Set([0]))
    expect(f.glyphRotationLive.get(2)).toEqual(live)
    expect(f.dirty.value).toBe(false)
    expect(redo(f)).toBe(true)
    expect(f.fontData.value).toEqual(after)
    expect(f.dirty.value).toBe(true)
  })

  it('rechecks for late edits and keeps advances, selection and dimensions intact', () => {
    const f = blank('msx', 155, 3)
    f.glyphMeta.value = [null, { dwidth: [6, 0] }, null]
    expect(missingIndices(specialGlyphs(f)).has(0)).toBe(true)
    f.fontData.value[7] = 1
    execFillSpecial(f, null)
    expect(f.fontData.value.slice(0, 8)).toEqual(Uint8Array.of(0, 0, 0, 0, 0, 0, 0, 1))
    expect(f.fontData.value.slice(8, 16)).toEqual(platformGlyph('msx', 156))
    expect(f.glyphMeta.value[1]?.dwidth).toEqual([6, 0])
    expect(f.selectedGlyphs.value).toEqual(new Set([0]))
    expect(f.fontData.value.length).toBe(24)
    expect(f.startChar.value).toBe(155)
  })

  it('offers low Atari graphics after switching a 10×8 Spectrum font and preserves existing ink', () => {
    const size = 16
    const f = createFont(new Uint8Array(96 * size), 'sample', 32, 10, 8, { charset: 'zx' })
    f.fontData.value[(94 - 32) * size + 15] = 0x40 // custom arrow in the last column
    f.fontData.value[(65 - 32) * size] = 0x80
    switchCharset(f, 'atari')
    expect(f.startChar.value).toBe(0)
    const before = f.fontData.value.slice()
    const matches = specialGlyphs(f)
    const lowCodes = Array.from({ length: 32 }, (_, i) => i).filter(i => i !== 0x1c)
    expect([...missingIndices(matches)]).toEqual([...lowCodes, 0x60, 0x7b, 0x7d, 0x7e, 0x7f])
    const line = matches.find(g => g.code === 0x12)!
    expect(line.bitmap).toEqual(Uint8Array.of(0, 0, 0, 0, 0, 0, 127, 128, 127, 128, 0, 0, 0, 0, 0, 0))
    execFillSpecial(f, new Set(lowCodes))
    expect(f.fontData.value.slice(0x12 * size, 0x13 * size)).toEqual(line.bitmap)
    expect(f.fontData.value[0x1c * size + 15]).toBe(0x40)
    expect(f.fontData.value.slice(32 * size)).toEqual(before.slice(32 * size))
    expect([...missingIndices(specialGlyphs(f))].every(i => i >= 32)).toBe(true)
    expect(undo(f)).toBe(true)
    expect(f.fontData.value).toEqual(before)
    expect(redo(f)).toBe(true)
    expect(f.fontData.value.slice(0x12 * size, 0x13 * size)).toEqual(line.bitmap)
  })

  it('preserves every Atari template pixel with a blank column on each side in 10×8 cells', () => {
    const f = createFont(new Uint8Array(128 * 16), 'wide', 0, 10, 8, { charset: 'atari' })
    const matches = specialGlyphs(f)
    expect(matches).toHaveLength(37)
    execFillSpecial(f, new Set(matches.map(g => g.index)))
    for (const { code } of matches) {
      const source = platformGlyph('atari', code)!
      for (let y = 0; y < 8; y++) {
        const offset = code * 16 + y * 2
        expect(getBit(f.fontData.value, offset, 0)).toBe(false)
        expect(getBit(f.fontData.value, offset, 9)).toBe(false)
        for (let x = 0; x < 8; x++) {
          expect(getBit(f.fontData.value, offset, x + 1)).toBe(getBit(source, y, x))
        }
      }
    }
  })

  it('centers taller cells and retains edge strokes in smaller cells', () => {
    const tall = createFont(new Uint8Array(16), 'tall', 0x0d, 8, 16, { charset: 'atari' })
    expect(specialGlyphs(tall)[0].bitmap).toEqual(new Uint8Array(16).fill(255, 4, 6))
    const small = createFont(new Uint8Array(5), 'small', 0x02, 4, 5, { charset: 'atari' })
    expect(specialGlyphs(small)[0].bitmap).toEqual(new Uint8Array(5).fill(0x10))
  })

  it('does nothing for an empty choice', () => {
    const f = blank('zx')
    execFillSpecial(f, new Set())
    expect(f.undoHistory.list()).toEqual([])
    expect(f.dirty.value).toBe(false)
  })
})
