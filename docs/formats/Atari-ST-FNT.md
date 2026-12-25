# Atari ST Headerless .fnt Fonts

Besides [GDOS fonts](GEM-FNT.md), which have a header, Atari ST programs shared 8×16 screen fonts as plain bitmaps with the `.fnt` extension. Ch8ter reads two layouts. Both use one byte per row, with the most significant bit on the left, and load with the Atari ST charset starting at character 0.

The layouts were worked out from files: 17 DEGAS fonts and 9 row-by-row ones, all from archives of ST software.

## DEGAS

Fonts for the DEGAS and DEGAS Elite paint programs hold 128 glyphs, one after another.

| Offset | Size | Contents |
|--------|------|----------|
| 0 | 2048 | 128 glyphs × 16 rows |
| 2048 | 2 | A word that is 0 or 1 in every file seen. Its meaning is unknown |

Files are 2050 bytes, or 2176 when a transfer padded them with zeros to a multiple of 128 bytes.

## Row by Row

System font replacements, including the ones supplied with Harlekin, keep the order used by the ST's ROM: row 0 of all 256 glyphs, then row 1, up to row 15. The byte for a glyph and row is at `row × 256 + glyph`. Files are 4096 bytes.

[DOS 8×16 dumps](DOS-FNT.md) are also 4096 bytes but store whole glyphs. The space character tells them apart. A file is read row by row when character 32 is blank in that order and not blank in glyph order. Some ST programs, DEGAS Elite among them, also used the glyph order for 256-character fonts. Nothing separates those from DOS fonts, so they open with the CP437 charset.
