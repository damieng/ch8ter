# YAFF (Yet Another Font Format)

YAFF is a human-readable text-based bitmap font format. It supports metadata, Unicode codepoints, and named glyphs.

## Format

Plain text, line-oriented. The file consists of metadata key-value pairs followed by glyph blocks.

### Metadata

Non-indented lines with a colon and a value are metadata:

```
name: My Font
spacing: character-cell
cell-size: 8x16
```

Common metadata keys: `name`, `spacing`, `cell-size`, `family`, `foundry`, `copyright`, `notice`.

Metadata lines have the format `key: value` where `value` is non-empty.

### Glyph Labels

Non-indented lines with a colon and **no value** start a glyph block. Several label formats are supported:

| Format | Example | Meaning |
|--------|---------|---------|
| `0xNN:` | `0x41:` | Position in the font's codepage, in hex |
| `NN:` or `0oNN:` | `65:` | The same in decimal or octal |
| `u+NNNN:` | `u+0041:` | Unicode character |
| `'c':` | `'A':` | Unicode character |
| `name:` or `"name":` | `default:` | Named glyph (no codepoint) |

Labels stacked over one bitmap all name the same glyph. A label for a sequence of several characters is ignored. A Unicode label takes precedence over another glyph's codepage position.

Ch8ter writes `0xNN` up to 255 and `u+NNNN` above.

### Bitmap Rows

Lines starting with whitespace (spaces or tabs) following a glyph label are bitmap rows:

- `@` = pixel set (1)
- `.` = pixel unset (0)
- Leading whitespace is stripped before parsing

- A single `-` is a glyph with no pixels

### Metrics

Indented lines with a colon are properties of the glyph. The same properties without an indent apply to the whole font, and the two are added together.

| Property | Meaning |
|----------|---------|
| `left-bearing` | Pixels from the origin to the left edge of the bitmap |
| `right-bearing` | Pixels from the right edge of the bitmap to the next glyph's origin |
| `shift-up` | Pixels from the baseline up to the bottom edge of the bitmap, negative for a descender |

The advance width is `left-bearing` + bitmap width + `right-bearing`. Missing properties are 0, so glyphs of different heights stand on the baseline. The older `offset` (`left-bearing` and `shift-up`) and `tracking` (`right-bearing`) are read too.

The cell holds every glyph where its bearings place it, or `cell-size` if that is larger. When a glyph starts left of the origin, all of them move right by the same amount.

Ch8ter writes each bitmap as the whole cell. `shift-up` gives the baseline, and `right-bearing` the difference between the advance and the cell width.

### Grayscale

A `levels` property of `4`, `16` or `256` makes a grayscale font. `.` is still no ink and `@` full ink. Between them are the digits `1` and `2` at 4 levels, and `1` to `E` at 16. At 256 levels every pixel takes two characters: `..`, `01` to `FE`, and `@@`.

Ch8ter opens the levels as opacities of the text color, and writes the fewest levels that hold every opacity exactly.

### Comments

Lines starting with `#` are comments and ignored. Blank lines are also ignored.

## Parsing Rules

1. Skip blank lines and `#` comments
2. Non-indented `key: value` (with non-empty value) → metadata
3. Non-indented `label:` (with empty value, no spaces in label) → start new glyph
4. Parse label as a codepage position, a Unicode character, or a name
5. Indented lines with a colon → properties of the current glyph. Others → its bitmap rows (trim whitespace, read `@`/`.`, or levels)
6. Character range spans lowest to highest codepoint found
7. Named glyphs (no codepoint) are parsed but not mapped to the font grid

## Example

```
name: Example Font

# ASCII space
0x20:
    ........
    ........
    ........
    ........
    ........
    ........
    ........
    ........

0x21:
    ...@....
    ...@....
    ...@....
    ...@....
    ...@....
    ........
    ...@....
    ........

u+0041:
    ..@@....
    .@..@...
    .@..@...
    .@@@@...
    .@..@...
    .@..@...
    .@..@...
    ........

default:
    @@@@@@@@
    @......@
    @......@
    @......@
    @......@
    @......@
    @......@
    @@@@@@@@
```

## Limitations

- Ch8ter ignores kerning, vertical metrics and the `encoding` property
- Named glyphs have no standard codepoint assignment

## References

- YAFF format by Rob Hagemans (monobit project)
