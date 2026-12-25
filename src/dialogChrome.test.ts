// Every dialog must give the user a visible way out: a close button in the
// title bar (viewer and action dialogs) or a Cancel button in the footer
// (form dialogs). Glyph Metrics once shipped with neither.

import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = join(__dirname, 'dialogs')
const dialogs = readdirSync(dir).filter(f => f.endsWith('Dialog.tsx'))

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
    expect(overlay).toContain('<DialogTitleId.Provider value={titleId}>')
    const header = readFileSync(join(__dirname, 'components', 'DialogHeader.tsx'), 'utf8')
    expect(header).toContain('headingId={useContext(DialogTitleId)}')
    expect(header).toContain('id={useContext(DialogTitleId) || undefined}')
  })

  for (const file of ['GlyphPropertiesDialog.tsx', 'FontPropertiesDialog.tsx', 'ContainerPropertiesDialog.tsx', 'MetricsDialog.tsx']) {
    it(`${file} can be dismissed directly from the title bar`, () => {
      const src = readFileSync(join(dir, file), 'utf8')
      expect(src).toMatch(/<DialogHeader\b[^>]*onClose=\{onClose\}/)
    })
  }

  for (const file of dialogs) {
    const src = readFileSync(join(dir, file), 'utf8')
    const header = /<DialogHeader[^>]*>/.exec(src)?.[0]
    it(`${file} uses exactly one shared title`, () => {
      expect(src.match(/<(DialogHeader|AlertTitle)\b/g)).toHaveLength(1)
      expect(src).not.toMatch(/<h[12]\b/)
      if (/>\s*Cancel\s*<|type="submit"/.test(src)) expect(src).toContain('<DialogActions')
      expect(src.includes('<AlertTitle')).toBe(['ErrorDialog.tsx', 'ConfirmDialog.tsx', 'ConfirmActionDialog.tsx'].includes(file))
    })
    if (!header) continue

    it(`${file} has a ✕ in its title bar or a Cancel button`, () => {
      const hasClose = /onClose=/.test(header)
      const hasCancel = />\s*Cancel\s*</.test(src)
      expect(hasClose || hasCancel).toBe(true)
    })
  }
})
