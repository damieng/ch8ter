# ZX Spectrum Next FOK Fonts

FOK is the file format of [FoaK](https://github.com/StalePixels/FoaK) ("Font of all Knowledge"), a font editor for the ZX Spectrum Next. A file holds 128 characters of 8×8 pixels in up to 15 colors, and one or more palettes that recolor the whole font. **Little-endian** byte order throughout.

## File structure

| Offset | Size | Field | Notes |
|--------|------|-------|-------|
| 0 | 3 | magic | `FOK` |
| 3 | 1 | version | 1 |
| 4 | 1 | reserved | 0 |
| 5 | 8 | program | ID of the program that wrote the file, such as `FoaK002B` |
| 13 | 20 | name | Name of the font. May be empty |
| 33 | 1 | reserved | 0 |
| 34 | 1 | palettes | Number of palettes |
| 35 | 2 | mask | Which colors are ink in a 1-bit font. Bit *n* is color *n* |
| 37 | 4096 | glyphs | 128 glyphs of 32 bytes, from character 0 |
| 4133 | 40 × (palettes + 1) | palettes | See below |

Names end at the first 0 byte, or fill their field. FoaK can leave the end of a longer, older name after the 0.

## Glyphs

Each row of a glyph is 4 bytes, from top to bottom. A byte holds two pixels, with the left one in the high 4 bits. Color 0 is transparent.

## Palettes

| Offset | Size | Field |
|--------|------|-------|
| 0 | 8 | Name |
| 8 | 32 | 16 colors of 2 bytes |

A color has 3 bits per channel, as `0000000R RRGGGBBB`. This is not the order that the Next's own palette registers use, where the lowest blue bit has a byte to itself.

One more palette follows the ones that are counted. It has no name, and all its colors are 0 except color 1, which is 1. ch8ter ignores it when reading, and writes it because FoaK does.

## Differences from the published description

FoaK's [own description](https://github.com/StalePixels/FoaK/blob/main/docs/FOKfile.MD) gives each palette 512 bytes of colors. The two fonts published with it, `Cinema.FOK` and `SPECTRUM.FOK`, have 32. The color order and the extra palette also come from those files, as the description doesn't mention them.

## In ch8ter

- Files are opened when the program ID is `FoaK00` and any two characters, or `Ch8ter`. Other programs may lay the file out differently, and are refused with a message.
- Character 0 is read and saved as it is. In `Cinema.FOK` it holds 7 stray bytes that are not a glyph, but in `SPECTRUM.FOK` it is an inverse 0.
- A file with several palettes opens as a container that lists the font in each. Saving one of them as FOK writes the other palettes too, as they were in the file. They are left out if that font has been changed to another machine's palette, because its colors may have new numbers. **Palette → ZX Spectrum Next** is safe, as every color in the file is already in it.
- A color you add to one palette is added to the others.
- Characters outside 0 to 127 are not saved.
- Colors change to the nearest the Next can show, and lose their opacity. The text color is saved as white, and its shades as grays. A mono font is saved in white.
- Colors keep their numbers when they are 15 or lower. Others take numbers that no pixel uses. A font with more than 15 colors in use is refused.
- The mask is kept as the `FOK_MASK` font property when it leaves out some of the colors in use. ch8ter's own one-color formats save the shape of every color, whatever the mask says. Use **Tools → Split Font...** to save chosen colors.
- The palette's name is the `FOK_PALETTE` font property.
