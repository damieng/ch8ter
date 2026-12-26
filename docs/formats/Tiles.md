# Game Boy and NES Tiles

Console games keep fonts as plain 8×8 tiles in the format the graphics chip reads. A file is only tiles, one after another. It has no header, colors, glyph sizes or character codes.

| Format | Extensions |
|--------|------------|
| Game Boy | `.2bpp`, and `.gb` or `.gbc` for a whole ROM |
| NES | `.chr`, and `.nes` for a whole ROM |

## Pixels

Each tile is 16 bytes. A pixel has a value from 0 to 3, made of a low bit and a high bit. Bit 7 of a byte is the leftmost pixel, and rows run from top to bottom.

| Format | Low bits of row *n* | High bits of row *n* |
|--------|---------------------|----------------------|
| Game Boy | byte *2n* | byte *2n + 1* |
| NES | byte *n* | byte *n + 8* |

The console picks a color for each value when it draws. ch8ter treats 0 as the background and shows 1, 2 and 3 as the text color at a third, two thirds and full opacity. When every inked pixel is 3, the font opens as mono.

## Larger glyphs

Glyphs larger than one tile are stored as several. Tiles usually run along each row and then down. Some games run down each column instead, and the import window can read both. Saving always runs along each row, and pads a glyph with empty pixels to fill whole tiles.

## ROMs

An iNES file starts with a 16-byte header:

| Offset | Meaning |
|--------|---------|
| 0 | `4E 45 53 1A` ("NES" and an end-of-file character) |
| 4 | Program size in 16 KB units |
| 5 | Tile size in 8 KB units. 0 when the game keeps its tiles in the program |
| 6 | Bit 2 is set when 512 bytes come between the header and the program |
| 7 | Bits 2 and 3 hold 2 for the newer NES 2.0 header |
| 9 | In NES 2.0, the low half extends the program size and the high half the tile size |

The tiles follow the program. ch8ter skips to them, or to the start of the program when the header lists no tiles. It does not read the exponent form of the NES 2.0 sizes, which only very large files use.

A Game Boy ROM doesn't say where its tiles are, so use **Skip** in the import window to look for them. Many games also compress their graphics, and those can't be found this way.

## Saving

Tiles hold 3 colors besides the background, and only their numbers. A font keeps its palette numbers when they are 3 or lower. Otherwise, the colors in use are numbered from 1 in palette order. A font with more than 3 colors in use is refused. Mono ink is saved as 3.

## Borland fonts

Borland's stroked fonts also use `.chr`. They start with `50 4B 08 08` and are not supported.

## References

- [Pan Docs: tile data](https://gbdev.io/pandocs/Tile_Data.html)
- [NESdev: pattern tables](https://www.nesdev.org/wiki/PPU_pattern_tables), [iNES](https://www.nesdev.org/wiki/INES) and [NES 2.0](https://www.nesdev.org/wiki/NES_2.0)
