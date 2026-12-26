import { describe, expect, it } from 'vitest'
import { PALETTE_WRITERS, readPalette } from './paletteFiles'

const bytes = (text: string) => new TextEncoder().encode(text)
const colors = ['#000000', '#ff8001', '#0a0b0c']

describe('palette files', () => {
  it.each(PALETTE_WRITERS)('reads back what it writes for $label', ({ extension, write }) => {
    const back = readPalette('Night Sky' + extension, bytes(write({ name: 'Night Sky', colors })))
    expect(back).toEqual({ name: 'Night Sky', colors })
  })

  it('reads a GIMP palette with comments, names and no columns', () => {
    const text = 'GIMP Palette\r\nName: Tiny\r\n# 1 2 3\r\n255 128   1 Orange 7\r\n 10  11  12\r\n'
    expect(readPalette('a.gpl', bytes(text))).toEqual({ name: 'Tiny', colors: ['#ff8001', '#0a0b0c'] })
  })

  it('reads hex colors with or without opacity and comments', () => {
    expect(readPalette('a.hex', bytes('FF8001\n0a0b0c\n')).colors).toEqual(['#ff8001', '#0a0b0c'])
    expect(readPalette('a.txt', bytes('; paint.net Palette File\r\nFFFF8001\r\n800A0B0C\r\n')).colors).toEqual(['#ff8001', '#0a0b0c'])
  })

  it('reads the bare bytes that emulators use, once per color', () => {
    const raw = new Uint8Array(192)
    raw.set([255, 128, 1, 10, 11, 12], 3)
    expect(readPalette('nes.pal', raw)).toEqual({ name: 'nes', colors })
  })

  it('reads Photoshop tables, with and without a count', () => {
    const table = new Uint8Array(772)
    table.set([255, 128, 1, 10, 11, 12, 9, 9, 9], 3)
    table.set([0, 3], 768)
    expect(readPalette('a.act', table).colors).toEqual(colors)
    expect(readPalette('a.act', table.subarray(0, 768)).colors).toEqual([...colors, '#090909'])
    expect(() => readPalette('a.act', table.subarray(0, 100))).toThrow('cut short')
  })

  it('reads Windows palettes', () => {
    const riff = new Uint8Array(24 + 12)
    riff.set(bytes('RIFF\x1c\0\0\0PAL data\x10\0\0\0\0\x03\x03\0'))
    riff.set([0, 0, 0, 0, 255, 128, 1, 0, 10, 11, 12, 0], 24)
    expect(readPalette('a.pal', riff).colors).toEqual(colors)
    expect(() => readPalette('a.pal', riff.subarray(0, 30))).toThrow('cut short')
  })

  it('refuses other files', () => {
    expect(() => readPalette('a.txt', bytes('Dear diary'))).toThrow('not a palette file')
    expect(() => readPalette('a.gpl', bytes('GIMP Palette\n'))).toThrow('no colors')
    expect(() => readPalette('a.hex', new Uint8Array(0))).toThrow('no colors')
    const many = Array.from({ length: 1025 }, (_, i) => i.toString(16).padStart(6, '0')).join('\n')
    expect(() => readPalette('a.hex', bytes(many))).toThrow('more than 1024')
  })
})
