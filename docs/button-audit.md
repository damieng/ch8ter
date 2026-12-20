# Ch8ter controls and button audit

## Adding a control

Choose a **surface** for the group, a **role** for the interaction and an **intent** for emphasis. [Controls.tsx](../src/components/Controls.tsx) provides native elements. [controls.css](../src/controls.css) owns sizes, colors and interaction states. Keep Tailwind layout utilities on containers.

```tsx
<ControlGroup surface="font" label="Font commands">
  <Dropdown icon={<Save />} label="Save" iconOnly>{saveItems}</Dropdown>
  <Button icon={<Eye />} onClick={openPreview}>Preview</Button>
</ControlGroup>
```

- A command runs once. Use a visible label or supply `label` for an icon-only action. Pass an unsized icon. The default type is `button`.
- For a persistent independent toggle, pass a stable label and `pressed`. For an exclusive choice, use `Choice` with a radio group name unique to the pane instance. This keeps drawing tools independent across pinned editors.
- For a popup, use [Dropdown](../src/components/Dropdown.tsx) with a label, icon and render callback. The callback receives a close function. Use it after commands. Leave checkbox and slider panels open while editing. The trigger owns the indicator, expanded state and focus return. Pass `applied` for filters that remain in effect after dismissal.
- Use `MenuItem` for a menu row, `SubMenu` for a flyout and `Select` for a native field. Downward panels and fields use a single down chevron. Nested flyouts use a right chevron. Workspace pairs a desktop monitor with the shared down chevron. Dialogs and windows open via ordinary commands.
- The main dialog action takes `intent="primary"`, or `intent="danger"` for confirmed data loss. Cancel uses the default neutral style. Title actions use compact controls. Status actions use `intent="link"`.
- The canvas, selectable glyphs, palette samples, history entries and comparison tiles retain their content-specific rendering. [Control tests](../src/controls.test.ts) limit native button declarations outside shared controls to reviewed exceptions, including crash recovery.

## Surfaces and themes

Default desktop dimensions in CSS pixels follow. Coarse pointers get at least 44px targets. Both glyph rows wrap and the pane scrolls when space runs out.

| Surface key | Default height / icon / label | Chrome |
| --- | --- | --- |
| `workspace`, `font`, `preview` | 32 / 16 / 14 | Outlined commands, fields and popup triggers |
| `glyph-tools`, `glyph-transforms` | 32 / 16 / 14 | Same outline, persistent selection for drawing tools only |
| `status`, `title`, `row` | 24 / 14 / 12 | Quiet title and status actions, outlined row commands |
| `popup` | 28 / 16 / 14 | Border around panel, quiet full-width rows or square tools |
| `dialog` | 32 / 16 / 14 | Outlined secondary, filled primary or destructive, compact rows inside |

The theme signal sets `html.dark`. Define theme variables on the document so body portals inherit them. Each panel explicitly uses the popup surface. Change `--toolbar-size`, `--toolbar-icon` or `--control-indicator` for global toolbar geometry. Set `--glyph-size` for both glyph rows, or override `--tool-size` and `--transform-size` separately. A transparent edge reserves the same space as a visible border.

For example, this optional rule gives the lower glyph row a flat appearance in dark mode while retaining its hover and focus states.

```css
html.dark {
  --transform-face: transparent;
  --transform-edge: transparent;
}
```

For a compact toolbar theme, use the shared defaults. These do not affect the palette, editor pixels, exported files or desktop backgrounds.

```css
:root {
  --toolbar-size: 28px;
  --toolbar-icon: 14px;
  --control-radius: 2px;
}
```

## Regression checklist

- Run `pnpm test` and `pnpm build`. Verify both themes, focus, disabled, hover, pressed, checked, applied and expanded states. State changes should preserve dimensions.
- Inspect the 420px workspace, 700px font pane, 600px preview and 380px editors. Ten 32px transforms with nine 4px gaps use 356px. Resize until the controls wrap and verify both rows remain reachable.
- Confirm Tools affects the selection, each pinned editor transforms its own glyph and the tracker follows the active glyph. Check undo. See [TransformButtons](../src/components/TransformButtons.tsx) for the shared order, icons and labels.
- Check keyboard traversal and Escape through Workspace, Background, Filter, Zoom and PNG Colors. Check that a popup above another pane stays visible and returns focus on dismissal. Verify a filter stays highlighted after closing its panel.

## Historical audit

The initial audit used `60474e4`. The implementation started from `9b7e9e8`, which had 78 native button sites across 36 files and six trigger style overrides across eight dropdowns. The newer revision added Filter, Arrange Windows, Background, archive sorting and Open Link. The source links below point to the earlier revision.

Source audit of `60474e4`. Sizes below are CSS estimates at the default scale, before browser or user scaling. Counts are declaration sites in tracked TSX, including shared renderers and loops, not rendered instances. To reproduce, run `git grep -n -E '<(button|IconBtn|Dropdown|select)\b|buttonClass=|<ChevronDown\b' 60474e4 -- 'src/*.tsx'`.

- 74 native button sites across 33 files. [IconBtn](https://github.com/damieng/ch8ter/blob/60474e4/src/components/IconBtn.tsx#L9) has 12 uses, just New, Open and the ten glyph transforms. It leaves icon size to children and makes the label optional.
- Five of seven [Dropdown](https://github.com/damieng/ch8ter/blob/60474e4/src/components/Dropdown.tsx#L58) calls **replace** the default trigger via `buttonClass`. Five callers draw a chevron themselves. There are also seven native selects and custom popovers outside Dropdown.
- No TSX declarations of `aria-pressed` or `aria-expanded`. A blue fill communicates several different states. [Dark mode](https://github.com/damieng/ch8ter/blob/60474e4/src/index.css#L19) globally remaps individual Tailwind utilities, so a small class change can bypass a theme rule or alter unrelated surfaces.

| Area and source | Observed divergence | Migration decision |
| --- | --- | --- |
| [Workspace](https://github.com/damieng/ch8ter/blob/60474e4/src/panes/AppPane.tsx#L540) | New and Open use 18px icons in 32px boxes. More duplicates the frame. Version, round 20px help and [help tabs](https://github.com/damieng/ch8ter/blob/60474e4/src/panes/AppPane.tsx#L625) each have separate rules. | Share the toolbar frame. Use a monitor and down chevron for Workspace. Use title disclosures and a single-choice help group. |
| [Font above grid](https://github.com/damieng/ch8ter/blob/60474e4/src/panes/FontPane.tsx#L335) | [Save and Export](https://github.com/damieng/ch8ter/blob/60474e4/src/components/Toolbar.tsx#L67) are borderless 18px icons with 12px chevrons. [Select](https://github.com/damieng/ch8ter/blob/60474e4/src/components/SelectDropdown.tsx#L22) and [Tools](https://github.com/damieng/ch8ter/blob/60474e4/src/components/ToolsDropdown.tsx#L55) use borders, 16px icons and 14px chevrons. Size, Preview and Hide empty repeat styles. [Zoom](https://github.com/damieng/ch8ter/blob/60474e4/src/components/ZoomControl.tsx#L13) is about 26px high without a chevron. | One row height. Group file menus, selection commands, view controls and trailing Zoom. Size opens a dialog and Preview opens a window, so neither gets a dropdown cue. |
| [Font below grid](https://github.com/damieng/ch8ter/blob/60474e4/src/components/FontStatusBar.tsx#L16) and [container status](https://github.com/damieng/ch8ter/blob/60474e4/src/panes/ContainerPane.tsx#L181) | Properties looks like passive text. Codepage removes the focus outline. [Import codepage](https://github.com/damieng/ch8ter/blob/60474e4/src/components/CharsetSelect.tsx#L14) uses a custom menu while [New Font](https://github.com/damieng/ch8ter/blob/60474e4/src/dialogs/NewFontDialog.tsx#L99) uses a native select. | Quiet underlined Properties action, native codepage field with a shared indicator and visible focus. Keep counts and hints passive. |
| [Glyph above canvas](https://github.com/damieng/ch8ter/blob/60474e4/src/panes/GlyphEditor.tsx#L235) | Five drawing tools and Info use 14px icons in 28px boxes. Selection is a class branch. | Mutually exclusive tool choice, separator, Properties command. Share the same frame and dimensions with the row below. |
| [Glyph below canvas](https://github.com/damieng/ch8ter/blob/60474e4/src/components/Toolbar.tsx#L193) | Ten 18px icons in 32px boxes. [Tools menu](https://github.com/damieng/ch8ter/blob/60474e4/src/components/ToolsDropdown.tsx#L82) duplicates the same operations as borderless 16px icons on a selection. | Share transform labels, order and icons. Bind the target locally. Keep the menu grid compact and the glyph row full sized. |
| [Preview](https://github.com/damieng/ch8ter/blob/60474e4/src/panes/PreviewPane.tsx#L324) and [PNG colors](https://github.com/damieng/ch8ter/blob/60474e4/src/dialogs/PngExportDialog.tsx#L40) | Native fields, 28px download, small Zoom and two different color triggers. [Palette cells](https://github.com/damieng/ch8ter/blob/60474e4/src/components/ColorSwatch.tsx#L84) use 20px colored buttons without names. | Align toolbar controls and reuse the color trigger. Label foreground/background options and mark selection independently of swatch color. |
| [Menus](https://github.com/damieng/ch8ter/blob/60474e4/src/panes/AppPane.tsx#L527) | Separate row helpers in App, Save, Export, Tools and Select vary rounding, font size, shortcut placement and padding. | One popup surface with list rows, separators, shortcut and check slots, plus an embedded tool group. Keep menu labels in Title Case. |
| [Window](https://github.com/damieng/ch8ter/blob/60474e4/src/components/BasePane.tsx#L247) and [dialog](https://github.com/damieng/ch8ter/blob/60474e4/src/components/DialogHeader.tsx#L16) titles | Fixed 24px Minimize, text-sized × and padded ✕ have different targets and hover colors. | One quiet title action with Lucide Minus or X. Isolate pointer down from window dragging. Closing a window is a neutral action. |
| [Dialog actions](https://github.com/damieng/ch8ter/blob/60474e4/src/dialogs/AdvanceDialog.tsx#L87) | Blue 600 vs [blue 500](https://github.com/damieng/ch8ter/blob/60474e4/src/dialogs/NewFontDialog.tsx#L112), shorter [import](https://github.com/damieng/ch8ter/blob/60474e4/src/dialogs/PngImportDialog.tsx#L218) and [export](https://github.com/damieng/ch8ter/blob/60474e4/src/dialogs/SourceExportDialog.tsx#L47) actions, and [confirmClass](https://github.com/damieng/ch8ter/blob/60474e4/src/dialogs/ConfirmActionDialog.tsx#L32) passed through callers. A bordered Cancel can be taller than the filled primary. | Shared secondary, primary and destructive intents. Keep form, viewer, action and plain alert layouts. Support secondary alternatives and header actions. |
| Dense actions and choices | [Metadata](https://github.com/damieng/ch8ter/blob/60474e4/src/dialogs/FontPropertiesDialog.tsx#L89) uses 20px text symbols. [Metrics](https://github.com/damieng/ch8ter/blob/60474e4/src/dialogs/MetricsDialog.tsx#L90), Monospace, [Raw Import](https://github.com/damieng/ch8ter/blob/60474e4/src/dialogs/RawImportDialog.tsx#L242) and source formats each style choices differently. [Container Open](https://github.com/damieng/ch8ter/blob/60474e4/src/panes/ContainerPane.tsx#L156) has its own frame. | Compact row actions, one-of-many choices, independent toggles and slider popovers. Keep history rows, diff tiles and color cells content-sized with shared focus and state colors. |
