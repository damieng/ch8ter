# OS/2 fonts

OS/2 keeps bitmap fonts as resources in a library, usually `.fon` or `.dll`. The extension is the same as on Windows, but the resources and the fonts in them are not. Ch8ter reads them (`os2FontParser.ts` and `os2Library.ts` in `src/fileFormats/`), opens the library as a container, and writes them (`os2FontWriter.ts`). All numbers are little-endian.

The layout follows the `FOCAFONT` structures of the OS/2 Developer's Toolkit, checked against the 13 font libraries that came with OS/2 Warp 4.

## 16-bit library

The file is an NE executable with 1 (OS/2) at offset 0x36 of its NE header. Windows has 2 there.

- The resource table (offset at 0x24) is a list of pairs: type and id, 2 bytes each. The number of them is at 0x34
- Each resource is a segment. They are the last ones in the segment table (offset at 0x22, number at 0x1C)
- Type 7 is a font. Type 6 is the font directory
- A font over 64K goes on in the next segment, with the same type and id

## 32-bit library

The system fonts of Warp, such as `HELV.FON`, are in LX executables. The types are the same. These fields of the LX header are 4 bytes each, and the tables count from the header:

| Offset | Field |
|---|---|
| 0x14 | Number of pages |
| 0x28 | Size of a page |
| 0x2C | Shift for the offsets of pages |
| 0x40, 0x44 | Object table and how many it has |
| 0x48 | Page map |
| 0x50, 0x54 | Resource table and how many it has |
| 0x80 | Where the pages start in the file |

- A resource has 14 bytes: type (2), id (2), size (4), object from 1 (2), offset in the object (4)
- An object has 24 bytes, with its first page from 1 at offset 12 and the number of pages at 16
- A page in the map has 8 bytes: offset (4), size (2), kind (2)

Kind 0 is a page as it is. Kind 1 has repeats taken out: how many times (2), how many bytes (2) and the bytes, over and over. Kind 5 is not supported.

## Font directory

Type 6 has 3 numbers of 2 bytes: 6, the number of fonts and 182. Each font then has its id (2), its metrics as they are in the font (168) and a PANOSE class (12).

## Font

Three blocks, each with an id and its own length in the first 8 bytes. There can be more, such as a PANOSE class with id 4. The last has id 0xFFFFFFFF.

**Signature** (20 bytes): id 0xFFFFFFFE and the text `OS/2 FONT`.

**Metrics** (168 bytes): id 1. The fields that are read:

| Offset | Size | Field |
|---|---|---|
| 8 | 32 | Family name |
| 40 | 32 | Face name |
| 74 | 2 | Codepage. 65400 is for symbols |
| 106 | 2 | Weight, 1 to 9. 5 is normal and 7 is bold |
| 110 | 2 | Horizontal resolution |
| 112 | 2 | Vertical resolution |
| 114 | 2 | First character |
| 116 | 2 | Last character, counted from the first |
| 122 | 2 | Size in tenths of a point |
| 132 | 2 | Style. 0x20 is bold |

**Definition** (28 bytes, then the character table): id 2.

| Offset | Size | Field |
|---|---|---|
| 8 | 2 | 0x47 for a fixed width, 0x42 if not |
| 10 | 2 | Fields in each character record |
| 12 | 2 | Size of a character record |
| 14 | 2 | Cell width, if fixed |
| 16 | 2 | Cell height |
| 26 | 2 | Baseline, from the top |

## Characters

A record has the 4-byte offset of the pixels from the start of the font, then 2 bytes for each field that is present:

| Flag | Field |
|---|---|
| 0x01 | Width |
| 0x08 | A: space before the glyph, which can be negative |
| 0x10 | B: width of the glyph |
| 0x20 | C: space after the glyph |
| 0x80 | The offset |

All the fonts of Warp 4 use 0x81, fixed or not. Fonts with A, B and C use 0xB8. One more record follows the last character, for characters that the font lacks.

Pixels are stored a byte-column at a time, as in [Windows FNT](Windows-FNT.md): all rows of the leftmost 8 pixels, then the next 8.

Fonts for codepage 850 can have more than 256 characters. They are numbered by IBM's own list of glyphs, which only matches the codepage up to 255, so the ones above have no Unicode value that Ch8ter knows.

## Saving

Ch8ter writes 16-bit libraries, which all versions of OS/2 can load. They have not been tried on OS/2 itself.

- Every glyph is kept, up to code 65535. A glyph that reaches past its own width makes the font use 0xB8
- The average width weighs the letters a to z and the space by how often they are used, which gives the same number as IBM's for every font of Warp 4
- A charset that OS/2 has no codepage for is saved as symbols (65400)
- The library is named after the font. OS/2 may want the file to have the same name

Files on the install disks are packed. See [PACK2](../containers/pack2.md).
