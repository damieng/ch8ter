import { describe, it, expect } from 'vitest'
import { notePress, wasDragged, DRAG_THRESHOLD } from './clickUnlessDragged'

describe('wasDragged', () => {
  it('a click where the press happened is not a drag', () => {
    notePress({ clientX: 100, clientY: 50 })
    expect(wasDragged({ clientX: 100, clientY: 50 })).toBe(false)
  })

  it('a tiny wobble is still a click', () => {
    notePress({ clientX: 100, clientY: 50 })
    expect(wasDragged({ clientX: 102, clientY: 51 })).toBe(false)
  })

  it('travelling the threshold or more is a drag, in any direction', () => {
    notePress({ clientX: 100, clientY: 50 })
    expect(wasDragged({ clientX: 100 + DRAG_THRESHOLD, clientY: 50 })).toBe(true)
    notePress({ clientX: 100, clientY: 50 })
    expect(wasDragged({ clientX: 100, clientY: 50 - 40 })).toBe(true)
  })

  it('without a recorded press (e.g. keyboard activation) it is a click', () => {
    wasDragged({ clientX: 0, clientY: 0 }) // clear any earlier press
    expect(wasDragged({ clientX: 500, clientY: 500 })).toBe(false)
  })

  it('forgets the press once it has been judged', () => {
    notePress({ clientX: 0, clientY: 0 })
    expect(wasDragged({ clientX: 300, clientY: 0 })).toBe(true)
    expect(wasDragged({ clientX: 300, clientY: 0 })).toBe(false)
  })
})
