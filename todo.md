# Ch8ter TODO

Open items only. Finished ones are in the git history.

## Before 1.0

- [ ] **Version and changelog**: `package.json` and `src/change-log.json` still say 0.12.0. The changelog needs color fonts, Restyle Font, font libraries, the new formats and the data loss fixes.
- [ ] **Baseline note for upgraders**: a font autosaved in 0.12.0 keeps its old baseline, which is now read differently. An Amiga font saved again ends up two rows out. Say in the changelog to reopen the original file.
- [ ] **Check exports in other software**: open TTF, OTF, WOFF, UFO and Glyphs files outside Ch8ter, in mono and color.
- [ ] **Try Restyle Font by hand**: random recipes find no crashes or damaged fonts, but the window itself has not been reviewed.
- [ ] **ZX Origins index**: upload the output of `scripts/make-zx-origins-index.ts` to `dl.damieng.com/fonts/zx-origins/index.json`, or Open → ZX Origins shows an error.
- [ ] **Shortcut help**: the arrow keys entry in `AppPane.tsx` repeats the arrows. It should say "Shift glyph pixels".
- [ ] **Package name**: `package.json` still says `webfonter`.
- [ ] **Page description and icon**: `index.html` has neither.
- [ ] **Tests before deploying**: a push to `main` goes live without running them (`deploy.yml`).

## Code

- [ ] **Update build tools**: `pnpm audit` lists advisories in development packages, one of them critical in Vite for dev servers open to the network. None are in packages that ship.
- [ ] **`remapFontForCharset()` is about 140 lines** in `store.ts`, with several passes. It has tests now, so it is safer to split up.
- [ ] **`charsets.ts` is 660 lines**, mostly codepage tables that could be data files.
