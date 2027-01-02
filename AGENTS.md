# AGENTS.md

## Build & test

- `pnpm build` — TypeScript check + Vite production build
- `pnpm dev` — Dev server with HMR
- `pnpm test` — Vitest suite (`vitest run`)
- `pnpm convert` — CLI font converter (`tsx src/cli.ts convert`)
- Package manager is pnpm (see `packageManager` in `package.json`)
- Any code change is NOT complete until `pnpm build` passes cleanly with zero errors
- `.github/workflows/checks.yml` runs the type check, tests and build on every pull request to `dev`

## Editing files — encoding warning

Never use PowerShell's `Get-Content`/`Set-Content`/`-replace` (or `>` redirection) to modify source files. PS 5.1 decodes UTF-8-without-BOM files as ANSI and re-encodes on write, silently corrupting non-ASCII characters (`…`, `—`, `×`, `±`, `↑↓←→`, `✕`) into mojibake — this actually broke menu labels, container size labels and comments once.

- File changes: use the edit/write tools, or a Node script (`fs.readFileSync`/`writeFileSync` with `'utf8'`) for bulk renames
- After any scripted multi-file edit, scan `src/` for stray non-ASCII code points and verify each is legitimate
- PowerShell is fine for read-only greps and running commands; note its console display mangles non-ASCII (cosmetic), and `2>&1` on native commands wraps stderr into fake error records (a successful `git push` looks like an error)

## Commits

- Use `dev` for development. Base feature branches on `dev` and target it for pull requests. Check the current branch before committing or pushing.
- Reserve `main` for releases. Every push to `main` deploys the public GitHub Pages site. Only update it when the user explicitly requests a release or a production rollback.

- Before committing, run `git status` and ensure ALL new/untracked files are staged
- Always `git add` every new file you created during the task
- Run `tsc`/tests/build before committing — do not amend a broken commit after the fact

## UI conventions

- Use `Button`, `Choice` and `ControlGroup` from `components/Controls.tsx`. Use `Select` from `components/Dropdown.tsx` for value pickers. It shares its trigger and popup with command menus. Set the surface on the group (workspace, font, preview, glyph-tools, glyph-transforms, title, status, row, dialog or popup). Keep control dimensions, borders and state colors in `src/controls.css`.
- Give icon-only actions a `label`. Use `pressed` for independent toggles and a unique radio group name for exclusive choices. Use `Tabs` for the sections of a panel. Use `Dropdown` for panels and command lists, `MenuItem` for commands (with `tile`, inside `MenuTiles`, for ones with a picture) and `SubMenu` for flyouts. The shared trigger supplies the chevron. Use `AnchoredPopup` for a panel that opens from a part of a field instead of a button. Use `Button` for content actions too, with the `tile`, `swatch` or `desktop` intent. `src/controls.test.ts` checks component usage.
- Use the native field components in `src/components/Fields.tsx`, `SizeField` and `PropertyFields`. Give every input a name. Set `data-surface="row"` on compact groups and keep field styles in `src/fields.css`. Use `submitFields` for forms with validation.
- Supply the pane kind, title text and optional lower-priority detail to `BasePane`. Use `DialogActions` for footer actions. Use `DialogHeader` or `AlertTitle` inside `DialogOverlay` so the visible heading names the dialog. Theme the shared title bar in `src/titles.css`.
- Read Ctrl or Command, undo keys, the delete key and Mac Ctrl+click through `shortcuts.ts`, and write shortcuts in the interface with its `shortcutLabel` or `shortcutKeys` (`'Mod+A'`), so that both suit the platform
- Ch8ter's own icons are in `src/components/icons.tsx`, drawn on a 16 × 16 grid: solid squares are the pixels of a glyph and lines are the tool acting on them. Use those for font actions and Lucide for actions every program has, such as open, close and copy.
- Menu labels are Title Case ("Export Workspace…", "Set Advances…", "Compare Fonts...")
- Dialogs use `DialogHeader`, a blue title bar that always has a ✕. The ✕ runs the `onClose` of the surrounding `DialogOverlay`, the same as Escape, so it closes and discards edits. Form dialogs add a Cancel/primary-action footer, action dialogs add an action footer and viewer dialogs need no footer. Alerts and confirmations use `AlertTitle` and stay plain, with no ✕. `src/dialogChrome.test.ts` checks this and lists the alerts.

## Stack

- Preact + @preact/signals + TypeScript + Tailwind CSS v4 + Vite
- Vitest for testing (config in `vite.config.ts`, setup in `src/testSetup.ts`)
- Lucide icons (lucide-preact) beside Ch8ter's own

## Architecture

### Core data model (`store.ts`)

`FontInstance` is the central type — a reactive bag of signals representing one open font. Key fields: `fontData` (Uint8Array of packed 1bpp bitmap rows), `glyphWidth`/`glyphHeight`, `startChar`, `baseline`, `spacing` (monospace/proportional), `glyphMeta` (per-glyph advance widths for proportional fonts).

Pixel storage is MSBit-first packed rows: `bytesPerRow = ceil(width/8)` (use `bpr()` from `bitUtils.ts`), `bytesPerGlyph = height * bytesPerRow`. Use `getBit`/`setBit`/`clearBit` from `bitUtils.ts` — never hand-roll the bit manipulation pattern.

Color is optional and sits beside the pixels: `color` (`fontColor.ts`) holds one palette index per pixel, or is null for a mono font. `fontData` alone decides where there is ink. Palette entries marked `text` are drawn in the surrounding text color at their own opacity; use `entryRgba`, `entryStyle` or `setInk` rather than reading `rgba` to draw. Change glyphs through `writeGlyphs` in `undoHistory.ts` or `setPixel`, which keep the two in step, and pass `font.color.value` to `drawGlyphToCtx`. Formats in `COLOR_FORMATS` (`fontSave.ts`) keep color, with outline formats stacking the shapes from `traceColorLayers` (`openType.ts`), as does the PNG sheet; BDF and YAFF keep the shades of a single ink (`inkLevels.ts`), Game Boy and NES tiles (`tiles.ts`) keep the numbers of 3 colors but not the colors, and every other writer uses the ink alone. Amiga, BMFont, FOK (`fok.ts`), PNG and Aseprite (`aseprite.ts`, through the PNG import dialog) are read in color. Read texture pages with `pngDecode.ts`, because a canvas alters translucent pixels. Each mouse button has its own color: read it with `buttonPaint(font, button)`, which can be a color the palette lacks, and get the index to draw with (0 erases) from `execUsePaint`, which adds it. Commands that add ink use `newInkIndex(font)`. `swatches` is the palette the user chose to draw from, a machine's or a loaded file (`paletteFiles.ts`). Its colors only enter `palette` when they are drawn with. Show a palette with `PaletteChips`, which arranges machine palettes by hue (`systemPalettes.ts`). `COLOR_SYSTEMS` stays in hardware order. Spread `color` when you replace its pixels, so `swatches` stays. Palette edits go through `palette.ts`, which renumbers the pixels and undoes as one step. `glyphText.ts` is the clipboard form of a glyph.

### Font loading pipeline

`fontLoad.ts` (`loadFontFile`) is the unified entry point for all format detection and parsing. It takes a filename + ArrayBuffer and returns `FontConversionData`. The web UI (`AppPane.tsx`) and CLI (`cli.ts`) both use it. `openLoadResult.ts` opens the result as a font. Format detection is by file extension, with magic-byte fallbacks for Amiga, BBC, and TTF SBIT formats.

**Openers** (`fntOpener.ts`, `comOpener.ts`) handle ambiguous extensions that map to multiple formats — they detect which actual format and dispatch to the right parser. The `.fnt` opener distinguishes Atari 8-bit / Atari ST GDOS / Windows FNT / DOS VFONT, and falls back to a headerless DOS EGA/VGA dump when GDOS rejects a file of exactly 256 glyphs. The `.com` opener lists its formats (PC Magazine TSR / EGA-VGA Kvitek / CP/M Plus) in the `COM_FORMATS` registry.

**Format routing** (`formatRouter.ts`) asks every format in a registry whether it accepts the bytes. One match opens. Several become a `choice` outcome in `openFile.ts`, which `FormatChoiceDialog` puts to the user; the CLI needs `--input-format <id>`. No match is an error naming the formats tried. To support another `.com` format, add an entry to `COM_FORMATS`. Its `accepts` must check the format's own markings, because there is no catch-all.

**Parsers** live in `src/fileFormats/` and return format-specific result types. Writers also live there. Each format pair is `fooParser.ts` / `fooWriter.ts`.

### Font saving pipeline

`fontSave.ts` (`saveFontFile`) takes a format extension + `FontConversionData` and returns bytes. The web UI (`Toolbar.tsx`) converts a `FontInstance` to `FontConversionData` via `fontToConversionData()` in `store.ts` before calling it.

Web-only exports (TTF, WOFF, variable fonts, PNG, source code) bypass `fontSave.ts` and are handled directly by their export modules.

### Glyph transforms (`glyphTransforms.ts`)

Pure functions (`flipXBytes`, `flipYBytes`, `invertBytes`, `rotateCWBytes`, `rotateCCWBytes`, `shiftUp`/`Down`/`Left`/`Right`, `centerHorizontalBytes`, `shearGlyphBytes`) that take bytes + dimensions and return new bytes. Wired through `undoHistory.ts` for undo/redo.

### Restyle Font (`createVariants.ts`)

The code calls the restyled copies variants. `renderVariant` draws a list of steps (`variantSteps.ts`) on each glyph with `glyphRaster.ts`, then settles cell size, spacing and palette once at the end. While drawing, a pixel's number stands for a color and the part that drew it (letter, outline or shadow), which gradients select by. Anti-aliasing runs every step on a 4× finer grid. Its strength only changes how `drawSmooth` turns that grid into opacity: below `EXACT` it adds contrast, above it edges fade into the pixels beside them. To add a step, extend `Step`, `STEP_LABELS`, `STEP_GROUPS`, `drawStep`, `marginFor`, `validStep` in `recipes.ts` and `StepFields` in `VariantPane.tsx`. Recipes are steps plus settings, saved under `ch8ter-recipes`. Recipe files have their own `app` marker, so that they can't be imported as an empty workspace. Workspace files hold the recipes too, and `addRecipes` merges either into the saved ones.

### Charsets / codepages (`charsets.ts`)

Each charset maps byte positions (0-255) to Unicode codepoints via an `overrides` record (positions not overridden use identity mapping). The `charset` signal tracks the active codepage. Charsets define a `range` (e.g. `[32, 127]`) that controls which glyph slots are shown/hidden, and an optional `colorSystem` for preview rendering.

### UI structure

Components live in `src/components/`, panes in `src/panes/`, dialogs in `src/dialogs/`.

- `AppPane.tsx` — Main app pane with file open/new, about dialog, format detection for `.gz`/`.com` multi-font
- `FontPane.tsx` — Glyph grid display for one font, keyboard navigation, selection
- `GlyphEditor.tsx` — Pixel editor for a single glyph, with `PaintColors.tsx` for the two button colors
- `PaletteDropdown.tsx` — Font window menu to choose, load and save palettes
- `PreviewPane.tsx` — Text preview with color system rendering
- `VariantPane.tsx` — Restyle Font window of one font. Its settings live in `font.variant`, which is null while it is closed, and are stored with the font
- `ContainerPane.tsx` — Multi-font container browser (FON, CPI, TAP, GEOS, TTF strikes, FOK palettes)
- `ArchivePane.tsx` — LHA/ZIP/RAR/ISO/PACK2 listing of the fonts that `findFonts` (`containers/archiveFonts.ts`) finds, by file name (`fileTypes.ts`) and through nested archives; double-click (or Enter on a selection) extracts and opens files via `fileOpener.ts`
- `LibraryPane.tsx` — Browser for a font library on the web. `library.ts` lists the libraries, loads and filters them, and opens their fonts. Each is one index file (`docs/library-index.md`), and the build of damieng.com generates ZX Origins'. Never commit that file or any ZX Origins font
- `BasePane.tsx` — Draggable/resizable window container shared by all panes
- `Toolbar.tsx` — Save/export dropdown, glyph transforms, source export

### Container formats (`src/containers/`)

LHA archive support for loading fonts from `.lha`/`.lzh` archives (common for Amiga fonts), plus `zip.ts` (stored/deflate via `DecompressionStream`, PKZIP 1.x shrink/implode via `zipLegacy.ts`) and `rar.ts` (node-unrar-js WASM, dynamically imported so it stays out of the main bundle). `iso.ts` reads CD and DVD images (ISO 9660, Joliet, Rock Ridge, also as raw sectors) through a `ByteSource`, so a dropped disc is read from its `File` as needed and never loaded whole. `pack2.ts` reads the packed files of OS/2's installer, which are known by content because they go by any name. `singleFile.ts` opens the file inside one that holds a single file. `archive.ts` puts all five behind one list-then-extract interface; the app opens an archive window (`archives` signal in `store.ts`, in memory only, not persisted) instead of a font.

### Persistence (`persistence.ts`)

Fonts and window layouts auto-save to localStorage. Write through `store()` and read lists through `restoreAll()`, which sets damaged items aside instead of losing the whole list.

Fonts and containers are the same in every open tab (`tabSync.ts`). Each has an id that all tabs share (`uniqueId`) and an `edited` time. Writing a list first merges in what other tabs saved, the latest edit wins, and `ch8ter-closed` remembers closed items so that no tab brings them back. Changes arrive through `storage` events, and `receiveFont` applies them to the open `FontInstance` as one undo step. To share a new font field, add it to `CONTENT` or `SAVED` in `tabSync.ts` as well as to `StoredFont`. Windows, zoom and selection belong to each tab, and the tab used last saves its layout. The active charset persists separately under `ch8ter-charset`.

## Key patterns

- **Format parser template**: Parse binary/text → return `{ fontData, glyphWidth, glyphHeight, startChar, meta?, glyphMeta?, baseline?, populated? }`. Parsers must normalize bitmap data to the internal MSBit-first packed row format.
- **Proportional fonts**: Indicated by `GlyphMeta.dwidth[0]` differing from `glyphWidth`. The `spacing` signal switches rendering mode.
- **`.gz` support**: `AppPane.openFontBuffer` strips `.gz`, decompresses via `DecompressionStream`, then re-dispatches — all formats get gz support automatically.
- **Web-only exports**: TTF (`ttfExport.ts`), WOFF (`woffExport.ts`), variable fonts (`ttfVarExport.ts`), PNG export, and source code export (`sourceExport.ts` — C, C#, Rust, TS, BASIC, Z80/6502/68000/x86 ASM) are only available in the web UI, not the CLI.
- **TSR COM parsing**: Uses a bundled x86 CPU emulator (`x86emu.ts`) to run the TSR and extract the installed font.

## Format documentation

`docs/formats/` contains detailed specifications for each supported format — consult these when implementing parsers/writers.
