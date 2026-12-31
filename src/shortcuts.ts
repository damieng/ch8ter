/** Keys and mouse presses that differ between macOS and other platforms, and how each platform writes them. */

type Modifiers = Pick<MouseEvent, 'ctrlKey' | 'metaKey' | 'shiftKey'>

/** Whether a browser runs on macOS, or on an iPhone or iPad, which use the same keys. */
export function isApple(browser: { platform?: string } | undefined): boolean {
  return /^(mac|iphone|ipad|ipod)/i.test(browser?.platform ?? '')
}

export const IS_MAC = isApple(globalThis.navigator)

/** Whether the platform's command modifier is held: ⌘ on a Mac and Ctrl elsewhere. */
export function modKey(e: Pick<MouseEvent, 'ctrlKey' | 'metaKey'>, mac = IS_MAC): boolean {
  return mac ? e.metaKey : e.ctrlKey
}

/** Which way a key press steps through the undo history, if it does. */
export function historyKey(e: Modifiers & Pick<KeyboardEvent, 'key'>, mac = IS_MAC): 'undo' | 'redo' | null {
  if (!modKey(e, mac)) return null
  // CapsLock and Shift make the key 'Z'
  const key = e.key.toLowerCase()
  if (key === 'z') return e.shiftKey ? 'redo' : 'undo'
  return key === 'y' ? 'redo' : null
}

/** Whether a key press deletes. The delete key of a Mac keyboard reports itself as Backspace. */
export function isDeleteKey(e: Pick<KeyboardEvent, 'key'>, mac = IS_MAC): boolean {
  return e.key === 'Delete' || mac && e.key === 'Backspace'
}

/** The mouse button a press stands for. Ctrl+click is the right button on a Mac. */
export function mouseButton(e: Pick<MouseEvent, 'button' | 'ctrlKey'>, mac = IS_MAC): number {
  return mac && e.button === 0 && e.ctrlKey ? 2 : e.button
}

const MAC_KEYS: Record<string, string> = { Alt: '⌥', Shift: '⇧', Mod: '⌘', Delete: '⌫' }
/** The order Apple lists modifiers in. */
const MAC_ORDER = ['Alt', 'Shift', 'Mod']

/** The keys of a shortcut such as 'Mod+Shift+Z' as the platform names and orders them. */
export function shortcutKeys(shortcut: string, mac = IS_MAC): string[] {
  const keys = shortcut.split('+')
  if (!mac) return keys.map(key => key === 'Mod' ? 'Ctrl' : key)
  return [...MAC_ORDER.filter(key => keys.includes(key)), ...keys.filter(key => !MAC_ORDER.includes(key))]
    .map(key => MAC_KEYS[key] ?? key)
}

/** A shortcut as text: 'Ctrl+Shift+Z' or '⇧⌘Z', and 'Ctrl+click' or '⌘-click'. */
export function shortcutLabel(shortcut: string, mac = IS_MAC): string {
  const keys = shortcutKeys(shortcut, mac)
  if (!mac) return keys.join('+')
  const last = keys.pop()!
  return keys.join('') + (keys.length > 0 && /^[a-z]{2,}$/i.test(last) ? '-' : '') + last
}
