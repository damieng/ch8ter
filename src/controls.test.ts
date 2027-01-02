import { describe, expect, it, vi } from 'vitest'
import ts from 'typescript'
import { Button, Choice, MenuItem, Tabs } from './components/Controls'
import { SortHeader } from './components/TableControls'
import { Dropdown, Select } from './components/Dropdown'
import { TitleBar, fullTitle } from './components/TitleBar'
import { integerError, submitFields } from './components/Fields'
import { flyoutPosition, popupPosition } from './components/popupPosition'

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

  it('uses the command dropdown and menu rows for value pickers', () => {
    const onChange = vi.fn()
    const close = vi.fn()
    const picker = Select({
      label: 'Sample text', value: 'a', onChange,
      options: [{ value: 'a', label: 'First' }, { value: 'b', label: 'Second' }],
    })
    expect(picker.type).toBe(Dropdown)
    expect(picker.props).toMatchObject({ label: 'First', selection: { name: 'Sample text' } })
    const rows = picker.props.children(close).map((fragment: any) => fragment.props.children[1])
    expect(rows[0].type).toBe(MenuItem)
    expect(MenuItem(rows[0].props).props).toMatchObject({ role: 'option', 'aria-selected': true })
    expect(MenuItem(rows[1].props).props).toMatchObject({ role: 'option', 'aria-selected': false })
    rows[1].props.onSelect()
    expect(onChange).toHaveBeenCalledWith('b')
    expect(close).toHaveBeenCalledOnce()
  })

  it('uses the same button for sorting with the direction on the column heading', () => {
    const sort = { key: 'size', ascending: false, select: vi.fn() }
    const header = SortHeader({ sort, col: 'size', label: 'Size' })
    expect(header.props['aria-sort']).toBe('descending')
    expect(header.props.children.type).toBe(Button)
    expect(header.props.children.props.indicator).toBe('down')
    header.props.children.props.onClick()
    expect(sort.select).toHaveBeenCalledWith('size')
    expect(SortHeader({ sort, col: 'name', label: 'Name' }).props['aria-sort']).toBeUndefined()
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

describe('tabs', () => {
  const tabs = ['a', 'b', 'c'].map(value => ({ value, label: value.toUpperCase() }))
  const list = (value: string, onChange = vi.fn()) =>
    Tabs({ id: 'help', label: 'Help', value, tabs, height: 100, onChange, children: 'Panel' }).props.children[0].props

  it('puts only the picked tab in the tab order', () => {
    const items = list('b').children.map((tab: { props: object }) => tab.props)
    expect(items.map((p: { tabIndex: number }) => p.tabIndex)).toEqual([-1, 0, -1])
    expect(items[1]).toMatchObject({ role: 'tab', 'aria-selected': true, 'aria-controls': 'help-panel' })
  })

  it('moves with the arrow keys, around the ends, without reaching the glyph shortcuts', () => {
    const press = (value: string, key: string) => {
      const onChange = vi.fn()
      const focus = vi.fn()
      const event = { key, preventDefault: vi.fn(), stopPropagation: vi.fn(), currentTarget: { children: tabs.map(() => ({ focus })) } }
      list(value, onChange).onKeyDown(event)
      expect(event.stopPropagation).toHaveBeenCalledTimes(focus.mock.calls.length)
      return onChange.mock.calls[0]?.[0]
    }
    expect(press('a', 'ArrowRight')).toBe('b')
    expect(press('c', 'ArrowRight')).toBe('a')
    expect(press('a', 'ArrowLeft')).toBe('c')
    expect(press('a', 'End')).toBe('c')
    expect(press('c', 'Home')).toBe('a')
    expect(press('a', 'Tab')).toBeUndefined()
  })
})

describe('shared forms and titles', () => {
  it('preserves signed offsets and distinguishes a blank from zero', () => {
    expect(integerError(Number.NaN, 0)).toBeTruthy()
    expect(integerError(0, 0)).toBe('')
    expect(integerError(-1, -1, 8)).toBe('')
    expect(integerError(-1, 0, 8)).toBeTruthy()
    expect(integerError(-3, 1)).toBeTruthy()
    expect(integerError(-3)).toBe('')
    expect(integerError(1.5)).toBeTruthy()
    expect(integerError(9, 1, 8)).toBeTruthy()
    expect(integerError(9, 1, 10)).toBe('')
  })

  it('blocks invalid commits and focuses the first invalid field', () => {
    const apply = vi.fn()
    const focus = vi.fn()
    const preventDefault = vi.fn()
    const form = { checkValidity: () => false, querySelector: () => ({ focus }) }
    const submit = submitFields(apply)
    const event = { currentTarget: form, preventDefault } as unknown as Parameters<typeof submit>[0]
    submit(event)
    expect(preventDefault).toHaveBeenCalledOnce()
    expect(focus).toHaveBeenCalledOnce()
    expect(apply).not.toHaveBeenCalled()
    form.checkValidity = () => true
    submit(event)
    expect(apply).toHaveBeenCalledOnce()
  })

  it('keeps the complete title separate from window actions and optional detail', () => {
    const title = { text: 'Glyph A', detail: '(Latin capital letter A)' }
    const bar = TitleBar({ kind: 'glyph', active: true, title, children: 'Minimize' })
    expect(bar.props).toMatchObject({ 'data-active': true, 'data-title-kind': 'glyph' })
    expect(bar.props.children[0].props.title).toBe('Glyph A (Latin capital letter A)')
    expect(fullTitle({ text: 'Ch8ter' })).toBe('Ch8ter')
  })

  it('places the dialog label ID on the visible heading', () => {
    const bar = TitleBar({ kind: 'dialog', title: { text: 'New Font' }, headingId: 'name' })
    expect(bar.props.children[0]).toMatchObject({ type: 'h2', props: { id: 'name', title: 'New Font' } })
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

  it('keeps flyouts beside their row or within the viewport on small screens', () => {
    expect(flyoutPosition(anchor, 180, 100, 800, 600)).toEqual({ left: 446, top: 296 })
    expect(flyoutPosition(anchor, 180, 100, 540, 380)).toEqual({ left: 224, top: 272 })
    expect(flyoutPosition({ left: 20, right: 210, top: 0 }, 180, 100, 320, 380)).toEqual({ left: 132, top: 8 })
  })
})

it('routes standard controls and popup indicators through shared components', () => {
  const sources = import.meta.glob<string>('./**/*.tsx', { query: '?raw', import: 'default', eager: true })
  const controls = './components/Controls.tsx'
  const fields = './components/Fields.tsx'
  const owners: Record<string, string[]> = {
    button: [controls], a: [controls], input: [controls, fields], label: [controls, fields],
    textarea: [fields], select: [], option: [], optgroup: [], summary: [], details: [],
    ChevronDown: [controls], ChevronRight: [controls], ChevronUp: [controls],
    TitleBar: ['./components/BasePane.tsx', './components/DialogHeader.tsx'],
  }
  const shared = new Set([
    'Button', 'Choice', 'Tabs', 'ControlGroup', 'ControlDivider', 'MenuItem', 'MenuTiles', 'MenuHeading', 'MenuSeparator',
    'ExternalLink', 'LinkButton', 'Dropdown', 'AnchoredPopup', 'SubMenu', 'Select', 'Field', 'TextField', 'NumberField', 'SizeField',
    'CheckboxField', 'RadioGroup', 'RangeField', 'ColorField', 'AngleField', 'OffsetField', 'StopsField', 'CodeArea', 'CanvasTextInput',
    'SortHeader', 'DataRow', 'TitleBar', 'DialogHeader', 'DialogActions', 'AlertTitle',
  ])
  const violations: string[] = []
  for (const [file, source] of Object.entries(sources)) {
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
    function visit(node: ts.Node) {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = node.tagName.getText(tree)
        const attrs = node.attributes.properties.filter(ts.isJsxAttribute)
        const names = attrs.map(a => a.name.getText(tree))
        const role = attrs.find(a => a.name.getText(tree) === 'role')?.initializer?.getText(tree)
        const rawAction = /^[a-z]/.test(tag) && !['button', 'input', 'textarea'].includes(tag) &&
          (names.some(name => /^on(dbl)?click$/i.test(name)) || role === '"button"')
        if ((owners[tag] && !owners[tag].includes(file)) || rawAction ||
            (names.includes('data-title-kind') && file !== './components/TitleBar.tsx') ||
            names.some(a => a === 'buttonClass' || a === 'confirmClass') ||
            (shared.has(tag) && names.some(a => ['class', 'className', 'style'].includes(a)))) {
          violations.push(`${file} ${node.getText(tree)}`)
        }
      }
      if (ts.isCallExpression(node) && node.expression.getText(tree) === 'document.createElement') {
        const tag = node.arguments[0]
        if (tag && ts.isStringLiteral(tag) && ['input', 'select', 'button', 'textarea'].includes(tag.text) &&
            !(file === fields && tag.text === 'input')) violations.push(`${file} ${node.getText(tree)}`)
      }
      ts.forEachChild(node, visit)
    }
    visit(tree)
  }
  expect(violations).toEqual([])
})
