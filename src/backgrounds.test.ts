import { describe, it, expect, beforeEach } from 'vitest'
import { BACKGROUNDS, findBackground, setBackground, backgroundId } from './backgrounds'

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
