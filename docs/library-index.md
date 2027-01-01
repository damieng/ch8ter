# Library index

The **Open** menu lists font libraries, which are collections of fonts on the web. A library is one JSON file with the details and the data of every font, so a single request is enough to preview, search and open them all.

`LIBRARIES` in `src/library.ts` lists the libraries by name and address. The server has to send `Access-Control-Allow-Origin` for ch8ter to read the file from another site.

```json
{
  "app": "ch8ter-library",
  "version": 1,
  "credit": "© Someone. Free to use in your projects.",
  "links": [{ "label": "Website", "url": "https://example.com/" }],
  "typefaces": [
    {
      "name": "Example",
      "category": "Serif",
      "tags": ["bold", "rustic"],
      "year": 2021,
      "url": "https://example.com/fonts/example/",
      "styles": [
        { "file": "Example.ch8", "data": "AAAA…" },
        { "file": "Example Bold.ch8", "data": "AAAA…" }
      ]
    }
  ]
}
```

| Field | Meaning |
|-------|---------|
| `app`, `version` | Always `ch8ter-library` and `1` |
| `credit` | One line about the maker and the license, shown at the top of the window |
| `links` | Links shown beside the credit |
| `name` | Name of the typeface, different for each |
| `category` | One category, for the category filter |
| `tags` | Any number of tags, for the tag filter |
| `year` | Optional year |
| `url` | Optional page about the typeface, for the **About** button |
| `styles` | At least one font, the regular one first. A double-click on the typeface opens the first |
| `file` | File name. Its extension tells ch8ter how to read the data, which can be any single-font format it opens |
| `data` | The font file in Base64 |

Links have to start with `http://` or `https://`. Entries without a name or a usable style are left out. The list takes every font to be as tall as the first.

A style is labelled with what its file name adds to the name of the typeface, so `Example Bold.ch8` is "Bold" and `Example.ch8` is "Regular".

## ZX Origins

`scripts/make-zx-origins-index.ts` generates the ZX Origins index from the pages of damieng.com and the `.ch8` files. It stops without writing if a font is missing or has the wrong size. Upload the result to the address in `LIBRARIES`. Do not commit it, because the fonts may not be redistributed and this repository is public.
