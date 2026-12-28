// Pop-up menus draw above dialogs, so that the pickers inside a dialog work.
// A dialog can also open by itself while a menu is showing (a dropped file, an
// autosave warning), so each open menu registers here for the dialog to close.

const openMenus = new Set<() => void>()

/** Registers the close action of a menu that has opened. Returns the function that removes it. */
export function trackOpenMenu(close: () => void): () => void {
  openMenus.add(close)
  return () => { openMenus.delete(close) }
}

export function closeOpenMenus(): void {
  for (const close of [...openMenus]) close()
}
