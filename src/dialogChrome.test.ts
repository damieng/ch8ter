// Every dialog must have a ✕ in its title bar. Only plain alerts go without
// one, and they are listed here. Glyph Metrics once shipped with no way out,
// and form dialogs used to rely on Cancel alone.

import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = join(__dirname, 'dialogs')
const dialogs = readdirSync(dir).filter(f => f.endsWith('Dialog.tsx'))
const alerts = ['ConfirmActionDialog.tsx', 'ConfirmDialog.tsx', 'ErrorDialog.tsx']

describe('dialogs opened by dropping a file or following a link', () => {
  const appPane = readFileSync(join(__dirname, 'panes', 'AppPane.tsx'), 'utf8')

  // These can open while another window is in front of the app window, so they
  // must render into document.body to avoid being covered by it
  for (const name of ['PngImportDialog', 'RawImportDialog', 'FormatChoiceDialog', 'OpenLinkDialog', 'ErrorDialog']) {
    it(`${name} renders above every window`, () => {
      expect(appPane).toMatch(new RegExp(`createPortal\\(\\s*<${name}\\b`))
    })
  }
})

it('tells the user when autosave stops working', () => {
  const appPane = readFileSync(join(__dirname, 'panes', 'AppPane.tsx'), 'utf8')
  expect(appPane).toMatch(/autosaveWarning\.value && createPortal\(\s*<ErrorDialog\b/)
})

describe('dialog chrome', () => {
  it('finds the dialogs', () => {
    expect(dialogs.length).toBeGreaterThan(10)
  })

  it('links each overlay to the heading provided by its own header or alert', () => {
    const overlay = readFileSync(join(__dirname, 'components', 'DialogOverlay.tsx'), 'utf8')
    expect(overlay).toContain('aria-labelledby={titleId}')
    expect(overlay).toContain('<DialogContext.Provider value={{ titleId, onClose }}>')
    const header = readFileSync(join(__dirname, 'components', 'DialogHeader.tsx'), 'utf8')
    expect(header).toContain('headingId={titleId}')
    expect(header).toContain('id={useContext(DialogContext).titleId || undefined}')
  })

  it('always shows a ✕ in the shared header that closes the overlay', () => {
    const header = readFileSync(join(__dirname, 'components', 'DialogHeader.tsx'), 'utf8')
    expect(header).toContain('const { titleId, onClose } = useContext(DialogContext)')
    expect(header).toMatch(/<TitleBar kind="dialog"[^\n]*>\s*<Button label="Close" icon=\{<X \/>\} onClick=\{onClose\} \/>\s*<\/TitleBar>/)
  })

  // Covers dialogs written inline in panes and components too
  const sources = import.meta.glob<string>('./**/*.tsx', { query: '?raw', import: 'default', eager: true })
  for (const [path, src] of Object.entries(sources)) {
    const overlays = src.match(/<DialogOverlay\b/g)?.length ?? 0
    if (!overlays) continue
    const isAlert = alerts.some(file => path === `./dialogs/${file}`)
    it(`${path} ${isAlert ? 'is a plain alert' : 'has a ✕ on every dialog'}`, () => {
      expect(src.match(/<DialogHeader\b/g)?.length ?? 0).toBe(isAlert ? 0 : overlays)
      expect(src.match(/<AlertTitle\b/g)?.length ?? 0).toBe(isAlert ? overlays : 0)
    })
  }

  for (const file of dialogs) {
    const src = readFileSync(join(dir, file), 'utf8')
    it(`${file} uses exactly one shared title`, () => {
      expect(src.match(/<(DialogHeader|AlertTitle)\b/g)).toHaveLength(1)
      expect(src).not.toMatch(/<h[12]\b/)
      if (/>\s*Cancel\s*<|type="submit"/.test(src)) expect(src).toContain('<DialogActions')
    })
  }
})
