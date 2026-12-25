# VFONT-Style .COM Loaders

Some DOS font loaders install an 8×16 font through the VGA BIOS table that overrides the text-mode font. Ch8ter reads three of them without running the program:

| Program | Author | Fonts |
|---------|--------|-------|
| VGAFONT 4.04, 1988 | clySmic | 1 |
| VFONT 4.36, 1989 | clySmic | 4: modern-s, scrawl, scrawl-l and modern-d |
| Courier Font 1.1 (COURDOS), 1991 | Milan Shah | 1 |

VFONT 5.10 keeps its fonts in a separate `VFONT.DAT` and is not supported.

Every font has 256 glyphs in CP437 order, 8 pixels wide and 16 high. Each row is one byte with the most significant bit on the left.

## Finding the Fonts

The layout comes from reading the programs' code. The file starts with `E9`, a jump over the data to the start-up code. The data holds this 16-byte table within the first 256 bytes:

| Offset | Size | Value | Meaning |
|--------|------|-------|---------|
| 0 | 1 | 16 | Bytes per glyph |
| 1 | 1 | 0 | Font block |
| 2 | 2 | 256 | Number of glyphs |
| 4 | 2 | 0 | First glyph |
| 6 | 4 | 0 | Pointer to the font, filled in when the program runs |
| 10 | 1 | 25 | Text rows |
| 11 | 5 | `00 01 02 03 FF` | BIOS modes, ended by `FF` |

The start-up code stores the font's address in the pointer, with one of:

- `C7 06 pointer font` (`MOV WORD [pointer], font`)
- `BB pointer C7 07 font` (`MOV BX, pointer` and `MOV WORD [BX], font`)

A .COM file is loaded at address 100h, so the file offset is the address minus 100h.

VFONT's switches copy another font over the default one, then its 8-character name:

- `BF font BE other B9 00 08 F3 A5`
- `BF name BE otherName B9 08 00 F3 A4`

These copies give the other fonts and all the names.

## Detection

A file is accepted when the jump, the exact table, the code that reads the BIOS save pointer (`26 C5 36 A8 00`) and the store are all present, and the address leads to a complete font with a blank space and ink in every ASCII letter and digit.
