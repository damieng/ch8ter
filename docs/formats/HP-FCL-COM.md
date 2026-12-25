# HP 100LX/200LX Font Loaders (FCL)

FCL, the Font Compiler and Loader by Gilles Kohl (1994–95), turns a text description of glyphs into a program that replaces glyphs in the ROM fonts of the HP 100LX and 200LX palmtops. Ch8ter reads the fonts without running the program.

The layout comes from the loader's code, the FCL 1.03 manual and the tables in the compiler. Of 19 fonts published with their source, 17 match it in every pixel.

## Loader

| Offset | Size | Contents |
|--------|------|----------|
| 0x000 | 3 | `E9` and the distance to the installer |
| 0x003 | 4 | `GK94` |
| 0x007 | 2 | Loader version, minor then major |
| 0x240 | 33 | `FCL font loader V…`, ending in `$` |
| 0x261 | | Records |

## Records (little-endian)

Every record starts with a code byte and a kind byte.

| Kind | Meaning | Data |
|------|---------|------|
| 1 | Start a font. The code is the font number | Codepage (2 bytes), height (2 bytes) |
| 0 | A glyph. The code is the character | 2 bytes for each row |
| 255 | End | None |

The left pixel is the top bit of a row's first byte. Bits past the cell's width are ignored. A font can be started more than once, and later glyphs are added to it.

| Font number | Cell | Used for |
|-------------|------|----------|
| 1 | 6×8 | HP 95LX graphics text |
| 2 | 16×12 | 40×16 text |
| 4 | 8×8 | 80×25 text |
| 8 | 10×11 | 64×18 text |

Codepages are written as BCD, so 0850 hex is CP850. The compiler knows 437, 850, 852, 860, 863 and 865, and 0 for a font that applies to any codepage. Ch8ter opens 0 and 852 as CP437, because it has no CP852 table.

## Missing Glyphs

A loader holds only the glyphs its author changed, often fewer than 100. The palmtop keeps its own glyphs for the rest, and they are not in the file, so ch8ter shows those slots as empty.
