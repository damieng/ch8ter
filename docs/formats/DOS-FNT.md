# DOS EGA/VGA .fnt Font Files

DOS screen-font utilities of the late 1980s and early 1990s saved fonts as `.fnt` files holding exactly what goes into EGA/VGA character RAM: 256 glyphs, 8 pixels wide, one byte per pixel row (MSB = leftmost pixel), in code page order (CP437 on US machines). The utilities loaded them with BIOS INT 10h, AH=11h.

Two layouts are read.

## Headerless dump

The file is nothing but the glyph data:

```
[0x0000]  256 × height bytes
```

The height is the file size divided by 256: 2048 bytes for 8×8, 3584 for 8×14 (EGA), 4096 for 8×16 (VGA). Examples: `EVAFONT` (`8X8!FONT.FNT`, `EGA!FONT.FNT`, `VGA!FONT.FNT`), Simtel `msdos/screen/evafont.zip`.

The same dumps are also named after their height: `GREEK.F06`, `CP850.F08`, `LCD.F14`. Extensions `.F06` to `.F32` are read when the file size is exactly 256 × that height. Other programs use such extensions for numbered parts, so a size that disagrees leaves the file unrecognised.

## VFONT

Written by Cove Software's VFONT loader (Chris Dunford, 1989, public domain) and by the LETTERS font editor (Yonah Schmeidler, 1991), which uses it.

| Offset | Length | Contents |
|-------:|-------:|----------|
| 0 | 2 | Signature: the word `"VF"`, stored little-endian, so the bytes are `46 56` ("FV") |
| 2 | 1 | 0 |
| 3 | 1 | Points: pixel rows per glyph |
| 4 | 256 × points | Glyph data |

VFONT's own documentation gives the signature as "VF", but every file it shipped with starts with the bytes "FV". VFONT's own fonts are 8, 9, 11, 12, 13 and 16 rows tall, for 50, 44, 36, 33, 30 and 25 lines on a VGA; LETTERS also ships a 14-row font. Examples: Simtel `msdos/screen/letters.zip` and the `VFONT.ZIP` inside it.

## Detection

`.fnt` is shared with Atari 8-bit, Windows FNT, GEM/GDOS and BMFont, so `fntOpener.ts` checks in this order:

1. Atari 8-bit (exactly 1024 bytes, empty first glyph)
2. Windows FNT (version word and `dfSize`)
3. VFONT (`FV`, 0, a height of 1–32, and at least 4 + 256 × height bytes)
4. GEM/GDOS, which has a real header and gets the first say on anything else
5. [Headerless Atari ST fonts](Atari-ST-FNT.md), when the GDOS parser rejects the file
6. Headerless dump, when none of those match and the size is 256 × height for a height of 6–32

Both DOS layouts load with the CP437 charset, starting at character 0.

## Not supported

Some tools saved fonts as text instead, drawing each glyph with `X` and `.` characters (for example `43.FNT` in Simtel `msdos/screen/h43emu10.zip`). These are not read.
