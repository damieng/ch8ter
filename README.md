# Ch8ter

An online bitmap font editor for retro computing character sets. Draw glyphs pixel by pixel in one color or up to 255, turn a font into outlined, shadowed or gradient variants, preview text in the colors of classic machines, and work with over 40 file formats.

Try it now at https://damieng.github.io/ch8ter/

## Features

### Font management

- Open and edit multiple fonts simultaneously in floating, draggable windows
- Minimize any window to a desktop icon, or use **Workspace → Arrange Windows** to cascade or tile them
- New fonts from 1×1 up to 32×64 pixels, in one color or many. Larger fonts can be opened
- Auto-save to browser localStorage with dirty-state tracking, and a warning when the open fonts are too large to save
- Open several tabs side by side: fonts and containers stay in step as you edit, and each tab keeps its own windows
- If part of the saved work is damaged, the rest still opens. Ch8ter names what it couldn't open and keeps it aside
- Workspace export/import: save all open fonts, containers, previews, layout and saved recipes as one JSON file
- Warns before closing the browser with unsaved fonts
- Light and dark UI themes, and desktop backgrounds from the Amiga, Atari ST, Macintosh and Windows
- Browse the [ZX Origins](https://damieng.com/typography/zx-origins/) collection under **Open → ZX Origins**: search, filter by category and tags, preview your own text, and open any style, with its own letter widths if you like
- Open a font file from a web address with **Open → Web Address…**, if its site allows other pages to read its files
- Open a font from a link, with a preview to confirm before it is added: end the address with `#url=` and the address of a font file, or `#name=Foo.ch8&data=` and the file in Base64. A site has to allow other pages to read its files for `#url=` to work
- Monospace and proportional spacing modes

### File formats

Auto-detected on load. ✓ = supported, ✗ = not supported.

| Format | Extension | Load | Save | Notes |
|--------|-----------|:----:|:----:|-------|
| Acorn Draw | `.draw` | ✓ | ✓ | |
| Amiga hunk | _(any)_ → `.lha` | ✓ | ✓ | Save = LHA archive with `.font` index + hunk font. Color fonts keep up to 255 colors, saved with 4 bits per channel and no transparency |
| Amstrad CPC | `.bas`, `.dsk` | ✓ | ✓ | Locomotive BASIC SYMBOL definitions, standalone or on a CPC DATA disk |
| AngelCode BMFont | `.fnt` + `.png` / `.tga` | ✓ | ✓ | Loads text and binary descriptors; saves text + PNG. Drop descriptor and pages together. Color pages open as color fonts, and pages with glyphs in separate channels are read too |
| Atari 8-bit | `.fnt` | ✓ | ✓ | |
| Atari ST GDOS | `.fnt` | ✓ | ✓ | Source auto-detected |
| Atari ST screen font | `.fnt` | ✓ | ✗ | 8×16 DEGAS fonts and system font replacements |
| BBC Micro | `.bbc` | ✓ | ✓ | Also detected by magic bytes |
| BBC Micro DFS | `.ssd` | ✓ | ✓ | VDU 23 fonts on a single-sided disk |
| C64 GEOS | `.cvt` | ✓ | ✓ | One point size per VLIR record; opens as container. Also opens without the extension, and geoPublish mega fonts |
| Raw Bitmap | `.bin` | ✓ | ✓ | Headerless packed glyphs, configurable dimensions |
| ZX Spectrum Bitmap | `.ch8` | ✓ | ✓ | Saving requires 8×8 glyphs |
| Commodore 64 | `.64c` | ✓ | ✓ | Mixed case or uppercase/graphics, with a two-byte load address. A 4 KB file opens as a character ROM |
| C64 Character ROM | `.bin`, `.rom` | ✓ | ✓ | Both character banks in a 4 KB image |
| MSX International | `.fnt`, `.msx`, `.alf` | ✓ | ✓ | 256 8×8 characters, 2 KB. With or without a BSAVE header, as in Graphos III `.alf` files |
| Amstrad CP/M Plus / EGA/VGA | `.com` | ✓ | ✓ | Auto-detected. If a file fits several formats the editor asks which to use, and the CLI takes `--input-format`. The CP/M loader supports CPC, PCW, PcW16 and Spectrum +3 |
| Font Mania | `.com` | ✓ | ✗ | DOS loader programs written by REXXCOM Font Mania |
| VFONT / Courier Font | `.com` | ✓ | ✗ | clySmic VGAFONT 4.04 and VFONT 4.36, and COURDOS. Opens every font in the program |
| HP 100LX/200LX | `.com` | ✓ | ✗ | Font loaders made by FCL. Only the characters the font changes are present |
| DOS codepage | `.cpi`, `.cpx` | ✓ | ✓ | FONT, FONT.NT and DRFONT variants; opens as container |
| DOS EGA/VGA font | `.fnt`, `.f06`–`.f32` | ✓ | ✗ | Headerless 256-glyph dumps and VFONT/LETTERS files |
| Linux PSF | `.psf`, `.psfu` | ✓ | ✓ | PSF1 and PSF2; unicode map support |
| PalmOS | `.pdb` | ✓ | ✓ | Proportional spacing |
| [Palm OS Fonts4OS5](docs/formats/Fonts4OS5.md) | `.prc` | ✓ | ✓ | Browse 72 and 144 dpi styles. Save the complete package or a single bitmap. |
| Aseprite tile sheet | `.ase`, `.aseprite` | ✓ | ✗ | First frame, in color, with visible layers and tilemaps flattened. Uses the PNG import window |
| [Game Boy tiles](docs/formats/Tiles.md) | `.2bpp`, `.gb`, `.gbc` | ✓ | ✓ | Up to 3 colors besides the background, and glyphs of one or more 8×8 tiles. Saves `.2bpp` |
| [NES tiles](docs/formats/Tiles.md) | `.chr`, `.nes` | ✓ | ✓ | As Game Boy tiles. Finds the tiles in a ROM. Saves `.chr` |
| PNG tile sheet | `.png` | ✓ | ✗ | Auto-detection of scale, gaps, borders |
| TTF/OTF embedded bitmaps | `.ttf`, `.otf` | ✓ | ✗ | EBLC/EBDT/EBSC strikes; opens as container |
| OpenType outlines | `.ttf`, `.otf` | ✗ | ✓ | TrueType, PostScript CFF and CFF2, including variable TrueType and CFF2 |
| WOFF | `.woff` | ✗ | ✓ | Static or variable TrueType outlines |
| Unified Font Object | `.ufoz` | ✗ | ✓ | Editable UFO 3 package with static outlines |
| Glyphs 3 | `.glyphs` | ✗ | ✓ | Editable outlines in a single file with one Regular master |
| Windows FNT | `.fnt` | ✓ | ✓ | v1/v2/v3 load; v2/v3 save |
| Windows FON | `.fon` | ✓ | ✓ | NE container; opens as container |
| [OS/2 FON](docs/formats/OS2-FNT.md) | `.fon` | ✓ | ✓ | 16-bit and 32-bit libraries; opens as container |
| X11 BDF | `.bdf` | ✓ | ✓ | Preserves metrics, proportional spacing, charset. Reads and writes grayscale at 2, 4 and 8 bits per pixel |
| X11 PCF | `.pcf` | ✓ | ✓ | Preserves metrics, proportional spacing, charset |
| Yaff | `.yaff` | ✓ | ✓ | Keeps advance widths and the baseline. Reads and writes grayscale at 4, 16 and 256 levels |
| ZX Spectrum FZX | `.fzx` | ✓ | ✓ | Proportional spacing |
| [ZX Spectrum Next FoaK](docs/formats/FOK.md) | `.fok` | ✓ | ✓ | 128 8×8 characters in up to 15 colors, with one or more palettes. Several palettes open as a container |
| ZX Spectrum +3 / DISCiPLE / +D | `.dsk`, `.mgt` | ✓ | ✓ | Font-sized CODE files on disk |
| ZX Spectrum TAP | `.tap` | ✓ | ✓ | Font-sized CODE blocks; opens as container |
| Gzip-compressed | `.gz` | ✓ | ✗ | Transparent decompression of any format |
| Archives | `.lha` `.lzh` `.zip` `.rar` | ✓ | ✗ | Opens a window listing the fonts inside, including those in archives within it; double-click one to open it (web UI only) |
| [CD and DVD images](docs/containers/iso.md) | `.iso`, raw `.bin` | ✓ | ✗ | ISO 9660 with Joliet or Rock Ridge names. Opens like an archive, without loading the whole disc (web UI only) |
| [OS/2 packed files](docs/containers/pack2.md) | any | ✓ | ✗ | PACK2 files from the OS/2 install disks. One with several files inside opens like an archive (web UI only) |
| Windows compressed files | `.fo_` | ✓ | ✗ | Files from Windows 3.x install disks, made with COMPRESS.EXE (web UI only) |

**Save Container As** (the download icon above a collection) saves every listed font in one file. The menu puts the source format first when available. Depending on the collection, you can choose Windows FON, OS/2 FON, DOS CPI, Fonts4OS5 PRC, GEOS CVT, Spectrum TAP, FoaK or a disk image. Opening a row makes an independent copy. Edits to that copy stay in its font window.

For an unchanged Fonts4OS5 collection, downloading a PRC preserves the original file, including grayscale resources. Use the original PRC when opening a collection for the first time in this version. Older workspace snapshots only contain the monochrome bitmaps.

**Save As** repeats the open font's format at the top when a matching save option is available. Formats with a fixed set of characters, such as Atari 8-bit, leave out the glyphs they have no place for. The font then stays marked as unsaved.

**Save As → Image** offers **Raw Bitmap** (`.bin`) for any glyph size, **PNG...** for a configurable tile sheet and **BMFont** for an AngelCode descriptor (`.fnt`) and its texture atlas (`.png`). For 8×8 glyphs, **Save As → ZX Spectrum** also offers **ZX Spectrum Bitmap** (`.ch8`).

**Save As → Nintendo** saves **Game Boy Tiles** and **NES Tiles**. They store which of 3 colors each pixel uses, but not the colors, so a font reopens in shades of the text color. To read tiles from any other file, rename it to `.bin` and choose the pixel format in the import window.

For 8×8 glyphs, **Save As → ZX Spectrum** offers **ZX Spectrum Next FoaK**. Colors change to the nearest of the 512 the Next can show. To see them as you draw, choose **ZX Spectrum Next** in the **Palette** menu. A file with several palettes lists the font once for each. Saving any of them also writes the other palettes, unless you have changed that font to another machine's palette.

**Save As → Text → Source Code...** opens the source code dialog for C, C#, Rust, TypeScript, BASIC and assembly.

**Save As → Outline** traces the bitmap edges for static TrueType and PostScript fonts. Choose **PostScript (CFF)** or **PostScript (CFF2)** for an `.otf` file. Variable TrueType, Variable PostScript and Variable WOFF let you adjust **Roundness** and **Pixel Size** in applications that support variable fonts. Color fonts keep their colors in TrueType, both PostScript formats and WOFF (OpenType COLR), and apps without color font support show the plain shapes. **OpenType SVG for Adobe**, offered for color fonts, writes a larger PostScript CFF `.otf` that also holds the colors as SVG drawings, for apps such as Photoshop and InDesign. UFO and Glyphs files keep the colors as editable layers.

Variable fonts are saved without color. All options use the font's character mapping, baseline and spacing mode. Keep a bitmap copy for further editing in Ch8ter.

### Glyph editing

- **Tools → Fill Special...** starts with the font’s current charset and selects empty slots. Choose a system to preview its special characters at their native slot numbers. Use **All**, **Missing**, **Invert**, or **None** in the **Select** row, or toggle individual glyphs. An asterisk marks existing artwork. The preview flags selected slots that overlap letters or digits. Original 8×8 glyphs are centered in larger cells and reduced only in dimensions smaller than eight pixels. Undo restores the whole fill in one step.
- The built-in tables cover ZX Spectrum, SAM Coupé, BBC Micro, Atari 8-bit, both C64 banks, CoCo 3, MSX International, Amstrad CPC and Amstrad CP/M Plus. The [Atari](https://github.com/robhagemans/hoard-of-bitfonts/blob/master/atari/8-bit/atari-classic.yaff) and [SAM](https://github.com/robhagemans/hoard-of-bitfonts/blob/master/sinclair/sam_coupe.draw) patterns are based on the Hoard of Bitfonts references.

- Interactive pixel editor opens on glyph click and follows the selection. Double-click a glyph to open another editor and leave the first on its glyph
- Drawing tools: pencil, line, rectangle, ellipse and flood fill (Shift fills shapes)
- Paint in color: choose **Color** when creating a font, or **Color** in **Tools → Restyle Font...** to open a color copy of a one-color font. Its shapes stay in the text color until you paint them. **Mono** there opens a one-color copy of a color font. The two swatches in the pixel editor's toolbar are the colors of the left and right mouse buttons, and the arrows between them swap the two. The right button erases until you give it a color
- Open a swatch to choose one of the font's colors, with those you drew with last first, or mix any other with lightness, chroma, hue and opacity ([OKLCH](https://developer.mozilla.org/en-US/docs/Web/CSS/color_value/oklch)) sliders. A new color joins the palette when you first draw with it. The eyedropper beside the colors takes the color of the next pixel you click in any pixel editor, and Ctrl+click or Alt+click (Option+click on a Mac) picks one for that mouse button. Picking a transparent pixel makes the button erase
- Choose a palette to draw from in the font window's **Palette** menu, which color fonts have: any color, or those of a machine such as the Commodore 64 or ZX Spectrum. Colors the font has already change to the nearest in it, as one undo step, and the color swatches offer the rest. Machine colors are arranged with the grays first, then by hue from dark to light, and large palettes show a column for each hue. A palette from a file keeps its own order. Colors only join the font when you draw with them. The magnet in a swatch changes a color you mixed to the nearest one. The ZX Spectrum Next has 512 colors, too many to list, so with its palette the sliders snap to the nearest one as you move them. A font holds up to 255 colors
- **Load Palette...** in the same menu opens GIMP (`.gpl`), JASC and Windows (`.pal`), Photoshop (`.act`), Lospec (`.hex`) and Paint.NET (`.txt`) palettes, and the bare `.pal` files that console emulators use. **Save Palette** writes `.gpl`, `.pal` or `.hex`. These files don't keep opacity
- Starting on a pixel that already has the button's color erases it. The checkered swatch erases, and so does holding Ctrl+Shift (Command+Shift on a Mac) with either button and any tool. Fill replaces one connected color
- Adjustable zoom on both the pixel editor and the character grid
- Per-glyph transforms: flip horizontal/vertical, rotate CW/CCW, invert, shift in all directions, center horizontally
- Multi-select glyphs with click, Shift+click range, Ctrl+click (Command+click on a Mac) toggle
- Quick select by category: all, numbers, uppercase, lowercase, symbols, invert selection
- **Filter** hides empty glyphs, those outside the character set, or both
- Batch transforms on entire selections
- Clipboard support: copy/paste/cut glyph data as ASCII art. A color glyph lists its colors below the art. Pasting it into another font uses that font's nearest colors, and pasting a mono glyph into a color font uses the current color
- Undo/redo with up to 100 steps per font (Ctrl+Z / Ctrl+Y, or ⌘Z / ⇧⌘Z on a Mac) plus a browsable undo history
- Metric guidelines in the editor: baseline, ascender, cap height, x-height, numeric height, descender. Set them by hand or detect them from the glyphs
- View and edit the properties of a font and its glyphs, such as names and the original metrics
- Compare any two open fonts glyph-by-glyph with difference highlighting
- **Tools → Combine Fonts...** stacks open fonts, or offset copies of one font, into a new color font. Give each font a color or let it use the preview's text color. **Save As** marks the formats that keep color. The rest save the glyph shapes alone, and leave the font marked as unsaved.
- **Tools → Split Font...** opens each color you choose from a color font as its own one-color font, with the same metrics. The original stays open. Saving one of them to a font file writes just that color's shape, for apps that stack mono fonts in layers.

### Font-wide transforms

- **Tools → Restyle Font...** opens a window beside the font to make changed copies of it, with a live preview that follows your edits. **Create Copy** closes it and leaves the new font in front. Until then it returns with its settings when you reload. Add steps, which are drawn in order, and drag to reorder them:
  - **Weight** thickens strokes across and up by the pixels you choose, or thins them without erasing any
  - **Slant** leans to either side by an adjustable angle
  - **Drip** hangs drips of uneven length from the bottom of every letter, in its color or one of their own. Move **Pattern** to change where they are
  - **Outline** traces the shape so far, around it or in place of it
  - **Drop Shadow** falls to where you drag the pad, up to 8 pixels away, as a copy, solid up to the shape, or a block that also falls straight across and straight down
  - **Color Fill** gives the letter, its outline or its shadow one color
  - **Gradient Fill** colors the letter, its outline or its shadow with 2 to 8 colors in up to 16 bands. Drag the colors along the bar, click one to change its color, position and opacity, or click between them to add another. Turn the dial to run it in any direction. It lines up over the height of capital letters, or can **Fit each glyph**. **Dither** mixes neighboring bands in a 2 × 2 or 4 × 4 pattern, for more shades from few colors
  - **Inner Highlight** and **Inner Shadow** lay light or shade over the edges inside the letter. Drag the pad to the side and depth you want, or go all the way round like classic toolbar icons. Use both for a bevel
  - **Shine** puts a small spot of light in each corner that faces the light, such as the top left. Set how far in it sits, its size, and how much it glows onto the pixels beside it
  - **Opacity** makes the color of a fill, an outline, a shadow or each color of a gradient translucent, so that a gradient can fade out. At 0% nothing is drawn. Translucent parts show the page behind the text, and don’t blend with the rest of the letter
- Settings for the whole copy are under **Spacing** and **Colors** above the preview, which fills its space with the letters of the font:
  - **Spacing** can stay, become proportional, or become monospace at a chosen width, aligned left, center or right. **Monospace** also places every glyph again in a font that already is, which makes room for a shadow
  - **Expand as necessary** makes the cell wide and tall enough for every changed glyph. Without it a monospace cell keeps its size and cuts off what doesn’t fit
  - **Colors** are chosen by what the steps need, or set to **Mono** or **Color**. **Anti-alias** smooths slopes and strokes with translucent shades, from crisp at 10% to soft at 100%, and allows weight in quarter pixels. Above 50% straight edges soften a little too. Shades of the text color save as 4 bit grayscale BDF and YAFF
- **Recipes** keep the steps and settings in the browser to use on other fonts, and name the copy. Arcade Title, Racer, Fighter, Chrome, Starship, Steel, Blue Steel, Goblin, Neon Sign, Inkwell, Comic Book, Ember, Bubblegum, Slime, Candy Cane, Frost and Sunset are built in. The menu shows “Az” from the font as every recipe draws it, and the preview shows the one you point at. Yours come after the built-in ones. The last 8 you created a variant with that aren't saved are below them. The disk icon beside the menu has the commands for them. After changing one of yours, save over it there, or save it as another. **New Recipe** clears the steps and settings. Ctrl+Z (⌘Z on a Mac) brings back a recipe you just deleted, and the undo history of the font lists it. **Export Recipes** saves one or all of yours as a file to share, and **Import Recipes...** adds those in a recipe or workspace file. It never replaces one you have: a different recipe of the same name gets a number
- Resize all glyphs with configurable anchor (top/center/bottom, left/center/right)
- Copy uppercase to lowercase, or lowercase to uppercase

### Proportional spacing

- Per-glyph advance widths loaded from BDF, PCF, YAFF, FZX, Palm OS, Amiga, GEOS, BMFont, Windows and Atari ST GDOS fonts, and from bitmaps in TrueType fonts
- Drag the green advance-width guide in the glyph editor to adjust a character's width. The character grid shows the same line
- Set or offset advances for the whole selection in one undoable step
- Unicode fixed-width ranges (box drawing, block elements, etc.) always render at full cell width
- Proportional and monospace preview rendering

### Text preview

- Live text preview windows with custom or sample text
- Automatic proportional or monospace rendering based on font spacing mode
- Export the current preview as a PNG image
- Built-in sample texts: pangrams, character sets, text adventures and game screens, code (BASIC, C, Pascal, Z80 and 6502 assembly), literature excerpts, and pages that cover accents, symbols, box drawing and Greek
- Adjustable zoom and line height
- Text selection and cursor with click, drag, double-click word select, triple-click select all

### Character sets & color palettes

**Character sets**:

- **Computers**: Amiga, Amstrad CPC, Amstrad CP/M Plus, Atari 8-bit, Atari ST, BBC Micro, Commodore 64 (mixed case and uppercase/graphics), Mac OS Roman, MSX International, PalmOS 3.3, SAM Coupé, Tandy CoCo 3, Wang (WISCII), ZX Spectrum
- **DOS**: CP437, CP848, CP849, CP850, CP852, CP860, CP863, CP865, CP866, CP1125, CP1131, CP3012
- **Windows**: 1250 to 1258
- **Standards**: ASCII, ISO 8859-1 to 8859-10 and 8859-13 to 8859-16

Changing a font's character set moves its glyphs to match, so that each character keeps its shape.

**Color palettes**: Acorn BBC Micro, Amstrad CPC, Apple II, Atari 8-bit, Commodore 64, Commodore Plus/4, Commodore VIC-20, MSX (TMS9918), Nintendo NES, SEGA Master System, SAM Coupé, Sinclair QL, Tandy CoCo 3, ZX Spectrum, Custom. Fonts can also be drawn from the 512 colors of the ZX Spectrum Next

### PNG import & export

Aseprite sprites open in the same window as PNG sheets. The import keeps the sprite's palette order and color names, and takes the glyph size from the sprite's grid if you changed it from 16×16 and it fits the canvas. Every layer must use the Normal blend mode.

Use **Presets → Save Preset...** in either PNG dialog to name the current settings. Choose a saved name to restore it, save under the same name to replace it, or use **Delete Preset**. Presets are shared by both dialogs in this browser.

Gaps and borders use PNG pixels at every scale. Import takes glyph dimensions from the preset and calculates the grid from the image. Export uses the open font's glyph dimensions and the saved column count. Presets also remember export colors and transparency, plus the import codepage and optional mapping text. Preview zoom stays independent.

**Import**: auto-detection of glyph dimensions, scale factor, gap and border sizes with live grid overlay preview; optional "map to text" field to assign cells to specific characters (screenshot → font)

For multicolor sheets, use **Color** to isolate one exact RGB color as ink. The preview shows the resulting monochrome glyphs. **Pick** samples the original image at any zoom, including colors beyond the first 256 listed. Use **Auto** to return to automatic detection.

Choose **Color → All Colors** to import a color font. This is selected for you when the sheet has more than one ink color, unless the extra colors are only smoothed edges. Every pixel that is not the background keeps its exact color and transparency. **Background** shows the color treated as empty and lets you correct it. A font holds up to 255 colors, and busier sheets are reduced to fit. Presets remember these choices, and fall back to Auto when the new sheet lacks the chosen color.

**Export**: configurable scale, column count, gap/border sizes, foreground/background colors, transparent background, division and border colors. Color fonts keep their colors, in palette order, and start with a transparent background

### Keyboard shortcuts

The app shows the keys of the platform it runs on.

| Windows and Linux | Mac | Action |
|-----|-----|--------|
| Ctrl+A | ⌘A | Select all glyphs |
| Ctrl+Z | ⌘Z | Undo |
| Ctrl+Y or Ctrl+Shift+Z | ⇧⌘Z | Redo |
| Ctrl+C | ⌘C | Copy glyph as ASCII art |
| Ctrl+V | ⌘V | Paste glyph from ASCII art |
| Ctrl+X | ⌘X | Cut glyph |
| Ctrl+Arrow | ⌘ Arrow | Navigate between glyphs in the grid |
| Arrow keys | Arrow keys | Shift active glyph pixels in that direction |
| Delete | ⌫ | Delete the selected glyphs |
| Ctrl+Click or Alt+Click | ⌥ Click | Pick a color for that mouse button from a color font in the pixel editor |
| Right button | Right button or ⌃ Click | Draw with the right button's color in the pixel editor |
| Ctrl+Shift+Drag | ⇧⌘ Drag | Erase in the pixel editor |
| Any character | Any character | Jump to that glyph in the grid |

## CLI

Batch convert fonts from the command line:

```sh
ch8ter convert <input-file> <format> [output-file] [options]
```

Output formats include `bin`, `ch8`, `bdf`, `psf`, `psf1`, `yaff`, `draw`, `fzx`, `gdos`, `windows`, `pcf`, `pdb`, `prc`, `atari8`, `amiga`, `ega`, `bbc`, `cpm`, `cpi`, `fon`, `geos`, `64c`, `tap`, `ssd`, `dsk`, `mgt`, `cpcdsk`, `bas`, `gb`, `nes` and `fok`.

Options include `--width`, `--height`, `--start-char`, `--name`, `--baseline`, `--prc-font`, `--disk-font`, `--input-format` and `--c64-bank`.

Input format is auto-detected. Gzip-compressed inputs (`.gz`) are decompressed transparently.

### Commodore 64 and MSX

These formats require 8×8 glyphs. Conversions map characters by their Unicode equivalents and leave missing symbols blank. No template files are needed.

| CLI format | Default filename | Contents |
|---|---|---|
| `c64upper` | `name.upper.64c` | Uppercase and graphics |
| `c64mixed` | `name.both.64c` | Uppercase and lowercase |
| `c64rom` | `name-c64.bin` | Both banks, uppercase/graphics first for new ROMs |
| `msx` | `name-msx.fnt` | MSX International |
| `msx-bsave` | `name.alf` | MSX International with a BSAVE header |

The editor opens a C64 ROM as a two-bank container. Saving the ROM includes edits from both open banks and preserves the original bank order. Ch8ter generates missing reverse-video characters and keeps custom reverse slots in native fonts. For plain `.64c` files the default is mixed case. Use `.upper.64c` or `--input-format c64upper` for uppercase/graphics.

For a ROM with custom graphics in the reverse slots, use `.rom`, `-c64.bin` or `--input-format c64rom`. Use `--input-format bin` to force raw input. The CLI selects uppercase/graphics by default, or mixed case for `c64mixed` output. Use `--c64-bank upper` or `--c64-bank mixed` to choose explicitly.

An MSX font opened with a BSAVE header saves with the same header by default. Its start and run addresses are the `BSAVE_START` and `BSAVE_RUN` font properties. **Save As → MSX** offers both kinds. A font that never had a header gets the addresses Graphos III uses, `&H9200` for both.

For an unmarked 2 KB bitmap with a `.fnt` extension, the editor offers DOS and MSX. The CLI defaults to DOS. Use `--input-format msx` or name the file `name-msx.fnt` or `name.msx` to select MSX directly.

```sh
pnpm convert sample.ch8 c64rom
pnpm convert sample-c64.bin c64mixed
pnpm convert sample-c64.bin bdf capitals.bdf --c64-bank upper
pnpm convert sample.ch8 msx
pnpm convert original.fnt bdf --input-format msx
```

### Outline fonts

| Outlines | Static | Variable |
|---|---|---|
| TrueType (.ttf) | `ttf` | `variable-ttf` |
| PostScript CFF (.otf) | `otf` or `cff` | — |
| PostScript CFF2 (.otf) | `cff2` | `variable-cff2` |
| PostScript CFF with SVG color (.otf) | `otf-svg` | — |
| WOFF (.woff) | `woff` | `variable-woff` |
| UFO 3 (.ufoz) | `ufo` or `ufoz` | — |
| Glyphs 3 (.glyphs) | `glyphs` | — |

**Save As → Outline → UFO** downloads a [UFO 3 ZIP](https://unifiedfontobject.org/versions/ufo3/) with one editable layer. Open the `.ufoz` in a compatible font editor, or unzip it and open the enclosed `.ufo` folder. The CLI produces the same package. In a color font, each color of a glyph is a glyph of its own, such as `A.color0`, and the font holds the palette and stacking order that ufo2ft and fontmake use to build a color font.

**Save As → Outline → Glyphs 3** downloads a single [Glyphs 3 source file](https://github.com/schriftgestalt/GlyphsSDK/blob/Glyphs3/GlyphsFileFormat/GlyphsFileFormatv3.md) with one Regular master. Open the `.glyphs` file in Glyphs to edit the traced outlines, names, Unicode assignments and spacing. Color fonts add a color palette and a palette layer for each color of a glyph, above the plain master layer. Glyphs layers can't make the text color translucent, so the shades of a smoothed font become fixed colors.

Without an explicit output path, static CFF2 adds `-cff2`, SVG color adds `-svg` and variable fonts add `-variable` before the extension.

```sh
pnpm convert sample.bdf otf
pnpm convert sample.bdf cff2
pnpm convert sample.bdf variable-cff2
pnpm convert sample.bdf ufo
pnpm convert sample.bdf glyphs
```

### Palm OS Fonts4OS5

For Fonts4OS5 packages, `--prc-font N` selects a bitmap starting at 1. The CLI orders styles by Standard, Bold, Large and Large Bold, then by increasing density within each style. It defaults to the first available bitmap. CLI export as `prc` (alias `fonts4os5`) creates a package containing only the selected 1-bit bitmap. Grayscale antialiasing data is omitted.

```sh
pnpm convert collection.prc bdf second.bdf --prc-font 2
pnpm convert myfont.bdf prc myfont.prc
```

### Disk images and CPC BASIC

Open a disk in the editor to browse its fonts. The CLI picks the largest matching font by default. Pass `--disk-font 2` to select the second font in directory order. CLI and individual font exports create a fresh disk with one 8×8 font. Container exports write one file per listed font to a fresh disk.

```sh
pnpm convert sample.ch8 ssd      bbc.ssd
pnpm convert sample.ch8 dsk      plus3.dsk
pnpm convert sample.ch8 mgt      plusd.mgt
pnpm convert sample.ch8 cpcdsk   amstrad.dsk
pnpm convert sample.ch8 bas      amstrad.bas
pnpm convert collection.dsk bdf second.bdf --disk-font 2
```

Both DSK variants use the same extension. The reader detects the platform from the disk layout. See [disk formats and loading conventions](docs/formats/Font-Disks.md).

## Getting Started

```sh
pnpm install
pnpm dev
```

The development server runs at http://localhost:4817. Use `pnpm test` to run the tests and `pnpm build` to make a production build.

## Tech Stack

Vite + Preact + @preact/signals + TypeScript + Tailwind CSS + Lucide icons

Claude Code was used extensively in the creation of this tool.

## License

MIT
