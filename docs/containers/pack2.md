# Packed files of OS/2 (PACK2)

The install disks of OS/2 Warp hold files that IBM packed with PACK2. Inside they also say FTCOMP. `UNPACK2.EXE` unpacks them on OS/2. Ch8ter reads them in `src/containers/pack2.ts`.

They go by any name. One that holds a single file often has that file's name, such as `COURB.FON`. Others are called `BUNDLE` or `PACK0`, or have a misleading extension, such as `SYSMONO.BMP`. Ch8ter knows them by their first bytes.

IBM did not publish the format. It was worked out by Jason Summers for [Deark](https://github.com/jsummers/deark), which this description and the reader follow. The reader was checked on the 460 packed files of the Warp 4 CD: all 3,313 files inside come out at their stated size, and the 99 that are also on the CD unpacked are the same. All numbers are little-endian.

## Header

Each file inside has one, ahead of its data.

| Offset | Size | Field |
|---|---|---|
| 0 | 4 | A5 96 FD FF |
| 4 | 4 | Date, then time, as in DOS |
| 8 | 4 | Attributes |
| 12 | 4 | Where the packed extended attributes start, or 0. The data ends there |
| 16 | 4 | Size of the file |
| 20 | 4 | Where the next header is, or 0 |
| 24 | 7 | `FTCOMP` and a zero |
| 31 | 8 | Not used here |
| 39 | 2 | Length of the name |
| 41 | | Name, with its path and a zero |

## Blocks

The data starts with 4 bytes that are not used here. If no block follows, the rest is the file as it was. A block starts with its version, `fT19` or `fT21`, and the size of its tokens in 2 bytes. If that is 0xFFFF, the real size follows in 2 bytes, and then the tokens without codes. Otherwise there are 4 factors, a byte each, and then codes, from the top bit of each byte down. Every block starts at a whole byte.

All the files on the Warp 4 CD use `fT19`. Support for `fT21` comes from Deark alone.

## Tokens

They are in pieces: the length in 2 bytes, which counts the next byte too, a byte that is 0 if there are no matches, and the tokens. In a piece with matches, 9E starts a token of its own and every other byte is a literal.

| After 9E | Meaning |
|---|---|
| 40 in `fT19`, FF in `fT21` | The byte 9E |
| 00 to 3F, distance (1) | Match of 3 to 66 bytes |
| 40 to 7F, distance (2) | The same, from further away |
| 80, length (1), distance (2) | Match of 67 bytes and more |

A distance of 0 is the last byte. Matches can reach into earlier blocks, and ahead of the file into 4,986 bytes that every packer and unpacker has.

## Codes

There are 433 symbols with Huffman codes.

| Symbol | Meaning |
|---|---|
| 0 to 255 | This byte |
| 256 to 384 | 9E and a byte of 00 to 80. The numbers of the match follow |
| 385 to 400 | The two bytes of tokens from 2 to 17 back |
| 401 to 416 | One of the last 16 such pairs, latest first |
| 417 to 432 | One of the last 16 matches, latest first |

A block starts with the weight of each symbol, in codes that never change, where 256 stands for 16 zeros. The factors turn the weights into two sets of codes: for after a literal (the first factor is for literals and the second for matches) and for after a match (the fourth and the third). If the last two factors are 0, both sets are the same.

Symbols of the same weight must be in the order that IBM's sort leaves them in, or the codes are wrong. It is a quicksort that changes to an insertion sort at 17 items, with the symbols of weight 1 put first.

## Numbers of a match

They have a third set of codes, which never changes. Number 256 stands for the same byte as last time and, in `fT21`, 257 for the one before it. Each place a number is used has its own last time.

A distance of 2 bytes has its low bits sent as they are, and the rest as a number.

| Starts with | Distance from | Low bits |
|---|---|---|
| 0 | 0x100 | 4 |
| 10 | 0x1100 | 6 |
| 11 | 0x5100 | 7 |

In `fT21` this depends on how much came before the match, with the bytes ahead of the file. Under 0x5100, the second bit is left out, as the last band is out of reach. Under 0x9100, the last band has 6 low bits. A match of 3 bytes has 2 low bits from 0x100 and nothing ahead of them.

## Runs

A block of `fT21` starts with a marker, or FF if it has no runs. Next is the size of a list at its end, in 2 bytes. In the rest, a marker takes the next byte of the list, and repeats the byte after it. The length is 4 for the most common byte in the block, 5 for the next and so on. The rarest stands for the marker itself.

## Compressed twice

Some Windows fonts on the CD were compressed with Microsoft's COMPRESS.EXE (`SZDD`) before they were packed. `src/containers/szdd.ts` reads those.
