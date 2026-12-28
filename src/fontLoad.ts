// Font file loading — detects format by extension/magic bytes and returns unified FontConversionData.
// No DOM or Preact dependencies — pure TypeScript operating on ArrayBuffer/Uint8Array.

export class UnknownFormatError extends Error {
  constructor(filename: string) {
    super(`Unknown font format: ${filename}`)
    this.name = 'UnknownFormatError'
  }
}

import type { FontMeta, GlyphMeta } from './fileFormats/bdfParser'
import { parseBdf } from './fileFormats/bdfParser'
import { parsePsf, type PsfParseResult } from './fileFormats/psfParser'
import { parseYaff } from './fileFormats/yaffParser'
import { parseDraw } from './fileFormats/drawParser'
import { parseFzx } from './fileFormats/fzxParser'
import { openFnt, parseDosHeightFont } from './fileFormats/fntOpener'
import { isWindowsFnt, windowsFntCharset } from './fileFormats/windowsFntParser'
import { isComFormat, openCom, type ComFormatId } from './fileFormats/comOpener'
import { parsePcf } from './fileFormats/pcfParser'
import { parsePdbFont } from './fileFormats/pdbFontParser'
import { parseFonts4OS5 } from './fileFormats/fonts4os5Parser'
import { parseCh8 } from './fileFormats/ch8Format'
import { parse64c, parseC64Rom, parseMsxFont, screenFormat, type ScreenFormat } from './fileFormats/screenFontParser'
import { parseAmigaFont, isAmigaHunk } from './fileFormats/amigaFontParser'
import { parseBbc, isBbcFont } from './fileFormats/bbcParser'
import { parseSbit, isSbitFont } from './fileFormats/sbitParser'
import { pickTapFont } from './fileFormats/tapParser'
import { isFontDisk, parseFontDisk } from './fileFormats/diskParser'
import { parseCpcBasic } from './fileFormats/cpcBasicParser'
import { isGeosCvt, parseGeosCvt } from './fileFormats/geosParser'
import { type TileLayout, TILE_NAMES, detectTiles, glyphTileBytes, readTiles, tileStartChar } from './fileFormats/tiles'
import { type FokPalette, fokPalettes, parseFok } from './fileFormats/fok'
import { bdfCharsetMap } from './charsets'
import { bpr, glyphByteSize } from './bitUtils'
import type { FontColor } from './fontColor'

export interface FontConversionData {
  fontData: Uint8Array
  /** Color of each inked pixel. Absent for a mono font. */
  color?: FontColor
  glyphWidth: number
  glyphHeight: number
  startChar: number
  glyphCount: number
  baseline: number
  meta: FontMeta | null
  encodings: number[] | null
  glyphMeta: (GlyphMeta | null)[] | null
  populated: Set<number> | null
  fontName: string
  spacingMode: 'monospace' | 'proportional'
  detectedCharset: string
  useCalcMissing: boolean
  source?: string
  ascender?: number
  descender?: number
  tracking?: number
  xHeight?: number
  capHeight?: number
  c64Rom?: Uint8Array
  /** Every palette of the FOK file the font came from, so that saving can keep them. */
  fokPalettes?: FokPalette[]
}

export type InputFormat = ScreenFormat | 'bin' | TileLayout | ComFormatId

export interface LoadOptions {
  width?: number
  height?: number
  startChar?: number
  diskFont?: number
  prcFont?: number
  /** Read the file as this format instead of detecting it. */
  inputFormat?: InputFormat
  c64Bank?: 'upper' | 'mixed'
}

export function baseName(filename: string): string {
  const base = filename.replace(/^.*[\\/]/, '')
  return base.replace(/\.\w+$/i, '')
}

// --- Internal helpers ---

function layoutPsfGlyphs(psf: PsfParseResult): {
  fontData: Uint8Array
  startChar: number
  populated: Set<number> | null
} {
  const bpg = glyphByteSize(psf.glyphWidth, psf.glyphHeight)

  if (psf.unicodeMap && psf.unicodeMap.size > 0) {
    let minCp = 0x7fffffff, maxCp = 0
    for (const cp of psf.unicodeMap.keys()) {
      if (cp < minCp) minCp = cp
      if (cp > maxCp) maxCp = cp
    }
    const totalSlots = maxCp - minCp + 1
    if (totalSlots > 65536) throw new Error(`PSF unicode mapping range too large (${minCp}..${maxCp}, ${totalSlots} slots). Maximum is 65536 glyphs.`)
    const out = new Uint8Array(totalSlots * bpg)
    const populated = new Set<number>()
    for (const [cp, glyphIdx] of psf.unicodeMap) {
      const srcOff = glyphIdx * bpg
      const idx = cp - minCp
      out.set(psf.fontData.subarray(srcOff, srcOff + bpg), idx * bpg)
      populated.add(idx)
    }
    return { fontData: out, startChar: minCp, populated }
  }

  return { fontData: psf.fontData, startChar: 0, populated: null }
}

function populatedFromGlyphMeta(glyphMeta: (GlyphMeta | null)[]): Set<number> {
  const populated = new Set<number>()
  for (let j = 0; j < glyphMeta.length; j++) {
    if (glyphMeta[j] !== null) populated.add(j)
  }
  return populated
}

function detectPropSpacing(glyphMeta: (GlyphMeta | null)[] | null, glyphWidth: number): boolean {
  return glyphMeta?.some(gm => gm?.dwidth && gm.dwidth[0] >= 0 && gm.dwidth[0] !== glyphWidth) ?? false
}

function detectBdfCharset(meta: FontMeta | null): string {
  if (meta?.properties) {
    const reg = meta.properties.CHARSET_REGISTRY ?? ''
    const enc = meta.properties.CHARSET_ENCODING ?? ''
    if (reg) {
      const mapped = bdfCharsetMap[`${reg}-${enc}`]
      if (mapped) return mapped
    }
  }
  return 'iso8859_1'
}

/** Build a FontConversionData with defaults, auto-computing glyphCount from fontData dimensions. */
function makeResult(
  fields: Partial<FontConversionData> & Pick<FontConversionData, 'fontData' | 'glyphWidth' | 'glyphHeight' | 'startChar' | 'fontName'>,
): FontConversionData {
  const bpg = glyphByteSize(fields.glyphWidth, fields.glyphHeight)
  return {
    glyphCount: bpg > 0 ? Math.floor(fields.fontData.length / bpg) : 0,
    baseline: fields.glyphHeight - 1,
    meta: null,
    encodings: null,
    glyphMeta: null,
    populated: null,
    spacingMode: 'monospace',
    detectedCharset: 'iso8859_1',
    useCalcMissing: false,
    ...fields,
  }
}

export function loadPrcFonts(buf: ArrayBuffer): FontConversionData[] {
  return parseFonts4OS5(buf).map(font => makeResult({
    ...font,
    spacingMode: detectPropSpacing(font.glyphMeta, font.glyphWidth) ? 'proportional' : 'monospace',
    detectedCharset: 'palmos', useCalcMissing: true,
  }))
}

// --- Main loader ---

export function loadFontFile(
  filename: string,
  buf: ArrayBuffer,
  options?: LoadOptions,
): FontConversionData {
  const lower = filename.toLowerCase()
  const name = baseName(filename)
  if (options?.diskFont !== undefined && !isFontDisk(lower)) {
    throw new Error('--disk-font requires an SSD, DSK or MGT image')
  }
  if (options?.prcFont !== undefined && !lower.endsWith('.prc'))
    throw new Error('--prc-font requires a Fonts4OS5 PRC file')
  if (lower.endsWith('.prc')) {
    const fonts = loadPrcFonts(buf)
    const selected = fonts[(options?.prcFont ?? 1) - 1]
    if (!selected) throw new Error(`Choose --prc-font from 1 to ${fonts.length}`)
    return selected
  }
  const w = options?.width ?? 8
  const h = options?.height ?? 8

  const input = options?.inputFormat ?? screenFormat(lower, buf)
  if (options?.c64Bank && input !== 'c64rom') throw new Error('--c64-bank requires a C64 character ROM')
  if (input === 'c64rom') {
    const banks = parseC64Rom(buf)
    const selected = banks.find(f => f.detectedCharset === (options?.c64Bank === 'mixed' ? 'c64' : 'c64upper'))!
    return makeResult({ ...selected, fontName: name, c64Rom: new Uint8Array(buf) })
  }
  if (input === 'c64mixed' || input === 'c64upper') {
    const result = parse64c(buf, input === 'c64upper' ? 'c64upper' : 'c64')
    return makeResult({ ...result, fontName: name })
  }
  if (input === 'msx') return makeResult({ ...parseMsxFont(buf), fontName: name })
  if (input === 'bin' || lower.endsWith('.bin')) {
    return makeResult({
      fontData: parseCh8(buf, glyphByteSize(w, h)), glyphWidth: w, glyphHeight: h,
      startChar: options?.startChar ?? 0, fontName: name,
    })
  }

  const chosenTiles = input === 'gb' || input === 'nes' ? input : undefined
  const tiles = chosenTiles || !options?.inputFormat ? detectTiles(lower, new Uint8Array(buf)) : null
  // Nothing says where a Game Boy ROM keeps its tiles, so reading one has to be asked for
  const layout = chosenTiles ?? (/\.gbc?$/.test(lower) ? undefined : tiles?.layout)
  if (layout) {
    const grid = { wide: bpr(w), high: Math.ceil(h / 8) }
    const data = new Uint8Array(buf, tiles?.skip ?? 0)
    if (data.length < glyphTileBytes(grid)) throw new Error(`${filename} is too small to hold a glyph`)
    const font = readTiles(data, layout, grid)
    return makeResult({
      ...font, startChar: options?.startChar ?? tileStartChar(font.glyphCount),
      meta: { format: TILE_NAMES[layout], properties: {} }, fontName: name,
    })
  }

  const comFormat = isComFormat(input) ? input : undefined
  if (comFormat || lower.endsWith('.com')) {
    const { id, charset, fonts } = openCom(buf, comFormat)
    return makeResult({ detectedCharset: charset, ...fonts[0], fontName: fonts[0].fontName ?? name, source: id })
  }

  if (lower.endsWith('.draw')) {
    const result = parseDraw(new TextDecoder().decode(buf))
    return makeResult({
      ...result, fontName: name,
    })
  }

  if (lower.endsWith('.yaff')) {
    const result = parseYaff(new TextDecoder().decode(buf))
    return makeResult({
      ...result, fontName: result.name || name,
      spacingMode: result.glyphMeta ? 'proportional' : 'monospace',
    })
  }

  if (lower.endsWith('.bdf')) {
    const result = parseBdf(new TextDecoder().decode(buf))
    return makeResult({
      ...result,
      populated: populatedFromGlyphMeta(result.glyphMeta),
      fontName: result.meta.family || name,
      spacingMode: detectPropSpacing(result.glyphMeta, result.glyphWidth) ? 'proportional' : 'monospace',
      detectedCharset: detectBdfCharset(result.meta), useCalcMissing: true,
    })
  }

  if (lower.endsWith('.psf') || lower.endsWith('.psfu')) {
    const result = parsePsf(buf)
    const layout = layoutPsfGlyphs(result)
    return makeResult({
      fontData: layout.fontData, glyphWidth: result.glyphWidth, glyphHeight: result.glyphHeight,
      meta: { format: `PSF${result.version}`, properties: {} },
      startChar: layout.startChar, populated: layout.populated, fontName: name,
    })
  }

  if (lower.endsWith('.fzx')) {
    const result = parseFzx(buf)
    return makeResult({
      ...result, fontName: name, spacingMode: 'proportional', tracking: result.tracking,
    })
  }

  // Some .fon files are a bare FNT resource, without the library around it
  if (lower.endsWith('.fnt') || (lower.endsWith('.fon') && isWindowsFnt(buf))) {
    const result = openFnt(buf)
    const meta = result.source === 'atari8bit' ? { format: 'Atari 8-Bit', properties: {} }
      : result.source === 'gdos' ? { ...result.meta, format: 'Atari ST GDOS' }
      : result.meta
    return makeResult({
      ...result, meta,
      fontName: (result.meta as { family?: string } | null)?.family || name,
      spacingMode: detectPropSpacing(result.glyphMeta, result.glyphWidth) ? 'proportional' : 'monospace',
      detectedCharset: result.source === 'atari8bit' ? 'atari'
        : result.source === 'gdos' || result.source === 'atarist' ? 'atarist'
        : result.source === 'vfont' || result.source === 'dos' ? 'cp437'
        : (result.source === 'windows' && windowsFntCharset(result.meta)) || 'iso8859_1',
      useCalcMissing: true, source: result.source,
      ascender: result.source === 'gdos' ? result.ascender : undefined,
      descender: result.source === 'gdos' ? result.descender : undefined,
    })
  }

  // No `source`: the extension leaves no doubt that this is a DOS font, so the
  // app need not ask about MSX as it does for an 8-row .fnt
  const dosFont = parseDosHeightFont(lower, buf)
  if (dosFont) return makeResult({ ...dosFont, fontName: name, detectedCharset: 'cp437', useCalcMissing: true })

  if (lower.endsWith('.pcf')) {
    const result = parsePcf(buf)
    return makeResult({
      ...result,
      populated: populatedFromGlyphMeta(result.glyphMeta),
      fontName: result.meta.family || name,
      spacingMode: detectPropSpacing(result.glyphMeta, result.glyphWidth) ? 'proportional' : 'monospace',
      detectedCharset: detectBdfCharset(result.meta), useCalcMissing: true,
    })
  }

  if (lower.endsWith('.pdb')) {
    const result = parsePdbFont(buf)
    return makeResult({
      ...result, fontName: result.meta?.family || name,
      spacingMode: detectPropSpacing(result.glyphMeta, result.glyphWidth) ? 'proportional' : 'monospace',
      detectedCharset: 'palmos', useCalcMissing: true,
    })
  }

  // TTF/OTF files
  if (lower.endsWith('.ttf') || lower.endsWith('.otf')) {
    if (!isSbitFont(buf))
      throw new Error('This TTF/OTF font contains only vector outlines — no embedded bitmaps found')
    const result = parseSbit(buf)
    // Use the largest strike for single-font loading
    const strike = result.strikes[result.strikes.length - 1]
    return makeResult({
      fontData: strike.fontData, glyphWidth: strike.glyphWidth, glyphHeight: strike.glyphHeight,
      startChar: strike.startChar, baseline: strike.baseline,
      meta: strike.meta, glyphMeta: strike.glyphMeta, populated: strike.populated,
      fontName: result.fontName || name,
      spacingMode: strike.spacingMode, useCalcMissing: true,
    })
  }

  if (isFontDisk(lower)) {
    const { fonts } = parseFontDisk(filename, buf)
    const best = options?.diskFont === undefined
      ? fonts.reduce((a, b) => a.fontData.length >= b.fontData.length ? a : b)
      : fonts[options.diskFont - 1]
    if (!best) throw new Error(`Disk font index out of range (1-${fonts.length})`)
    return makeResult({
      ...best, glyphWidth: 8, glyphHeight: 8,
    })
  }

  if (lower.endsWith('.bas')) {
    return makeResult({
      ...parseCpcBasic(new Uint8Array(buf)), glyphWidth: 8, glyphHeight: 8,
      fontName: name, detectedCharset: 'cpc',
    })
  }

  // The app opens the font in every palette, as a container
  if (lower.endsWith('.fok')) {
    const fonts = parseFok(buf)
    return makeResult({ ...fonts[0], fontName: fonts[0].fontName || name, fokPalettes: fokPalettes(fonts) })
  }

  if (lower.endsWith('.bbc')) {
    const result = parseBbc(buf)
    return makeResult({
      fontData: result.fontData, glyphWidth: 8, glyphHeight: 8,
      startChar: result.startChar, baseline: 7,
      populated: result.populated, fontName: name,
      detectedCharset: 'bbc',
    })
  }

  // Magic-byte detection only for files without an extension
  const ext = lower.includes('.') ? lower.slice(lower.lastIndexOf('.')) : ''
  if (!ext) {
    if (isBbcFont(buf)) {
      const result = parseBbc(buf)
      return makeResult({
        fontData: result.fontData, glyphWidth: 8, glyphHeight: 8,
        startChar: result.startChar, baseline: 7,
        populated: result.populated, fontName: name,
        detectedCharset: 'bbc',
      })
    }
  }

  // ZX Spectrum TAP — largest font-sized CODE block (multiple fonts open as
  // a container in the app; the CLI takes the best candidate)
  if (lower.endsWith('.tap')) {
    const entry = pickTapFont(new Uint8Array(buf))
    if (!entry) {
      throw new Error('No font-sized CODE blocks (768/1024/2048 bytes) found in TAP file')
    }
    return makeResult({
      fontData: entry.fontData, glyphWidth: 8, glyphHeight: 8,
      startChar: 0, baseline: 7, fontName: name,
      detectedCharset: 'zx',
    })
  }

  // C64 GEOS font — CVT container; the app opens every point size as a
  // container, the CLI takes the smallest (most bitmap-friendly) size. Files
  // off a GEOS disk usually have no extension.
  if (lower.endsWith('.cvt') || isGeosCvt(new Uint8Array(buf))) {
    const sets = parseGeosCvt(new Uint8Array(buf))
    if (sets.length === 0) {
      throw new Error('GEOS CVT file contains no glyph data')
    }
    const set = sets.reduce((best, s) => (s.size < best.size ? s : best), sets[0])
    return makeResult({
      fontData: set.fontData, glyphWidth: set.glyphWidth, glyphHeight: set.glyphHeight,
      startChar: 0x20, baseline: set.baseline, fontName: name,
      glyphMeta: set.glyphMeta, populated: set.populated,
      spacingMode: 'proportional',
    })
  }

  // Raw .ch8 format
  if (lower.endsWith('.ch8')) {
    return makeResult({
      fontData: parseCh8(buf, glyphByteSize(w, h)), glyphWidth: w, glyphHeight: h,
      startChar: options?.startChar ?? 32, fontName: name,
      detectedCharset: 'zx',
    })
  }

  // Amiga fonts are named by size ("10", "15"), with a colour count added for
  // colour fonts ("60.16C"), so only the hunk header identifies them
  if (isAmigaHunk(buf)) {
    const result = parseAmigaFont(buf)
    return makeResult({
      ...result, fontName: result.meta?.family || name,
      spacingMode: detectPropSpacing(result.glyphMeta, result.glyphWidth) ? 'proportional' : 'monospace',
      detectedCharset: 'amiga', useCalcMissing: true,
    })
  }

  throw new UnknownFormatError(filename)
}
