import { describe, expect, it } from 'vitest'
import { COLOR_SYSTEMS } from './colorSystems'
import { TRANSPARENT } from './fontColor'
import { SYSTEM_PALETTES, paletteLayout, samplePalette, snapMixed, snapsMixed } from './systemPalettes'

const system = (name: string) => SYSTEM_PALETTES.find(s => s.name.includes(name))!

describe('palette layout', () => {
  it.each(SYSTEM_PALETTES)('shows every color of $name once', swatches => {
    const lists = paletteLayout(swatches)
    expect(lists.flat().sort()).toEqual([...swatches.colors].sort())
    expect(lists.length).toBeLessThanOrEqual(16)
    expect(lists.every(list => list.length > 0)).toBe(true)
  })

  it('puts grays first, then hues from red, each from dark to light', () => {
    expect(paletteLayout(system('ZX Spectrum'))).toEqual([[
      '#000000', '#c0c0c0', '#ffffff', '#c00000', '#ff0000', '#c0c000', '#ffff00', '#00c000', '#00ff00',
      '#00c0c0', '#00ffff', '#0000c0', '#0000ff', '#c000c0', '#ff00ff',
    ]])
  })

  it('gives large palettes a column for each hue', () => {
    expect(paletteLayout(system('Amstrad')).slice(0, 3)).toEqual([
      ['#000000', '#808080', '#ffffff'], ['#800000', '#ff0000', '#ff8080'], ['#ff8000'],
    ])
    expect(paletteLayout(system('Atari')).map(list => list.length)).toEqual(Array(16).fill(16))
    expect(paletteLayout(system('NES')).slice(1).map(list => list.length).sort()).toEqual([...Array(11).fill(4), 5])
    expect(paletteLayout(system('NES'))[0]).toEqual(['#000000', '#787878', '#7c7c7c', '#bcbcbc', '#f8f8f8', '#fcfcfc'])
  })

  it('leaves palettes from files in their own order, even under a known name', () => {
    const colors = ['#ff0000', '#000000', '#00ff00']
    expect(paletteLayout({ name: 'Mine', colors })).toEqual([colors])
    expect(paletteLayout({ name: 'Commodore 64', colors })).toEqual([colors])
    expect(samplePalette({ name: 'Mine', colors }, 8)).toEqual(colors)
    expect(samplePalette(system('Atari'), 8)).toHaveLength(8)
  })
})

describe('ZX Spectrum Next palette', () => {
  const next = system('Next')
  const color = { pixels: new Uint8Array(), palette: [TRANSPARENT], swatches: next }

  it('has every 9-bit color, and stays out of the preview colors', () => {
    expect(new Set(next.colors).size).toBe(512)
    expect(COLOR_SYSTEMS.some(s => s.name === next.name)).toBe(false)
    expect(samplePalette(next, 8)).toHaveLength(8)
  })

  it('is the only one that mixed colors snap to', () => {
    expect(SYSTEM_PALETTES.filter(snapsMixed)).toEqual([next])
    // A palette from a file lists its colors, however many it has
    expect(snapsMixed({ name: 'Mine', colors: next.colors })).toBe(false)
  })

  it('snaps a mixed color and keeps its opacity', () => {
    expect(snapMixed(color, 0xfe0203ff)).toBe(0xff0000ff)
    expect(snapMixed(color, 0x6c93b480)).toBe(0x6d92b680)
    expect(snapMixed({ ...color, swatches: system('Atari') }, 0xfe0203ff)).toBe(0xfe0203ff)
    expect(snapMixed({ ...color, swatches: undefined }, 0xfe0203ff)).toBe(0xfe0203ff)
  })
})
