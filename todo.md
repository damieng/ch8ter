# Ch8ter TODO

Open items only. Finished ones are in the git history.

## Before 1.0

- [ ] **Check exports in other software**: open TTF, OTF, WOFF, UFO and Glyphs files outside Ch8ter, in mono and color.
- [ ] **Try Restyle Font by hand**: random recipes find no crashes or damaged fonts, but the window itself has not been reviewed.

## Code

- [ ] **Update build tools**: `pnpm audit` lists advisories in development packages, one of them critical in Vite for dev servers open to the network. None are in packages that ship.
- [ ] **`remapFontForCharset()` is about 140 lines** in `store.ts`, with several passes. It has tests now, so it is safer to split up.
- [ ] **`charsets.ts` is 660 lines**, mostly codepage tables that could be data files.
