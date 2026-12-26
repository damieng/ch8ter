# Palm OS Fonts4OS5 (.prc)

Open a Fonts4OS5 package to browse its bitmap fonts. A package with one bitmap opens directly. **Save As → Palm OS → Fonts4OS5** writes the active bitmap to a new package. The existing [Palm OS Bitmap](Palm-pdb.md) option writes a separate PDB format.

The bitmap editor decodes the monochrome `afnx` resources. The [Palm Archive collection](https://palmarchive.com/files/?dir=xandros9%20Archive/Palm%20OS%20Applications%20Archive/Office%2C%20Productivity%2C%20Fonts/Fonts4OS5%20Fonts) also contains `GrFf`, `GrFn` and `GU34` resources. **Save Container As** preserves the original PRC byte for byte when the collection is unchanged, including these resources. Workspaces retain the original database with the collection. Reopen the source file if a workspace lacks the original database.

Single-font and CLI exports write one monochrome bitmap. Conversions from other containers and collections without matching original data rebuild the monochrome resources, grouping the densities of each style. These exports cannot regenerate grayscale antialiasing.

## Resource database

The 78-byte Palm database header is big-endian. The name occupies up to 31 bytes followed by a null byte. Attribute bit 0 at offset 32 indicates a resource database. The type at 60 is `Font` and the creator at 64 is `FOS5`. The 16-bit count at 76 gives the number of 10-byte directory entries starting at 78. Each entry stores a four-byte resource type, a 16-bit ID and a 32-bit absolute file offset. The resource ends at the next higher offset or the end of the file.

| Native resource ID | Style |
|---|---|
| 32000 | Standard |
| 32001 | Bold |
| 32002 | Large |
| 32003 | Large Bold |

## Native font resource

The `afnx` resource uses an aligned little-endian [FontTypeV2](https://palm.wiki/development/docs/601/PalmOSReference/Font.html) structure. All offsets below are relative to the start of this resource.

| Byte offset | Field |
|---|---|
| 0 | Font type, typically 0x9200 |
| 2, 4 | First and last character, inclusive |
| 6, 8, 10 | Maximum advance, kernMax and nDescent |
| 12, 14 | Cell width and height |
| 16 | Word offset from byte 16 to the offset/width table |
| 18, 20, 22 | Ascent (rows above the baseline), descent and leading |
| 24 | Words per raster row at 72 dpi |
| 26, 28 | Version 1 and density count |
| 30 | Two bytes of alignment padding |
| 32 | Density descriptors, eight bytes each |

Each descriptor holds a 16-bit density, two padding bytes and a 32-bit byte offset to its raster. For N characters, the descriptors are followed by N + 2 unsigned 16-bit x positions, including the fallback glyph and final boundary. Each of the N + 1 offset/width entries contains a signed bearing byte and an unsigned advance byte. Two 0xFF bytes indicate a missing glyph. A blank glyph can still have a nonzero advance.

The raster is a horizontal strip of glyphs packed most significant bit first. The x positions, advances, cell dimensions and ascent use 72 dpi units. At 144 dpi, double these values and the row stride. Each bitmap has its own pixel data.

## Writing

New fonts default to Standard at 72 dpi. Imported fonts retain their style and density. Character codes must fit 0–255 and the resource must fit 65,535 bytes. At 144 dpi the cell dimensions, ascent, bearings and advances must be even so they can be stored in 72 dpi units. The writer reports an error for values it cannot represent.

The layout was checked against the archive samples and the conversion logic in [PalmFontConv 0.96](https://sourceforge.net/projects/palmfontconv/files/Font%20Converters%20for%20PalmOS%20Dev/0.96/PalmFontConv-096.zip/download).
