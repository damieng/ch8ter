# Font Mania .COM Loaders

Font Mania, a DOS font editor by REXXCOM Systems, saves a font as a small program that installs it. Ch8ter reads the font without running the program.

The layout was worked out from seven files made by versions 1.1 to 2.3. No specification was found.

## Header (little-endian)

| Offset | Size | Contents |
|--------|------|----------|
| 0 | 2 | `EB xx`, a short jump to the code |
| 2 | 2 | File offset of the font, minus 1 |
| 4 | 1 | Version, one digit in each half: `21` hex is 2.1 |
| 5 | 1 | Glyph height: 14 and 16 seen |
| 6 | 2 | `00 20` in every file seen |
| 8 | | `FONT MANIA, VERSION 2.1` and a copyright line |

## Font

There are 256 glyphs in CP437 order, 8 pixels wide. Each row is one byte with the most significant bit on the left. The font ends the file in every sample.
