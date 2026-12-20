import { describe, expect, it } from 'vitest'
import ts from 'typescript'
import { Button, Choice } from './components/Controls'
import { popupPosition } from './components/popupPosition'

describe('control semantics', () => {
  it('keeps an applied filter distinct from an expanded panel', () => {
    const filter = (expanded: boolean) => Button({
      label: 'Filter', applied: true, expanded, controls: 'filters', indicator: 'down',
    }).props
    expect(filter(false)).toMatchObject({
      type: 'button', 'data-applied': true, 'aria-expanded': false,
      'aria-pressed': undefined, 'aria-controls': undefined,
    })
    expect(filter(true)).toMatchObject({ 'aria-expanded': true, 'aria-controls': 'filters' })
  })

  it('provides a name and native disabled state on icon actions', () => {
    const button = Button({ icon: 'X', label: 'Close', disabled: true })
    expect(button.type).toBe('button')
    expect(button.props).toMatchObject({ 'aria-label': 'Close', title: 'Close', disabled: true })
  })

  it('uses a radio group for mutually exclusive tools and pressed state for independent toggles', () => {
    const choice = Choice({ name: 'tools', label: 'Line', checked: true, children: '/', onChange() {} })
    const radio = choice.props.children[0]
    expect(radio.type).toBe('input')
    expect(radio.props).toMatchObject({ name: 'tools', type: 'radio', checked: true, 'aria-label': 'Line' })
    expect(Button({ label: 'Invert pixels', pressed: false }).props['aria-pressed']).toBe(false)
  })
})

describe('popup placement', () => {
  const anchor = { left: 400, right: 450, top: 300, bottom: 332 }

  it('aligns the trailing zoom panel and keeps wide popups inside the viewport', () => {
    expect(popupPosition(anchor, 200, 50, 800, 600, 'right')).toMatchObject({ left: 250, top: 336 })
    expect(popupPosition(anchor, 200, 50, 500, 600).left).toBe(292)
    expect(popupPosition(anchor, 490, 50, 600, 600, 'right').left).toBe(8)
  })

  it('flips above the trigger and bounds tall menus', () => {
    expect(popupPosition(anchor, 150, 180, 600, 400)).toMatchObject({ top: 116, maxHeight: 288 })
    expect(popupPosition(anchor, 150, 500, 600, 400).top).toBe(8)
  })
})

it('routes standard controls and popup indicators through shared components', () => {
  const sources = import.meta.glob<string>('./**/*.tsx', { query: '?raw', import: 'default', eager: true })
  const exceptions: string[] = []
  const violations: string[] = []
  for (const [file, source] of Object.entries(sources)) {
    if (file === './components/Controls.tsx') continue
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
    function visit(node: ts.Node) {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = node.tagName.getText(tree)
        const attrs = node.attributes.properties.filter(ts.isJsxAttribute).map(a => a.name.getText(tree))
        if (tag === 'button') exceptions.push(file)
        if (['select', 'ChevronDown', 'ChevronRight'].includes(tag) ||
            attrs.some(a => a === 'buttonClass' || a === 'confirmClass') ||
            (['Button', 'Dropdown', 'Choice', 'Select'].includes(tag) &&
              attrs.some(a => ['class', 'className', 'style'].includes(a)))) {
          violations.push(`${file} ${node.getText(tree)}`)
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(tree)
  }
  expect(violations).toEqual([])
  // One color cell, diff tile, history entry and dependency-free error recovery action.
  expect(exceptions.sort()).toEqual([
    './components/ColorSwatch.tsx',
    './dialogs/FontDiffDialog.tsx',
    './dialogs/UndoHistoryDialog.tsx',
    './main.tsx',
  ])
})
