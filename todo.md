# Ch8ter TODO

Open items only. Finished ones are in the git history.

## Before 1.0

- [ ] **Version and changelog**: `package.json` and `src/change-log.json` still say 0.12.0. The changelog needs color fonts, Create Variant, the new formats and the data loss fixes.
- [ ] **Baseline note for upgraders**: a font autosaved in 0.12.0 keeps its old baseline, which is now read differently. An Amiga font saved again ends up two rows out. Say in the changelog to reopen the original file.
- [ ] **Check exports in other software**: open TTF, OTF, WOFF, UFO and Glyphs files outside Ch8ter, in mono and color.
- [ ] **Try Create Variant by hand**: random recipes find no crashes or damaged fonts, but the window itself has not been reviewed.
- [ ] **Shortcut help**: the arrow keys entry in `AppPane.tsx` repeats the arrows. It should say "Shift glyph pixels".
- [ ] **Package name**: `package.json` still says `webfonter`.
- [ ] **Page description and icon**: `index.html` has neither.
- [ ] **Tests before deploying**: a push to `main` goes live without running them (`deploy.yml`).

## Bugs

### Editor

- [ ] **Shortcuts reach the font behind a dialog**: after a click on a dialog's plain text, Delete and the arrow keys still edit the font. It can be undone. (`FontPane.tsx`)
- [ ] **Ctrl+Z while drawing with a new color**: the undo takes the color away in the middle of the stroke. (`GlyphEditor.tsx`, `join` in `undoStack.ts`)
- [ ] **Color import with only background**: leaves a palette without a color, which the glyph editor can't show. (`PaintColors.tsx`)
- [ ] **Selecting a category that the font lacks**: Numbers, Uppercase or Lowercase can make a glyph past the end active, and clearing it fails. (`selection.ts`)
- [ ] **Undo can discard a later advance**: undoing Delete restores the advances of every glyph. Dragging the advance guide records no undo step.
- [ ] **Detecting metrics ignores the codepage**: finds the wrong x-height for a C64 font, for example. (`MetricsDialog.tsx`)
- [ ] **Dropping several PNG or RAW files** opens only the last. (`AppPane.tsx`)
- [ ] **Links to Aseprite files** open the RAW import window. (`offerFromLink` in `AppPane.tsx`)

### Formats

- [ ] **BDF and PCF ignore a new name**: the original family name wins. (`bdfWriter.ts`, `pcfWriter.ts`)
- [ ] **BDF keeps the old ascent and descent** after the baseline changes. (`bdfWriter.ts`)
- [ ] **Fonts spanning more than 65,536 codes** save as BDF, YAFF and PSF files that won't open again. PDB files open at the wrong codes.
- [ ] **BMFont files with an `id=-1` glyph**: binary ones are refused, and text ones start at -1. (`bmFontParser.ts`)
- [ ] **GEOS drops a glyph** that has ink but no advance. (`geosWriter.ts`)
- [ ] **Accented names** come back garbled from Windows FNT, FON and PDB files.
- [ ] **Damaged files can freeze the tab**: PCF and TrueType bitmaps can take over 10 seconds. Windows FNT and Atari ST GDOS have no limit on the memory they ask for.

## Code

- [ ] **Update build tools**: `pnpm audit` lists advisories in development packages, one of them critical in Vite for dev servers open to the network. None are in packages that ship.
- [ ] **`remapFontForCharset()` is about 140 lines** in `store.ts`, with several passes. It has tests now, so it is safer to split up.
- [ ] **`charsets.ts` is 660 lines**, mostly codepage tables that could be data files.
