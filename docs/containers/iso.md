# CD and DVD images

Ch8ter reads discs with an ISO 9660 file system ([ECMA-119](https://ecma-international.org/publications-and-standards/standards/ecma-119/)). The reader is `src/containers/iso.ts`. It reads the folders when the image opens, and a file only when the user opens it, so a disc can be larger than memory.

## Sectors

An `.iso` file has 2048 bytes for each sector. A raw image, often `.bin` or `.img`, keeps the bytes around them too. The reader looks for the `CD001` mark of sector 16 in each layout, whatever the file is called.

| Sector size | Data starts at | Kind |
|---|---|---|
| 2048 | 0 | Data only |
| 2352 | 16 | Raw, mode 1 |
| 2352 | 24 | Raw, mode 2 |
| 2336 | 8 | Mode 2 without the sync and header |
| 2448 | 16 or 24 | Raw with subchannels |

Error correction data is not checked.

## Volume descriptors

They start at sector 16, one to a sector, and end with type 255. Type 1 is the primary volume. Type 2 with `%/@`, `%/C` or `%/E` at offset 88 is a Joliet volume, which lists the same files with UTF-16 names. The block size is at offset 128, and the directory record of the root folder is at offset 156.

## Directory records

A folder is a file of these records. A record never crosses a sector, and zeros fill what is left of one.

| Offset | Size | Field |
|---|---|---|
| 0 | 1 | Length of the record |
| 1 | 1 | Blocks of extended attributes ahead of the data |
| 2 | 4 | First block, little-endian (big-endian follows) |
| 10 | 4 | Length of the data, little-endian (big-endian follows) |
| 18 | 7 | Year from 1900, month, day, hour, minute, second, time zone |
| 25 | 1 | Flags: 2 folder, 4 resource fork, 128 continues in the next record |
| 32 | 1 | Length of the name |
| 33 | | Name, padded so that the record stays even, then extensions |

The first two records are the folder itself and its parent.

## Names

Rock Ridge names come first, then Joliet, then the plain ones, which lose their version number (`;1`) and the dot of an empty extension. A disc uses Rock Ridge if the first record of the root folder has an `SP` field. These fields are read:

- `NM` is the name, in one or more parts
- `CE` says where more fields are
- `CL` points to a folder that was moved for being nested too deeply, and `RE` marks the moved one, which is left out
- `SL` marks a link, which is left out

## Not supported

- UDF, which many DVDs use. Some of them have a small ISO 9660 part too, which holds only a readme
- HFS, used by Mac discs. Discs for both Mac and PC open, without the resource forks
- Microsoft `.cab` and compressed `.fo_` files, which hold the fonts on many Windows discs, so the fonts in them are not listed
