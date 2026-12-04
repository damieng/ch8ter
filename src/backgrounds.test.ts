import { describe, it, expect, beforeEach } from 'vitest'
import { BACKGROUNDS, findBackground, setBackground, backgroundId, readableInk, captionStyle } from './backgrounds'

describe('backgrounds', () => {
  beforeEach(() => { localStorage.clear(); backgroundId.value = 'default' })

  it('has unique ids and starts with the plain themed default', () => {
    const ids = BACKGROUNDS.map(b => b.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(BACKGROUNDS[0]).toMatchObject({ id: 'default', style: null })
  })

  it('offers Amiga, Atari ST and Mac designs', () => {
    const groups = new Set(BACKGROUNDS.map(b => b.group))
    expect(groups).toEqual(new Set([null, 'Amiga', 'Atari ST', 'Macintosh', 'Windows']))
  })

  it('every design has a style that paints something', () => {
    for (const b of BACKGROUNDS.filter(b => b.id !== 'default')) {
      expect(b.style?.backgroundColor ?? b.style?.backgroundImage).toBeTruthy()
    }
  })

  it('only the starfield is animated', () => {
    expect(BACKGROUNDS.filter(b => b.animation).map(b => b.id)).toEqual(['win-starfield'])
  })

  it('unknown ids fall back to the default', () => {
    expect(findBackground('nope').id).toBe('default')
    expect(findBackground(null).id).toBe('default')
  })

  it('setBackground updates the signal and remembers the choice', () => {
    setBackground('mac-platinum')
    expect(backgroundId.value).toBe('mac-platinum')
    expect(localStorage.getItem('ch8ter-background')).toBe('mac-platinum')
  })

  it('a choice that no longer exists (a retired design) falls back to the default', () => {
    expect(findBackground('amiga-copper').id).toBe('default')
    expect(findBackground('mac-bricks').id).toBe('default')
  })

  it('setBackground ignores an unknown id', () => {
    setBackground('bogus')
    expect(backgroundId.value).toBe('default')
  })
})

describe('caption colours on the workspace', () => {
  it('picks white on dark backgrounds and black on light ones', () => {
    expect(readableInk('#0055aa')).toBe('#ffffff') // Workbench 1.3 blue
    expect(readableInk('#008080')).toBe('#ffffff') // Windows 95 teal
    expect(readableInk('#000000')).toBe('#ffffff')
    expect(readableInk('#c0c0c0')).toBe('#000000') // Windows 3.1 grey
    expect(readableInk('#ffffff')).toBe('#000000')
  })

  it('does not just invert: a mid grey gets black, not a similar grey', () => {
    expect(readableInk('#959595')).toBe('#000000')
  })

  it('every design gets a readable caption; plain keeps the themed colours', () => {
    expect(captionStyle(BACKGROUNDS[0])).toBeNull()
    for (const b of BACKGROUNDS.slice(1)) {
      const s = captionStyle(b)
      expect(s?.color).toMatch(/^#(000000|ffffff)$/)
    }
  })

  it('outlines captions on patterned backgrounds only', () => {
    const solid = captionStyle(findBackground('amiga-wb13'))!
    const dither = captionStyle(findBackground('mac-dither'))!
    expect(solid.textShadow).toBeUndefined()
    expect(dither.textShadow).toContain('#ffffff')
    expect(dither.color).toBe('#000000')
  })

  it('the starfield gets white captions with a dark outline', () => {
    const s = captionStyle(findBackground('win-starfield'))!
    expect(s.color).toBe('#ffffff')
    expect(s.textShadow).toContain('#000000')
  })
})
