import { describe, it, expect, vi } from 'vitest'

// Mock store.ts to break the circular dependency (undoHistory → store → undoHistory)
vi.mock('./store', () => ({
  bytesPerGlyph: () => 0,
  bytesPerRow: () => 0,
  markDirty: () => {},
}))

import { UndoHistory, type UndoCommand } from './undoHistory'

/** Create a simple command that increments/decrements a counter. */
function makeCmd(counter: { value: number }, delta: number, name = 'test'): UndoCommand {
  return {
    name,
    execute() { counter.value += delta },
    undo() { counter.value -= delta },
  }
}

describe('UndoHistory', () => {
  it('starts empty — undo and redo return false', () => {
    const h = new UndoHistory()
    expect(h.undo()).toBe(false)
    expect(h.redo()).toBe(false)
  })

  it('push + undo restores state', () => {
    const h = new UndoHistory()
    const c = { value: 0 }
    h.push(makeCmd(c, 10))
    c.value += 10 // simulate execute

    expect(c.value).toBe(10)
    expect(h.undo()).toBe(true)
    expect(c.value).toBe(0)
  })

  it('push + undo + redo re-applies', () => {
    const h = new UndoHistory()
    const c = { value: 0 }

    h.push(makeCmd(c, 5))
    c.value += 5

    h.undo()   // c = 0
    h.redo()   // c = 5
    expect(c.value).toBe(5)
  })

  it('multiple push + sequential undo', () => {
    const h = new UndoHistory()
    const c = { value: 0 }

    h.push(makeCmd(c, 1)); c.value += 1
    h.push(makeCmd(c, 2)); c.value += 2
    h.push(makeCmd(c, 3)); c.value += 3

    expect(c.value).toBe(6)

    h.undo() // -3 → 3
    expect(c.value).toBe(3)

    h.undo() // -2 → 1
    expect(c.value).toBe(1)

    h.undo() // -1 → 0
    expect(c.value).toBe(0)

    expect(h.undo()).toBe(false)
  })

  it('push after undo clears redo stack', () => {
    const h = new UndoHistory()
    const c = { value: 0 }

    h.push(makeCmd(c, 1)); c.value += 1
    h.push(makeCmd(c, 2)); c.value += 2

    h.undo() // c = 1
    expect(c.value).toBe(1)

    // Push a new command — redo of +2 should be gone
    h.push(makeCmd(c, 10)); c.value += 10
    expect(c.value).toBe(11)

    expect(h.redo()).toBe(false) // redo stack cleared
    h.undo() // -10 → 1
    expect(c.value).toBe(1)
  })

  it('redo without prior undo returns false', () => {
    const h = new UndoHistory()
    const c = { value: 0 }
    h.push(makeCmd(c, 1)); c.value += 1
    expect(h.redo()).toBe(false)
  })

  it('respects MAX_HISTORY (100) — oldest entry dropped', () => {
    const h = new UndoHistory()
    const c = { value: 0 }

    for (let i = 0; i < 105; i++) {
      h.push(makeCmd(c, 1)); c.value += 1
    }
    expect(c.value).toBe(105)

    // Should only be able to undo 100 times
    let undoCount = 0
    while (h.undo()) undoCount++
    expect(undoCount).toBe(100)
    expect(c.value).toBe(5) // 105 - 100
  })

  it('clear empties both stacks', () => {
    const h = new UndoHistory()
    const c = { value: 0 }

    h.push(makeCmd(c, 1)); c.value += 1
    h.push(makeCmd(c, 2)); c.value += 2
    h.undo() // c = 1, redo has +2

    h.clear()
    expect(h.undo()).toBe(false)
    expect(h.redo()).toBe(false)
  })

  it('interleaved undo/redo maintains correct order', () => {
    const h = new UndoHistory()
    const c = { value: 0 }

    h.push(makeCmd(c, 1)); c.value += 1  // [1]
    h.push(makeCmd(c, 2)); c.value += 2  // [1, 2]
    h.push(makeCmd(c, 4)); c.value += 4  // [1, 2, 4]
    expect(c.value).toBe(7)

    h.undo() // -4 → 3
    h.undo() // -2 → 1
    expect(c.value).toBe(1)

    h.redo() // +2 → 3
    expect(c.value).toBe(3)

    h.undo() // -2 → 1
    h.undo() // -1 → 0
    expect(c.value).toBe(0)

    h.redo() // +1 → 1
    h.redo() // +2 → 3
    h.redo() // +4 → 7
    expect(c.value).toBe(7)

    expect(h.redo()).toBe(false)
  })
})

describe('UndoHistory list and jump', () => {
  it('lists executed steps first (newest first), then redoable steps', () => {
    const history = new UndoHistory()
    const counter = { value: 0 }
    history.push(makeCmd(counter, 1, 'a'))
    history.push(makeCmd(counter, 1, 'b'))
    history.undo()

    expect(history.list().map(e => `${e.name}:${e.state}:${e.steps}`)).toEqual([
      'a:past:1',
      'b:future:1',
    ])
  })

  it('jumps multiple steps in both directions', () => {
    const history = new UndoHistory()
    const counter = { value: 0 }
    for (const name of ['a', 'b', 'c']) {
      const cmd = makeCmd(counter, 1, name)
      cmd.execute() // the editor executes commands before pushing
      history.push(cmd)
    }

    history.jump(2, 'undo')
    expect(counter.value).toBe(1)

    history.jump(2, 'redo')
    expect(counter.value).toBe(3)

    // Jumping more steps than exist stops at the boundary
    history.jump(99, 'undo')
    expect(counter.value).toBe(0)
  })

  it('numbers redoable steps by how far away they are', () => {
    const history = new UndoHistory()
    const counter = { value: 0 }
    for (const [name, amount] of [['a', 1], ['b', 10], ['c', 100]] as const) {
      const cmd = makeCmd(counter, amount, name)
      cmd.execute()
      history.push(cmd)
    }
    history.jump(2, 'undo')
    const future = history.list().filter(e => e.state === 'future')
    expect(future.map(e => `${e.name}:${e.steps}`)).toEqual(['b:1', 'c:2'])

    history.jump(future.find(e => e.name === 'c')!.steps, 'redo')
    expect(counter.value).toBe(111)
  })

  it('caps history at 100 entries for listing too', () => {
    const history = new UndoHistory()
    const counter = { value: 0 }
    for (let i = 0; i < 105; i++) history.push(makeCmd(counter, 1, `s${i}`))
    expect(history.list().length).toBe(100)
  })
})
