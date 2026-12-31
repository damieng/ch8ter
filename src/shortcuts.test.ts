import { describe, expect, it } from 'vitest'
import { historyKey, isApple, isDeleteKey, modKey, mouseButton, shortcutKeys, shortcutLabel } from './shortcuts'

const NONE = { ctrlKey: false, metaKey: false, shiftKey: false }
const CTRL = { ...NONE, ctrlKey: true }
const CMD = { ...NONE, metaKey: true }

describe('shortcuts', () => {
  it('knows Apple platforms from the others', () => {
    for (const platform of ['MacIntel', 'iPhone', 'iPad']) expect(isApple({ platform })).toBe(true)
    for (const platform of ['Win32', 'Linux x86_64', 'Linux armv81', '']) expect(isApple({ platform })).toBe(false)
    expect(isApple(undefined)).toBe(false)
  })

  it('takes Command on a Mac and Ctrl elsewhere', () => {
    expect([modKey(CMD, true), modKey(CTRL, true)]).toEqual([true, false])
    expect([modKey(CMD, false), modKey(CTRL, false)]).toEqual([false, true])
  })

  it('redoes with Shift+Z as well as Y on every platform', () => {
    for (const [mod, mac] of [[CMD, true], [CTRL, false]] as const) {
      expect(historyKey({ ...mod, key: 'z' }, mac)).toBe('undo')
      expect(historyKey({ ...mod, key: 'Z' }, mac)).toBe('undo') // CapsLock
      expect(historyKey({ ...mod, key: 'Z', shiftKey: true }, mac)).toBe('redo')
      expect(historyKey({ ...mod, key: 'y' }, mac)).toBe('redo')
      expect(historyKey({ ...mod, key: 'a' }, mac)).toBe(null)
      expect(historyKey({ ...NONE, key: 'z' }, mac)).toBe(null)
    }
  })

  it('deletes with Backspace only on a Mac', () => {
    expect([isDeleteKey({ key: 'Backspace' }, true), isDeleteKey({ key: 'Delete' }, true)]).toEqual([true, true])
    expect([isDeleteKey({ key: 'Backspace' }, false), isDeleteKey({ key: 'Delete' }, false)]).toEqual([false, true])
  })

  it('reads Ctrl+click as the right button only on a Mac', () => {
    expect(mouseButton({ button: 0, ctrlKey: true }, true)).toBe(2)
    expect(mouseButton({ button: 0, ctrlKey: true }, false)).toBe(0)
    expect(mouseButton({ button: 0, ctrlKey: false }, true)).toBe(0)
    expect(mouseButton({ button: 2, ctrlKey: true }, true)).toBe(2)
  })

  it('writes shortcuts the way each platform does', () => {
    expect(shortcutLabel('Mod+Shift+Z', true)).toBe('⇧⌘Z')
    expect(shortcutLabel('Mod+Shift+Z', false)).toBe('Ctrl+Shift+Z')
    expect(shortcutLabel('Mod+click', true)).toBe('⌘-click')
    expect(shortcutLabel('Mod+click', false)).toBe('Ctrl+click')
    expect(shortcutLabel('Delete', true)).toBe('⌫')
    expect(shortcutKeys('Alt+Click', true)).toEqual(['⌥', 'Click'])
    expect(shortcutKeys('Alt+Click', false)).toEqual(['Alt', 'Click'])
  })
})
