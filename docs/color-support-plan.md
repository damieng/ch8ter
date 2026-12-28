# Color font support: research and plan

Status: 26 December 2026. Phases 1 to 4, OpenType SVG export, Aseprite import, grayscale BDF and YAFF, Game Boy and NES tiles, ZX Spectrum Next FOK files, and color in Glyphs and UFO files are built. Multiple palettes and a palette editor were built and then removed to keep the app simple.

## Summary

- **Indexed color, not RGB.** Up to 255 colors plus transparent, stored as one index per pixel.
- **Alpha belongs to palette entries.** Each entry is RGBA. There is no separate per-pixel alpha channel.
- **Color TrueType is real and we can export it.** Use COLR version 0 with CPAL, and version 1 only for translucent text color. All current major browsers support it, and it is an indexed format, so it matches our model exactly.
- **Keep today's 1-bit `fontData` and add color beside it.** Every existing writer, metric and mono feature keeps working, and sees the glyph's silhouette.
- **Combining two mono fonts is the first way to make a color font.** Splitting a color font back into mono fonts is the reverse, and is still needed for apps that ignore COLR.

## What is out there

### Color in OpenType

| Format | Holds | Chrome and Edge | Firefox | Safari | Fit for pixel fonts |
|---|---|---|---|---|---|
| **COLR v0 + CPAL** | Stacked outlines, one palette color each | 71+ | 32+ | 11+, except 17.0 and 17.1 | Exact match |
| COLR v1 | Adds gradients, transforms and blending | 98+ | 107+ | No | Only for translucent text color |
| SVG table | An SVG document per glyph | No | Yes | Yes | Useful for Adobe apps |
| sbix | PNG images per size | Yes | No | Not checked | Fixed sizes only |
| CBDT/CBLC | PNG or BGRA images per size | Yes | No | Not checked | Fixed sizes only |

Can I Use puts global support at 97.4% for COLR v0 and 81.1% for v1. The SVG, sbix and CBDT results for Chrome, Edge and Firefox come from asking Edge 158 and Firefox 162 on this machine through `CSS.supports('font-tech(...)')`. Safari's SVG entry comes from FontCreator's documentation.

Other facts that affect the design:

- CPAL colors are sRGB with 8-bit alpha, and a font can hold several palettes.
- COLR reserves palette index `0xFFFF` for "the current text color". A glyph can mix fixed colors with one that follows CSS `color`.
- CSS `font-palette` and `@font-palette-values` let a page switch or override palettes (Chrome 101, Firefox 107, Safari 15.4).
- Apps without COLR support draw the base glyph in one color. We should make that base glyph the full silhouette.
- In COLR v0, every layer glyph must have the same advance width as its base glyph.

App support is less even than browser support:

| App | What the sources say |
|---|---|
| Windows (DirectWrite) | Supports all four families since Windows 10 1607, but each app has to opt in |
| Illustrator | Documents both SVG and COLR fonts |
| Photoshop, InDesign | Document SVG fonts. Sources conflict on COLR, so assume it does not work |
| Unity | Current docs recommend COLR v0 and say v1 is unsupported |
| Godot | Has a setting for tinting color glyphs. One developer reports that COLR works |

### Color bitmap formats

| Format | Color model | In ch8ter today |
|---|---|---|
| Amiga ColorFont | 1 to 8 bitplanes, 12-bit RGB palette, one entry that follows the pen color | Read and written in color (phase 4) |
| BMFont | RGBA texture pages, optionally one glyph per channel | Read and written in color, with channel-packed pages read as mono (phases 2 and 4) |
| PNG sheets | Indexed or RGBA | Read and written in color, up to 255 colors |
| Aseprite | Indexed, grayscale or RGBA, with palette and layers | First frame read in color, layers flattened |
| BDF and YAFF grayscale | 2, 4, 16 or 256 levels | Read and written |
| Game Boy and NES tiles | 2 bits per pixel, with no colors stored | Read and written, with values 1 to 3 as shades of the text color |
| ZX Spectrum Next FOK | 4 bits per pixel, with one or more palettes of 9-bit RGB | Read and written, with each palette opening as a font of its own |
| Windows FNT v3 | Flags exist, but color fonts are very rare | Not supported |
| Playdate `.fnt` | 1-bit black and white PNG sheet | Not supported |

The older formats are nearly all indexed, and none of them holds more than 256 colors.

### Comparable tools

- **Bits'n'Picas** opens Amiga fonts but documents them as black and white only. It does not support COLR.
- **Pixel Font Converter** writes color fonts as SVG, which its author notes do not work in Chromium.
- **monobit** converts Amiga color fonts and color BMFont files, so its output is useful for checking ours.
- **FontLab, Glyphs, FontCreator and Colr Pak** handle COLR well, but they are outline editors.

I found no pixel editor that goes from painting to COLR, though this was not an exhaustive search.

## Test: do pixel fonts survive COLR?

I built five small COLR v0 fonts outside the repo and drew them in Edge 158 (the same engine as Chrome) and Firefox 162. The glyph was a solid 8×8 block made of three colors, so any see-through pixel inside it is a seam.

| Layer construction | Size is a multiple of 8 px | Size is not a multiple of 8 px |
|---|---|---|
| Each color cut out exactly, edges touching | No seams | Seams in 7% to 44% of interior pixels |
| Each color also extends under the colors above it | No seams | **No seams** |

Three design rules follow:

1. **Stack opaque colors.** The bottom layer is the whole silhouette, and each later layer covers only the remaining colors.
2. **Cut out translucent colors.** When stacked, a 50% blue picked up the green underneath it. Cut out, it rendered correctly.
3. **Index `0xFFFF` works.** Those pixels followed the canvas text color in both browsers.

Safari was not available to test. It needs a check on a real device before release.

## Design

### Data model

```ts
interface PaletteColor {
  rgba: number          // 0xRRGGBBAA
  name?: string
  text?: boolean        // drawn in the text color, at the opacity of rgba
}

interface FontColor {
  pixels: Uint8Array    // one byte per pixel, 0 = transparent
  palette: PaletteColor[]   // entry 0 is always transparent
  swatches?: Swatches       // name and colors of the palette chosen to draw from
}

// FontInstance:       color: Signal<FontColor | null>
// FontConversionData: color?: FontColor
```

`fontData` stays as it is: 1-bit, and set wherever there is ink. `color` is `null` for a mono font.

**`fontData` decides where there is ink, and `color` only decides what color it is.** If a pixel has ink but index 0, it draws as entry 1. If it has an index but no ink, it is transparent. A missed code path can then lose a color, but it cannot corrupt a glyph.

Alternatives considered:

| Option | Why not |
|---|---|
| Replace `fontData` with 8-bit pixels | Changes 80 or so files, including every writer |
| One 1-bit layer per color | Every paint must clear the other layers, and 16 colors means 16 buffers |
| RGBA pixels | Cannot map to COLR, Amiga or a retro palette without reducing colors first |

Following the text color is worth having from the start. COLR, Amiga (`ctf_FgColor`) and our own preview foreground all use the same idea. It was one entry per font at first. Any entry can follow it now, because smoothed fonts need the text color at several opacities.

### Code that must keep both buffers in step

| Area | Change |
|---|---|
| `fontOps.ts` | `setPixel` takes an index. Resize, dirty check and saved snapshot include color |
| `undoHistory.ts` | Snapshots, rotation buffers, paste, copy range, clear and delete include color |
| `glyphTransforms.ts` | See below |
| `store.ts` | `remapFontForCharset` moves color with the glyph |
| `fillSpecial.ts` | New glyphs use the current color |
| `createVariants.ts` | Built: added pixels copy the neighbor's color |
| `persistence.ts` | Optional color fields on fonts and containers, packed to 1, 2, 4 or 8 bits |
| `drawGlyph.ts` | One color-aware draw function for all its callers |

**Transforms need a small refactor.** Center and oblique work from the bounds of the whole glyph, so running them once per color would pull the colors apart. Each transform should instead return a map of which source pixel each output pixel came from. One helper then applies that map to both buffers. Invert is the exception: it fills with the current color.

**Storage stays compatible.** Workspace files keep `version: 1` with the new fields optional. An older build then opens a color font as its silhouette instead of rejecting the file. A 256-glyph 8×8 font grows from about 3 KB to about 14 KB of browser storage at 16 colors.

### Combining and splitting

**Combine Fonts…** makes a new font and leaves the originals alone:

- Pick two or more open fonts, then give each a color, a stacking order and an x/y offset.
- Match glyphs by Unicode character, not slot number, so fonts with different codepages line up.
- Align on the baseline and grow the cell to fit everything.
- Take advance widths from the base font, or use the widest.

**Create Variant…** (built) opens a copy of the other kind with its **Color** and **Mono** choices, with identical metrics unless other changes are chosen too. A font never changes kind itself.

**Split Font…** (built) opens one font per chosen color, all with identical metrics, and leaves the original open. Each stays a color font with a single palette entry, holding only that color's pixels. Mono formats save its shape.

A later option could give each font the seam-free stacked layers instead, for overlaying text boxes in InDesign and similar apps.

### Painting and palette (built)

- Give the left and right mouse buttons a color each, shown as swatches on the glyph editor's toolbar. Every tool draws with the color of the button pressed. A new color joins the palette when it is first drawn with.
- Keep the current pencil rule: starting on a pixel that already has the button's color erases. Ctrl+Shift always erases.
- Add an eyedropper. Fill works on connected pixels of the same color.
- Draw from a machine's palette or one loaded from a file, chosen in the font window. Colors the font has already change to the nearest in it. The font remembers it, but only gains the colors that are drawn with. The Atari 8-bit has 256, more than a font can hold.
- Show a checkerboard behind color fonts in the grid and editor, because white pixels disappear on the pale gray used for mono fonts.
- Copy and paste keeps color between glyphs. The clipboard text lists the colors below the shape, so it works between browser tabs. Pasting into another font matches the nearest palette entries.
- Invert, Fill Special and pasted mono glyphs use the left button's color.

### Preview

- The preview's foreground color replaces entries that follow the text color, at their own opacity. Other colors are drawn as they are.
- Inverse text swaps the foreground and background only.
- Glyph tiles, desktop icons and container previews use the same draw function.

### Import

| Source | Behavior |
|---|---|
| PNG | Add **Keep Colors** beside today's ink picker. Above 255 colors, ask how many to reduce to |
| Amiga (built) | Read the color table, pen color and plane settings instead of flattening |
| BMFont (built) | Keep page colors. Also read `chnl`, which fixes channel-packed fonts for mono use |
| Aseprite (built) | Flatten the first frame's visible layers and use the PNG import window, keeping the palette's order and names |
| Grayscale BDF and YAFF (built) | Every level is the text color at a different alpha |
| Game Boy and NES tiles (built) | Extend the RAW import window with pixel formats and glyphs of several tiles. NES ROMs open at their tiles |

A canvas multiplies color by opacity, which destroys pages that keep glyphs in separate channels. BMFont pages are therefore read by a small PNG decoder (`pngDecode.ts`), and the browser only handles interlaced files. A page with one plain ink, or whose descriptor says it is smoothed and holds only shades of one ink, still opens as mono.

Color PNG import (built) has its own background test. The one-color test treats colors close to the background as background, which would drop subtle shades.

### Export

| Target | Color result |
|---|---|
| TrueType, OTF, WOFF (built) | COLR v0 and CPAL, with the silhouette as the base glyph. Glyphs with translucent text color also get COLR v1 records |
| PNG sheet (built) | Real colors, as an indexed PNG so the palette order survives |
| BMFont (built) | RGBA page. This is the best lossless single-font format |
| Amiga (built) | ColorFont with 12-bit color and no alpha |
| UFO (built) | A glyph for each color layer, with the palette and stacking order in ufo2ft's lib keys. Translucent text color uses COLR v1 paints there |
| Glyphs (built) | A color palette and palette layers above the master. Palette layers have no opacity of their own, so shades of the text color become fixed colors |
| OpenType SVG (built) | A separate choice for Adobe apps: a CFF font with the same layers as SVG paths, plus COLR for browsers |
| Grayscale BDF and YAFF (built) | Fonts whose colors are one ink at different alphas keep their shades. Others are saved as a silhouette |
| Game Boy and NES tiles (built) | Palette numbers of up to 3 colors, for any glyph size. The colors themselves are lost, so the font stays unsaved unless it already uses the shades the tiles reopen with |
| Everything else | Silhouette only, labelled that way in the Save As menu |

- `canvas.toBlob` only writes RGBA, so indexed PNG has its own small encoder. A sheet with more than 256 colors, counting its background, border and divisions, is written as RGBA.
- An opaque layer extends only beneath the later layers it touches. A separate shape, such as a dot, gets no fringe of another color around it.
- **Saving a color font to a mono format must leave it marked unsaved.** Otherwise the app would treat lost color as saved.
- **Variable fonts stay mono at first.** The Pixel Size axis shrinks pixels, which would expose the stacked colors underneath. They need cut-out layers instead.

## Phases

Each phase can ship on its own.

| Phase | Contents | Size |
|---|---|---|
| **1. Foundation** | Data model, undo, transforms, persistence, drawing, preview, Combine Fonts | Large |
| **2. Export** | COLR in TTF, OTF and WOFF, color PNG and BMFont, Save As labels | Medium |
| **3. Painting** | A color for each mouse button, palettes, eyedropper, color copy and paste | Medium |
| **4. Import** | Color PNG, Amiga (read and write), BMFont including `chnl` | Medium |
| **5. Extras** | OpenType SVG (built), Aseprite (built), grayscale BDF and YAFF (built), Game Boy and NES tiles (built), Glyphs and UFO color (built) | Pick by demand |

Checks for each phase:

- Existing tests pass unchanged, which shows mono output has not moved.
- Every operation in the table above has a test that ink and color still agree afterwards.
- Phase 2 repeats the seam test on real exports, adds Safari, and opens a font in Illustrator and InDesign.
- Phase 4 compares Amiga results with monobit.

## Not planned

- **RGB or per-pixel alpha.** Only sbix and CBDT could carry it, and Firefox supports neither.
- **COLR v1's gradients, transforms and blending.** Safari lacks them. Ch8ter uses version 1 only for the text color at an opacity, which version 0 can't describe, and keeps version 0 records beside it.
- **Importing COLR or SVG outlines.** ch8ter does not import outlines at all.
- **Several palettes in one font, and editing a palette entry in place.** Both were built, then removed as more than the app needs. Commit `d2833c3` has the several palettes.
- **Hardware attribute limits**, such as two colors per ZX Spectrum cell. A checker could come later.

## Status

Phases 1 to 4 are built. Random color fonts in TTF, CFF, CFF2 and WOFF drew with every pixel correct and no seams in Edge 158 and Firefox 162, and fontTools reads them. Safari, Illustrator and InDesign are still to be tried.

Amiga color fonts were checked by relocating a saved file as the Amiga does and following its pointers the way AROS does. They have not been compared with monobit, or tried with a font from another tool or on an Amiga.

OpenType SVG fonts drew with every pixel correct and no seams in Firefox 162, with and without the COLR table, and Edge 158 used their COLR table. They have not been tried in an Adobe app. Firefox prefers the SVG drawings and draws the specification's `currentColor` black, so the text color is written as `context-fill` inside a group that is `currentColor`.

Aseprite import follows the published file specification and Aseprite's own compositing code, down to its rounding. It was checked with generated sprites, not yet with files saved by Aseprite. Layers with a blend mode other than Normal are refused with a message, and only the first frame is read.

FreeType read every pixel of generated grayscale BDF files correctly at 2, 4 and 8 bits. Grayscale YAFF follows monobit's specification and has not been tried in monobit.

Fonts with translucent text color drew with every pixel correct in Edge 158 and Firefox 162. Three browser quirks showed up:

- Firefox draws a version 1 glyph that contains itself in the wrong color, so a glyph in one shade gets a separate layer glyph.
- Firefox ignores `fill-opacity` on `context-fill` in SVG drawings, but follows `opacity`.
- When the page's own text color is translucent, Edge applies that opacity twice to pixels that follow the text color, in version 0 as well.

Game Boy and NES tiles follow Pan Docs and the NESdev wiki, and read the worked example from each correctly. They have not been tried with a commercial ROM or a file from another tile editor. Both consoles use 2 bits per pixel. The 4-bit tiles of the SNES, Mega Drive and Game Boy Advance are not supported.

Color UFO and Glyphs files were checked by painting their layers back into pixels, with none wrong in 12 generated fonts. The UFO files were read by fontTools' validating reader, which also built COLR tables from their color keys. The Glyphs files were read by a parser written from the published grammar. Neither has been opened in Glyphs or another font editor, or built with fontmake.

Limits that show up in the app:

- Browsers that only know COLR version 0, such as Safari, draw the shades of a smoothed font in black. Only full ink follows the text color there.
- Amiga fonts have no opacity, so saving a smoothed font as one makes its shades solid.
- Copying takes one glyph at a time, as it does for mono fonts.
- BMFont has no way to mark the text color. It is saved as white and reopens as plain white.

## Sources

- OpenType: [COLR](https://learn.microsoft.com/en-us/typography/opentype/spec/colr), [CPAL](https://learn.microsoft.com/en-us/typography/opentype/spec/cpal)
- Browser support: [COLR v0](https://caniuse.com/colr), [COLR v1](https://caniuse.com/colr-v1), [WebKit on color palettes](https://webkit.org/blog/12662/customizing-color-fonts-on-the-web/)
- Apps: [FontLab's 2026 survey](https://blog.fontlab.com/2026/05/03/color-fonts-in-2026/), [DirectWrite](https://learn.microsoft.com/en-us/windows/win32/directwrite/color-fonts), [Unity](https://docs.unity3d.com/6000.5/Documentation/Manual/UIE-color-emojis.html), [colrstudio compatibility](https://colrstudio.com/compatibility), [FontCreator](https://www.high-logic.com/font-editor/fontcreator/tutorials/create-opentype-color-fonts), [Godot FontFile](https://github.com/godotengine/godot/blob/master/doc/classes/FontFile.xml), [Godot report](https://itch.io/post/16940398)
- Formats: [Amiga ColorTextFont](https://wiki.amigaos.net/wiki/Graphics_Library_and_Text), [BMFont](https://angelcode.com/products/bmfont/doc/file_format.html), [Aseprite](https://github.com/aseprite/aseprite/blob/main/docs/ase-file-specs.md), [BDF grayscale](https://fontforge.org/docs/techref/BDFGrey.html), [YAFF](https://github.com/robhagemans/monobit/blob/master/YAFF.md), [Playdate](https://github.com/cranksters/playdate-reverse-engineering/blob/main/formats/fnt.md)
- Editable sources: [ufo2ft color layers](https://github.com/googlefonts/ufo2ft#color-fonts), [Glyphs 3 file format](https://github.com/schriftgestalt/GlyphsSDK/blob/Glyphs3/GlyphsFileFormat/GlyphsFileFormatv3.md)
- Tools: [Bits'n'Picas](https://github.com/kreativekorp/bitsnpicas), [monobit](https://github.com/robhagemans/monobit), [Pixel Font Converter](https://yellowafterlife.itch.io/pixelfont/devlog/615950/color-fonts-fixes-and-improvements)
