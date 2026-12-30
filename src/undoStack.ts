// The undo/redo stack itself, with no knowledge of fonts.
// Kept separate from undoHistory.ts so the font type can depend on the stack
// without the stack depending on the font (which would be a cycle: store.ts
// types FontInstance, and undoHistory.ts imports those types).

export interface UndoCommand {
  name: string
  execute(): void
  undo(): void
  /** Changes the saved recipes and not the font, so the Restyle Font window can undo it too. */
  onRecipes?: boolean
}

export interface UndoHistoryEntry {
  name: string
  /** past = already executed (undoable), future = redoable */
  state: 'past' | 'future'
  /** how many undo/redo steps to reach this entry's boundary */
  steps: number
}

const MAX_HISTORY = 100

export class UndoHistory {
  private undoStack: UndoCommand[] = []
  private redoStack: UndoCommand[] = []

  push(cmd: UndoCommand) {
    this.undoStack.push(cmd)
    if (this.undoStack.length > MAX_HISTORY) this.undoStack.shift()
    this.redoStack.length = 0
  }

  /** Put a command in place of the last one. */
  replaceLast(cmd: UndoCommand) {
    this.undoStack.pop()
    this.push(cmd)
  }

  /** Make the last two commands one step, named after the second. */
  join() {
    const second = this.undoStack.pop()
    const first = this.undoStack.pop()
    if (!first || !second) throw new Error('Nothing to join')
    this.undoStack.push({
      name: second.name,
      execute() { first.execute(); second.execute() },
      undo() { second.undo(); first.undo() },
    })
  }

  undo(): boolean {
    const cmd = this.undoStack.pop()
    if (!cmd) return false
    cmd.undo()
    this.redoStack.push(cmd)
    return true
  }

  redo(): boolean {
    const cmd = this.redoStack.pop()
    if (!cmd) return false
    cmd.execute()
    this.undoStack.push(cmd)
    return true
  }

  clear() {
    this.undoStack.length = 0
    this.redoStack.length = 0
  }

  /** The command that would be undone or redone next. */
  next(direction: 'undo' | 'redo'): UndoCommand | undefined {
    const stack = direction === 'undo' ? this.undoStack : this.redoStack
    return stack[stack.length - 1]
  }

  /** Entries newest-executed-first, then redoable entries in order. */
  list(): UndoHistoryEntry[] {
    const entries: UndoHistoryEntry[] = []
    for (let i = this.undoStack.length - 1; i >= 0; i--) {
      entries.push({ name: this.undoStack[i].name, state: 'past', steps: this.undoStack.length - i })
    }
    // The next one to redo is at the top of its stack too
    for (let i = this.redoStack.length - 1; i >= 0; i--) {
      entries.push({ name: this.redoStack[i].name, state: 'future', steps: this.redoStack.length - i })
    }
    return entries
  }

  /** Undo (or redo) the given number of steps, stopping when exhausted. */
  jump(steps: number, direction: 'undo' | 'redo') {
    for (let i = 0; i < steps; i++) {
      const moved = direction === 'undo' ? this.undo() : this.redo()
      if (!moved) break
    }
  }
}
