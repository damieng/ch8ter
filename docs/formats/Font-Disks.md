# Font disks and CPC BASIC

The editor lists the fonts it recognises in each image. The CLI uses the largest glyph table, with ties going to the first entry in directory order. `--disk-font N` selects the Nth recognised font, counting from 1. The CLI and individual font windows save one font. **Save Container As** creates a fresh disk with one file per listed font. Duplicate short names receive numeric suffixes. Other files from an input disk are not copied.

The writers use the font name or the CLI `--name` override for the internal filename. They keep uppercase ASCII letters and digits, truncate to the target length and fall back to `FONT` for an empty name. All five outputs require 8×8 cells.

## BBC Micro DFS

`ssd` writes an 80-track, 200 KiB single-sided image. A seven-character file in the root directory holds the same [VDU 23 definitions](BBC-Micro.md) as a standalone `.bbc` export, covering character codes 32–255. File data starts at sector 2, after the [DFS catalogue](https://galax.xyz/DOWNLOAD/BBCMDFS.PDF#page=93).

The reader follows the start sector and byte length for each file. It looks for four consecutive definitions or a shorter file made entirely of definitions. DFS files have no explicit font type.

## ZX Spectrum

The two disk writers use the same CODE layout as the TAP writer. The load address is 32768 and glyph N starts at offset N × 8. A font starting at space therefore has 256 leading zero bytes. The reader considers CODE payloads of 96–256 complete eight-byte glyphs as candidates. Other data with the same size can appear in the list.

- `dsk` writes a single-sided Spectrum +3 disk with one reserved track, a CP/M directory and an eight-character filename with a `.BIN` extension. The [Spectrum +3 manual](https://worldofspectrum.net/ZXSpectrum128%2B3Manual/chapter8pt27.html) describes the disk parameters and the 128-byte PLUS3DOS header. The reader checks the header checksum and both lengths.
- `mgt` writes an 800 KiB DISCiPLE/+D disk with a ten-character filename. [MGT images](https://sinclair.wiki.zxnet.co.uk/wiki/MGT_format) interleave sides. The [DISCiPLE technical guide](https://k1.spdns.de/Vintage/Sinclair/82/Peripherals/Disc%20Interfaces/DiSCiPLE%20%26%20Plus%20D%20%28MGT%2C%20Datel%29/disciple-tech_v8.pdf#page=8) describes the sector map and linked 510-byte payloads. The reader follows the chain and checks the CODE length against the directory.

## Amstrad CPC

`bas` writes a numbered ASCII Locomotive BASIC program with CRLF endings. It allocates the character range with `SYMBOL AFTER` and writes one [SYMBOL statement](https://www.cpcalive.com/docs/basic_doc_en.html) per glyph. `cpcdsk` puts the program on a CPC DATA disk as a headerless ASCII file ending in Ctrl-Z. For example, run `RUN "SAMPLE.BAS"` on the CPC to install the definitions. The [DDI-1 manual](https://www.cpcwiki.eu/imgs/3/3f/DDI-1_User_Manual.pdf#page=37) describes ASCII loading.

The reader recognises literal decimal, hexadecimal and binary values in ASCII or unprotected tokenized BASIC. It does not execute programs or evaluate expressions, loops or DATA tables. On CPC disks it also recognises AMSDOS binary files of 768, 1024 or 2048 bytes.

## DSK layout

The reader accepts standard and extended [CPCEMU DSK images](https://www.cpcwiki.eu/index.php/Format%3ADSK_disk_image_file_format) with a single side, nine 512-byte sectors per track, 1 KiB blocks and two directory blocks. Extended images give a track that was never formatted a size of zero. The reader skips those tracks and ignores any file stored on one. It restores logical sector order by ID before reading CP/M allocation blocks. First IDs of 1, 65 and 193 identify +3, CPC System and CPC DATA layouts respectively. The writers emit standard 40-track images.
