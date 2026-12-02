// Every dialog must give the user a visible way out: a close button in the
// title bar (viewer and action dialogs) or a Cancel button in the footer
// (form dialogs). Glyph Metrics once shipped with neither.

import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = join(__dirname, 'dialogs')
const dialogs = readdirSync(dir).filter(f => f.endsWith('Dialog.tsx'))

describe('dialog chrome', () => {
  it('finds the dialogs', () => {
    expect(dialogs.length).toBeGreaterThan(10)
  })

  for (const file of dialogs) {
    const src = readFileSync(join(dir, file), 'utf8')
    const header = /<DialogHeader[^>]*>/.exec(src)?.[0]
    if (!header) continue // alerts (error, confirm) use their own plain chrome

    it(`${file} has a ✕ in its title bar or a Cancel button`, () => {
      const hasClose = /onClose=/.test(header)
      const hasCancel = />\s*Cancel\s*</.test(src)
      expect(hasClose || hasCancel).toBe(true)
    })
  }
})
