# Form controls and window titles

## Using the shared controls

[Fields.tsx](../src/components/Fields.tsx) provides native text, number, checkbox, radio, range, color and read-only code controls. Use [SizeField](../src/components/SizeField.tsx) for paired axes and [PropertyFields](../src/components/PropertyFields.tsx) for editable metadata. Use [Select](../src/components/Dropdown.tsx) inside `Field` when it needs a visible label. Put `data-surface="row"` on compact groups. Keep footer actions outside those groups.

For validated forms use `<form noValidate onSubmit={submitFields(apply)}>` and a primary `Button` with `type="submit"`. Number fields keep incomplete input in the editor and update the caller only with valid integers. Decimal advances now require correction. Optional blank glyph properties clear the value. Invalid counts of SWIDTH, DWIDTH or BBX coordinates and partial INDEX values block Save.

[TitleBar](../src/components/TitleBar.tsx) renders the pane and dialog headings. Pass `kind` and `title={{ text, detail }}` to [BasePane](../src/components/BasePane.tsx). Detail loses space first. For reactive glyph titles pass a callback so only that pane subscribes to glyph changes. Inside a dialog use [DialogHeader or AlertTitle](../src/components/DialogHeader.tsx).

All value pickers use the same `Dropdown`, `Button` and `MenuItem` as command menus. Supply labeled options, an optional group on each option and an `onChange` callback that receives the selected value. Arrow keys, Home, End and typing navigate an open list. Enter selects and Escape returns to the trigger.

Window and dialog bars share 14px text and a 37px minimum height by default. Glyph Metrics and the font, glyph and container property editors have a Close button that discards the draft. Use `DialogActions` for the footer. Alerts use its plain layout.

## Follow-up audit

The follow-up reviewed 51 TSX files, including all 18 dialogs and seven pane declarations. The [control tests](../src/controls.test.ts) now check the source for direct buttons, links, fields, selectors, clickable substitutes and local styling on shared components. [Dialog tests](../src/dialogChrome.test.ts) cover the title, dismissal and footer conventions.

| Control | Shared implementation |
| --- | --- |
| Commands, history, menu sections and toolbar groups | [Controls.tsx](../src/components/Controls.tsx) owns the single native button declaration, menu rows, headings, dividers and control groups. |
| Glyph and comparison tiles, palette swatches and minimized windows | Use the `tile`, `swatch` or `desktop` button intent. The virtualized grid keeps its measured frame. Palette colors remain data supplied by the picker. |
| File selection and preview editing | [Fields.tsx](../src/components/Fields.tsx) owns `pickFile` and `CanvasTextInput`. The same file can be selected again and the canvas retains native text editing. |
| Archive and container tables | [TableControls.tsx](../src/components/TableControls.tsx) shares sorting, direction indicators and rows. |

The editor still handles drawing, dragging guides, canvas selection and window geometry directly. Those operations depend on pointer coordinates. Their surrounding toolbars and window actions use the shared controls.

## Theme examples

The existing [surface sizes](../src/controls.css) apply to buttons and fields together. [Field styles](../src/fields.css) and [title styles](../src/titles.css) expose independent colors and typography. Apply shared overrides to the document root so popups rendered into the body inherit them. For example, these changes affect light-mode field borders and active glyph windows independently.

```css
:root:not(.dark) { --field-edge: #64748b; }
:root:not(.dark) [data-title-kind="glyph"] {
  --title-active-face: #ccfbf1;
  --title-active-ink: #134e4a;
}
```

## Baseline audit at `f9bcc70`

The remaining sections record the original audit and migration plan for the [button system](button-audit.md). Source links below point to the pre-migration revision.

A TypeScript JSX scan found **38 input declarations in 18 files**. These are source sites, so a loop counts once and a shared component can render many controls. There are also two textareas, one native select inside the shared component, and an additional file input created in JavaScript.

| Native element | Sites | Where to start |
| --- | ---: | --- |
| Text | 14 | 13 implicit text inputs and one explicit. Font, container and glyph properties, Set Advances and PNG mapping. |
| Number | 9 | Six direct declarations plus the three inside [NumField](https://github.com/damieng/ch8ter/blob/f9bcc70/src/components/NumField.tsx#L9) and [SizeField](https://github.com/damieng/ch8ter/blob/f9bcc70/src/components/SizeField.tsx#L14). Those helpers have nine and five callers respectively. |
| Checkbox | 2 | [Filter](https://github.com/damieng/ch8ter/blob/f9bcc70/src/components/FilterDropdown.tsx#L13) renders a row per filter. [PNG Colors](https://github.com/damieng/ch8ter/blob/f9bcc70/src/dialogs/PngExportDialog.tsx#L62) toggles transparency. |
| Radio | 4 | Three sites in [Set Advances](https://github.com/damieng/ch8ter/blob/f9bcc70/src/dialogs/AdvanceDialog.tsx#L50) and one in [Choice](https://github.com/damieng/ch8ter/blob/f9bcc70/src/components/Controls.tsx#L65), used by six groups of button-like choices. |
| Range | 3 | [Zoom](https://github.com/damieng/ch8ter/blob/f9bcc70/src/components/ZoomControl.tsx#L19) serves five locations. [RAW Skip](https://github.com/damieng/ch8ter/blob/f9bcc70/src/dialogs/RawImportDialog.tsx#L259) and [Oblique](https://github.com/damieng/ch8ter/blob/f9bcc70/src/dialogs/ObliqueDialog.tsx#L104) implement their own sliders. |
| Color | 5 | Four in [PNG Colors](https://github.com/damieng/ch8ter/blob/f9bcc70/src/dialogs/PngExportDialog.tsx#L42) and one reusable [Preview picker](https://github.com/damieng/ch8ter/blob/f9bcc70/src/components/ColorSwatch.tsx#L38). Palette cells are separate buttons. |
| File | 1 + 1 dynamic | [Workspace JSON](https://github.com/damieng/ch8ter/blob/f9bcc70/src/panes/AppPane.tsx#L683) and [Open Font](https://github.com/damieng/ch8ter/blob/f9bcc70/src/panes/AppPane.tsx#L534) use hidden or detached pickers. Exclude both from visible field styles. |
| Textarea | 2 | [Export Source](https://github.com/damieng/ch8ter/blob/f9bcc70/src/dialogs/SourceExportDialog.tsx#L63) displays selectable read-only code. [Preview](https://github.com/damieng/ch8ter/blob/f9bcc70/src/panes/PreviewPane.tsx#L368) uses an invisible 1px text input behind its canvas. |
| Select | 1 | Seven [Select](https://github.com/damieng/ch8ter/blob/f9bcc70/src/components/Controls.tsx#L81) sites including [CharsetSelect](https://github.com/damieng/ch8ter/blob/f9bcc70/src/components/CharsetSelect.tsx#L11). Keep the existing native behavior and shared chevron. |

### Rendered baseline

Measured in the local in-app browser at desktop defaults. Dimensions are CSS pixels. Other browsers can vary, especially in native widgets. The heights below exclude surrounding margins.

| Surface | Measured today | Proposed default |
| --- | --- | --- |
| [New Font](https://github.com/damieng/ch8ter/blob/f9bcc70/src/dialogs/NewFontDialog.tsx#L74) | Width and Height 80 × 30. Codepage and actions 32 high. | 32 high throughout the form. |
| [Glyph Metrics](https://github.com/damieng/ch8ter/blob/f9bcc70/src/dialogs/MetricsDialog.tsx#L67) | Number fields 56 × 30, ruler buttons 24 × 24, footer actions 32 high. | 32 for dimensions, 24 for dense measurement rows and their buttons. |
| [Font Properties](https://github.com/damieng/ch8ter/blob/f9bcc70/src/dialogs/FontPropertiesDialog.tsx#L67) and [Glyph Properties](https://github.com/damieng/ch8ter/blob/f9bcc70/src/dialogs/GlyphPropertiesDialog.tsx#L98) | Text fields 26 high. Add property 24, Save 32. | 32 for standalone fields, 24 for repeated key/value rows. |
| [Export PNG](https://github.com/damieng/ch8ter/blob/f9bcc70/src/dialogs/PngExportDialog.tsx#L255) | Scale and Cols 48 × 22. Gap and Border 40 × 22 per axis. Colors and Zoom 32 high in the same row. | A 24px settings row including Colors and Zoom, with fields wide enough for the allowed values. |
| Filter and PNG Colors | Both native checkboxes 13 × 13, with 14px and 12px labels respectively. PNG color wells 28 × 24. | 28px clickable popup rows with a consistent label, gap and accent. |
| Window and dialog titles | Single-line window 37 high with 14px text. Dialog 45 high with 18px text. Both use 24px title actions. | Keep this hierarchy and initial dimensions. Prevent a long glyph name from moving the drawing area. |

## Proposed field contract

**One size per row.** Reuse the [surface variables](https://github.com/damieng/ch8ter/blob/f9bcc70/src/controls.css#L42) for height, label size and gap. Ordinary dialog fields and toolbar controls use 32px, popup rows 28px, and dense metadata, import/export settings and status rows 24px. Apply the surface to the parent so nested Select, Choice, color and zoom triggers follow it. Keep the outer dialog footer at 32px. Enlarge effective targets together for coarse pointers. Let rows wrap between related groups before shrinking the useful part of a field.

**One accessible name per input.** A small `Field` wrapper owns the visible label, stable ID from `useId()`, optional units, hint and error. Use native labels with matching IDs. Link hints and errors with `aria-describedby`, set `aria-invalid` only on the failing field, and focus the first invalid field on submission. A standalone control with no visible label still needs a name. Group related settings with a fieldset and legend. Use component-local IDs and radio names because multiple dialogs and editors can coexist.

**Keep presentation separate from value rules.** Add field components alongside [Controls.tsx](https://github.com/damieng/ch8ter/blob/f9bcc70/src/components/Controls.tsx). Each exposes semantic props for the value, constraints and events. Only the wrapper owns layout. Use a shared visual treatment for idle, hover, focus-visible, invalid, disabled and read-only states. Keep the focus ring visible over an error border. Show an error message in addition to color. Read-only content stays selectable and legible.

| Component or pattern | Migration and behavior |
| --- | --- |
| `TextField` | Use ordinary text for a font name. Use monospace for property keys, technical values and mapping strings. Preserve Enter to add a property, field-specific whitespace and PNG mapping order. Share the key/value rows between [Font](https://github.com/damieng/ch8ter/blob/f9bcc70/src/dialogs/FontPropertiesDialog.tsx#L83) and [Container](https://github.com/damieng/ch8ter/blob/f9bcc70/src/dialogs/ContainerPropertiesDialog.tsx#L57). Name each value after its key. |
| `NumberField` | Replace copied number handlers and the internals of NumField. Use tabular figures, consistent alignment, per-field min/max/step and a width based on digits, sign and native spinner space. Keep units visible. In RAW Import distinguish width in bytes from width in pixels. |
| `SizeField` | Compose two NumberFields. One group legend and two axis names, e.g. “Gap horizontal” and “Gap vertical”. Keep × visual only. The current shared label exposes “Gap ×” and an unnamed second spinbutton in the browser. |
| `CheckboxField` and `RadioGroup` | Wrap native inputs in full clickable rows. Use a themed accent and browser check/dot. Keep Filter open for multiple checks. Give Scope and Mode their own legends and unique group names. Keep the solid-fill Choice component for tool and segment selection. |
| `RangeField` | Keep native keyboard and pointer input. Provide a name and formatted value, e.g. 500% for zoom value 5, degrees for angle and bytes for skip. Keep zoom open while adjusting and preserve RAW pointer-release dismissal. |
| `ColorField` | Share the well size, border, focus and disabled behavior. Preserve native picking, foreground/background swap and transparency. Theme the frame only. Keep actual palette colors, checkerboard and exported pixels intact. |
| `CodeArea` and specialized inputs | Name the source output and retain click-to-select, copy and no spellcheck. Name the Preview editing input and show focus on its visible canvas wrapper. Keep hidden input geometry, text selection, paste and IME handling isolated from field CSS. |
| Existing `Select` | Reuse the field label and state association. Keep native option groups, forced-color fallback and one chevron. Preserve the New Font codepage list and its start/count metadata. |

### Numeric editing decisions

Today [New Font](https://github.com/damieng/ch8ter/blob/f9bcc70/src/dialogs/NewFontDialog.tsx#L76) and [Monospace](https://github.com/damieng/ch8ter/blob/f9bcc70/src/dialogs/MonospaceDialog.tsx#L34) turn an empty draft into 1, NumField ignores empty input, and [Set Advances](https://github.com/damieng/ch8ter/blob/f9bcc70/src/dialogs/AdvanceDialog.tsx#L22) rounds on Apply. The browser exposed the dimensions in New Font and Metrics without associated labels. Styling alone will leave these differences in place.

1. First migrate the field styling and labels with the existing callbacks. Add tests for current values, constraints and commit timing before changing parsing.
2. Then keep the typed draft separate from the last valid numeric value. Allow an empty draft and a leading minus where negatives are valid. Only complete, in-range values update live previews. Validate on blur, Enter and submission. Preserve an invalid draft with a message and block submission until corrected. Cancel discards the draft. Do not let Enter in a property row submit the entire dialog.
3. Keep domain rules in the caller. Preserve the Metrics −1 sentinel, baseline minimum 0, signed offsets, minimum resulting advance 1, RAW dynamic maxima and optional blank glyph index. Keep SWIDTH and DWIDTH as two-number strings and BBX as four. [Glyph Properties](https://github.com/damieng/ch8ter/blob/f9bcc70/src/dialogs/GlyphPropertiesDialog.tsx#L28) can currently accept a numeric prefix for INDEX or omit a tuple with the wrong number of parts. Report errors on the individual fields before mutating font data. Treat stricter parsing and any change to rounding as separate behavior changes to review.

## Window and dialog titles

Seven [BasePane sites](https://github.com/damieng/ch8ter/blob/f9bcc70/src/app.tsx#L69) cover Workspace, tracked and pinned Glyph, Font, Archive, Container and Preview. Fifteen of 18 dialogs use [DialogHeader](https://github.com/damieng/ch8ter/blob/f9bcc70/src/components/DialogHeader.tsx#L14). Eight omit Close and seven supply it. Confirm, Confirm Action and Error have plain headings. The [title surface](https://github.com/damieng/ch8ter/blob/f9bcc70/src/components/BasePane.tsx#L268) currently sizes the action buttons. Each header still chooses its own typography, background, edge and padding through utility classes.

Introduce a shared `TitleBar` presentation with a text slot, optional detail and trailing actions. Keep `BasePane` responsible for focus, stacking, window geometry, dragging and minimize/restore. Keep `DialogHeader` as the dialog API. Use separate styles for the following roles.

| Role | Title content and behavior |
| --- | --- |
| Workspace | Keep the Ch8ter wordmark, version and help as distinct slots. Retain [click versus drag](https://github.com/damieng/ch8ter/blob/f9bcc70/src/panes/AppPane.tsx#L123) and a usable drag region. |
| Font, archive and container | Keep the kind and filename first. Treat spacing as lower-priority detail. Fit the title text with `min-width: 0` and ellipsis. Keep Minimize and Close visible. |
| Glyph | Prioritize the glyph and font identity. Make the [Unicode name](https://github.com/damieng/ch8ter/blob/f9bcc70/src/components/EditorTitle.tsx#L4) the first detail to truncate. Both pinned and tracking editors use the same layout. Changing glyphs should leave the canvas in place. |
| Preview | Keep sample and selected font in the title. Truncate the sample first. |
| Dialog | Keep the blue dialog bar and Title Case. Allow wrapping when the entire action name matters. Let the visible heading name the dialog through `aria-labelledby`, with the existing label as fallback. Keep form, viewer and action close rules. |
| Alert and minimized caption | Keep alerts plain. Style alert headings independently. Preserve the minimized caption’s two-line layout, `iconLabel` fallback and [background-aware contrast](https://github.com/damieng/ch8ter/blob/f9bcc70/src/backgrounds.ts#L132). |

Expose active and inactive windows using the existing `storedFocusedId` comparison. Use a dedicated state attribute, independent of keyboard focus on an input. Supply a full text name for truncated titles, including an accessible pane label and a way to inspect the complete text. Never include button names in that label. Preserve the measured [title height for resizing](https://github.com/damieng/ch8ter/blob/f9bcc70/src/components/BasePane.tsx#L214), the reachable drag strip, saved sizes and positions, and separate title-button pointer handling.

## Theme and rollout

Define semantic variables on `:root` and `html.dark` so portaled dialogs and menus inherit them. Reuse the current theme signal and persistence. Add field and title styles alongside `controls.css`. Remove conflicting light-mode utilities from migrated elements because the [dark remaps](https://github.com/damieng/ch8ter/blob/f9bcc70/src/index.css#L20) override utility classes. Avoid global `input` rules that reach hidden radios, file pickers or the Preview textarea.

| Theme family | Suggested variables |
| --- | --- |
| Field frame | `--field-face`, `--field-ink`, `--field-edge`, `--field-placeholder`, `--field-readonly-face`, `--field-invalid-edge`, `--field-error-ink`. Default shared colors, radius and focus to existing control tokens. |
| Native selection | `--field-accent` for checkboxes, radios and sliders. Retain native indicators and forced-color behavior. |
| Window title | `--title-height`, `--title-font-size`, `--title-weight`, `--title-padding`, `--title-edge`, plus active and inactive face/ink pairs. Give title actions their own foreground and hover contrast. |
| Dialog and caption | `--dialog-title-height`, `--dialog-title-font-size`, `--dialog-title-face`, `--dialog-title-ink`, `--alert-title-ink`, `--caption-font-size`. Allow per-pane overrides without duplicating selectors in every title component. |

1. **Pilot New Font and Export PNG.** Introduce field labels, row sizing and paired dimensions. These two screens exercise standard forms, compact settings, native selects, popup colors and portal focus.
2. **Migrate metadata and numeric dialogs.** Share property rows and migrate Metrics, Monospace, Set Advances, RAW and PNG Import. Add parsing tests before tightening value rules. Verify edits do not change font data on Cancel.
3. **Finish native controls and exceptions.** Cover Filter, Oblique, Zoom, Preview, the source viewer and color pickers. Test keyboard traversal, Escape order, focus return, linked errors, disabled controls, read-only copy and grid shortcut isolation.
4. **Move window and dialog titles together.** Check active and inactive windows, long names, 150px narrow panes, default 380px glyph editors, enlarged text, dragging, tiling, minimizing, restoring and all three dialog archetypes. Check captions on light, dark and patterned desktops.
5. **Prevent drift.** Extend [controls.test.ts](https://github.com/damieng/ch8ter/blob/f9bcc70/src/controls.test.ts) to limit new raw input, textarea and title implementations to shared components and reviewed exceptions. Extend [dialogChrome.test.ts](https://github.com/damieng/ch8ter/blob/f9bcc70/src/dialogChrome.test.ts) for heading associations. Test keyboard and pointer behavior in a browser. Verify two independent theme changes, e.g. a darker field edge and a different active title color, without JSX edits. Run `pnpm test` and `pnpm build` for the implementation.
