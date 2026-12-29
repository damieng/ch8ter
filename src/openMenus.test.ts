import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { closeOpenMenus, trackOpenMenu } from './components/openMenus'

describe('open menus', () => {
  it('closes every open menu, including a picker inside a panel', () => {
    const panel = vi.fn()
    const picker = vi.fn()
    const untrack = [trackOpenMenu(panel), trackOpenMenu(picker)]
    closeOpenMenus()
    expect(panel).toHaveBeenCalledOnce()
    expect(picker).toHaveBeenCalledOnce()
    untrack.forEach(fn => fn())
  })

  it('leaves a menu alone once it has closed', () => {
    const close = vi.fn()
    trackOpenMenu(close)()
    closeOpenMenus()
    expect(close).not.toHaveBeenCalled()
  })

  it('lets a menu remove itself while menus are closing', () => {
    const last = vi.fn()
    const untrack = trackOpenMenu(() => untrack())
    const untrackLast = trackOpenMenu(last)
    closeOpenMenus()
    expect(last).toHaveBeenCalledOnce()
    untrackLast()
  })

  // Every menu is a Dropdown, a panel on part of a field is an AnchoredPopup and every dialog is a DialogOverlay
  it('is wired to the shared menu and dialog', () => {
    const read = (file: string) => readFileSync(join(__dirname, 'components', file), 'utf8')
    expect(read('Dropdown.tsx')).toContain('trackOpenMenu(')
    expect(read('AnchoredPopup.tsx')).toContain('trackOpenMenu(')
    expect(read('DialogOverlay.tsx')).toContain('useLayoutEffect(closeOpenMenus, [])')
  })
})
