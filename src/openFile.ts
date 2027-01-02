// Format dispatch for dropped/opened files: decide what a file contains and
// describe it, without touching app state.
//
// This used to live inside AppPane.openFontBuffer, a 246-line function that
// mixed parsing, error dialogs, font creation and window management, and was
// untestable as a result. Everything a branch needs is now returned as a
// descriptor; the component only applies the result.

import type { FontConversionData } from './fontLoad'
import { loadFontFile, loadPrcFonts, UnknownFormatError } from './fontLoad'
import type { ContainerFont, ContainerMeta, FontContainer } from './store'
import type { Charset } from './charsets'
import { parseFon } from './fileFormats/fonParser'
import { isWindowsFnt, windowsFntCharset } from './fileFormats/windowsFntParser'
import { os2Charset } from './fileFormats/os2FontParser'
import { C64_ROM, parseC64Rom, screenFormat } from './fileFormats/screenFontParser'
import { parseCpi } from './fileFormats/cpiParser'
import { decompressCpx } from './fileFormats/cpxDecoder'
import { extractTapFonts } from './fileFormats/tapParser'
import { isFontDisk, parseFontDisk } from './fileFormats/diskParser'
import { isGeosCvt, parseGeosCvt } from './fileFormats/geosParser'
import { parseSbit, isSbitFont, type SbitStrike } from './fileFormats/sbitParser'
import { matchCom, type ComFont, type ComMatch } from './fileFormats/comOpener'
import { FOK_FORMAT, parseFok } from './fileFormats/fok'
import { detectTiles } from './fileFormats/tiles'
import { isBmFont } from './fileFormats/bmFontParser'
import { SHEET_FILE } from './fileFormats/pngImport'
import { glyphByteSize } from './bitUtils'

/** A font ready to be added, plus the codepage to remember as the default. */
export interface FontDescriptor {
  /** Display name to give the font. */
  name: string
  /** Parsed font, or an error for the caller to show. */
  result: FontConversionData
}

export type ContainerDescriptor = Omit<FontContainer, 'id'>

/** One way to read an ambiguous file, and what opening it that way gives. */
export interface FormatChoice {
  label: string
  outcome: OpenOutcome
}

/** What opening a file produced: fonts, a container, a choice of formats, an import prompt, or an error. */
export type OpenOutcome =
  /** One font to open directly (the generic path). */
  | { kind: 'font'; descriptor: FontDescriptor }
  /** Several fonts to open directly, sharing one codepage (.com images). */
  | { kind: 'fonts'; descriptors: FontDescriptor[]; charsetKey: Charset }
  /** Several fonts, shown as a container. */
  | { kind: 'container'; descriptor: ContainerDescriptor }
  /** The file fits several formats; the user picks which outcome to apply. */
  | { kind: 'choice'; name: string; choices: FormatChoice[] }
  /** Not a recognised font; hand it to the raw import dialog. */
  | { kind: 'raw'; name: string; buffer: ArrayBuffer }
  /** An image of glyphs, for the user to say how it is laid out. */
  | { kind: 'sheet'; name: string; buffer: ArrayBuffer }
  /** Nothing usable; show this to the user. */
  | { kind: 'error'; title: string; message: string }

/** Map Windows dfCharSet value to a codepage number for display. */
export function winCharsetToCodepage(cs: number): number {
  switch (cs) {
    case 0: return 1252    // ANSI
    case 177: return 1255  // HEBREW
    case 178: return 1256  // ARABIC
    case 161: return 1253  // GREEK
    case 162: return 1254  // TURKISH
    case 186: return 1257  // BALTIC
    case 204: return 1251  // RUSSIAN
    case 238: return 1250  // EASTEUROPE
    case 222: return 874   // THAI
    case 128: return 932   // SHIFTJIS
    case 129: return 949   // HANGUL
    case 134: return 936   // GB2312
    case 136: return 950   // CHINESEBIG5
    case 255: return 437   // OEM
    default: return 0      // DEFAULT/SYMBOL/unknown
  }
}

function error(title: string, e: unknown): OpenOutcome {
  return { kind: 'error', title, message: (e as Error).message }
}

/** Run a parser, turning a thrown error into an error outcome with `label`. */
function attempt(label: string, run: () => OpenOutcome): OpenOutcome {
  try {
    return run()
  } catch (e) {
    return error(label, e)
  }
}

function container(name: string, format: string, fonts: ContainerFont[], meta: ContainerMeta | null = null): OpenOutcome {
  return { kind: 'container', descriptor: { fileName: name, format, meta, fonts } }
}

function noFonts(title: string, message: string): OpenOutcome {
  return { kind: 'error', title, message }
}

/** Shared shape for a container entry that only some fields need. */
const EMPTY_DEVICE = { deviceName: '', deviceType: 1 } as const

// --- One function per format ---

/** .fon: NE executables containing the font resources of Windows or OS/2. */
function openFon(name: string, buf: ArrayBuffer): OpenOutcome {
  const result = parseFon(buf)
  const os2 = result.system === 'os2'
  const fonts: ContainerFont[] = result.fonts.map(f => ({
    label: `${f.fnt.glyphWidth}x${f.fnt.glyphHeight}`,
    codepage: os2 ? Number(f.fnt.meta.properties.CODEPAGE) : winCharsetToCodepage(parseInt(f.fnt.meta?.properties?.CHARSET ?? '1')),
    charsetKey: os2 ? os2Charset(Number(f.fnt.meta.properties.CODEPAGE)) : windowsFntCharset(f.fnt.meta),
    ...EMPTY_DEVICE,
    startChar: f.fnt.startChar,
    width: f.fnt.glyphWidth,
    height: f.fnt.glyphHeight,
    numChars: f.fnt.fontData.length / glyphByteSize(f.fnt.glyphWidth, f.fnt.glyphHeight),
    fontData: f.fnt.fontData,
    baseline: f.fnt.baseline,
    meta: f.fnt.meta,
    glyphMeta: f.fnt.glyphMeta,
    populated: f.fnt.populated,
    spacingMode: f.fnt.glyphMeta?.some(g => g?.dwidth && g.dwidth[0] >= 0 && g.dwidth[0] !== f.fnt.glyphWidth)
      ? 'proportional'
      : 'monospace',
  }))
  return container(name, os2 ? 'OS/2 FON' : 'Windows FON (NE)', fonts)
}

/** .cpx: UPX-compressed .cpi - decompress, then treat as .cpi. */
function openCpx(name: string, buf: ArrayBuffer): OpenOutcome {
  const cpiData = decompressCpx(new Uint8Array(buf))
  return describeOpenedFile(name.replace(/\.cpx$/i, '.cpi'), cpiData.buffer as ArrayBuffer)
}

/** .cpi: printer font containers. */
function openCpi(name: string, buf: ArrayBuffer): OpenOutcome {
  const result = parseCpi(buf)
  if (result.fonts.length === 0) {
    return noFonts(
      'No bitmap data',
      `${name} contains no bitmap font data.\n\nThis CPI file only contains escape sequences for selecting built-in printer fonts  —  there are no downloadable character bitmaps to edit.`,
    )
  }
  const fonts: ContainerFont[] = result.fonts.map(f => ({
    label: `CP${f.codepage} ${f.width}x${f.height} (${f.deviceName})`,
    codepage: f.codepage,
    deviceName: f.deviceName,
    deviceType: f.deviceType,
    startChar: 0,
    width: f.width,
    height: f.height,
    numChars: f.numChars,
    fontData: f.fontData,
  }))
  return container(name, `CPI (${result.variant})`, fonts, { properties: result.properties })
}

function openPrc(name: string, buf: ArrayBuffer): OpenOutcome {
  const fonts = loadPrcFonts(buf)
  if (fonts.length === 1) return { kind: 'font', descriptor: { name, result: fonts[0] } }
  const entries: ContainerFont[] = fonts.map(f => {
    const properties = f.meta!.properties
    const label = `${properties.PALM_STYLE} (${properties.PALM_DENSITY} dpi)`
    return {
      ...EMPTY_DEVICE,
      label, codepage: 0, charsetKey: 'palmos',
      width: f.glyphWidth, height: f.glyphHeight, startChar: f.startChar, numChars: f.glyphCount,
      fontData: f.fontData, glyphMeta: f.glyphMeta, populated: f.populated,
      baseline: f.baseline, spacingMode: f.spacingMode,
      meta: f.meta,
    }
  })
  return {
    kind: 'container',
    descriptor: {
      fileName: name, format: 'Palm OS Fonts4OS5', meta: null, fonts: entries,
      originalPrc: new Uint8Array(buf.slice(0)),
    },
  }
}

function openC64Rom(name: string, buf: ArrayBuffer): OpenOutcome {
  return container(name, C64_ROM, parseC64Rom(buf).map(bank => ({
    ...EMPTY_DEVICE, label: bank.meta.family, codepage: 0, charsetKey: bank.detectedCharset,
    width: 8, height: 8, startChar: 0, numChars: 256, baseline: bank.baseline,
    fontData: bank.fontData, meta: bank.meta,
  })))
}

function openDisk(name: string, buf: ArrayBuffer): OpenOutcome {
  const { format, fonts } = parseFontDisk(name, buf)
  return container(name, format, fonts.map(f => ({
    ...EMPTY_DEVICE,
    label: f.fontName,
    meta: { family: f.fontName, properties: {} },
    codepage: 0,
    width: 8,
    height: 8,
    startChar: f.startChar,
    numChars: f.fontData.length / 8,
    fontData: f.fontData,
    populated: f.populated,
    baseline: 7,
    charsetKey: f.detectedCharset,
  })))
}

/** .tap: ZX Spectrum tape images; font-sized CODE blocks. */
function openTap(name: string, buf: ArrayBuffer): OpenOutcome {
  const entries = extractTapFonts(new Uint8Array(buf))
  if (entries.length === 0) {
    return noFonts('No fonts in TAP', `${name} contains no font-sized CODE blocks (768/1024/2048 bytes of 8x8 glyphs).`)
  }
  const fonts: ContainerFont[] = entries.map(f => ({
    label: f.label,
    codepage: 0,
    ...EMPTY_DEVICE,
    startChar: 0,
    width: 8,
    height: 8,
    numChars: f.numChars,
    fontData: f.fontData,
    charsetKey: 'zx',
  }))
  return container(name, 'ZX Spectrum TAP', fonts)
}

/** .fok: ZX Spectrum Next fonts, one entry for each palette. */
function openFok(name: string, buf: ArrayBuffer): OpenOutcome {
  const fonts = parseFok(buf)
  if (fonts.length === 1) return { kind: 'font', descriptor: { name, result: loadFontFile(name, buf) } }
  return container(name, FOK_FORMAT, fonts.map(f => ({
    ...EMPTY_DEVICE,
    label: f.label,
    codepage: 0,
    startChar: f.startChar,
    width: f.glyphWidth,
    height: f.glyphHeight,
    numChars: f.glyphCount,
    fontData: f.fontData,
    color: f.color,
    baseline: f.baseline,
    meta: f.meta,
    charsetKey: f.detectedCharset,
  })))
}

/** .cvt: C64 GEOS fonts, one point size per VLIR record. */
function openCvt(name: string, buf: ArrayBuffer): OpenOutcome {
  const sets = parseGeosCvt(new Uint8Array(buf))
  if (sets.length === 0) {
    return noFonts('No fonts in CVT', `${name} contains no glyph data.`)
  }
  const fonts: ContainerFont[] = sets.map(s => ({
    label: s.size > 0 ? `${s.size} pt` : 'mega',
    codepage: 0,
    ...EMPTY_DEVICE,
    startChar: 0x20,
    width: s.glyphWidth,
    height: s.glyphHeight,
    numChars: s.populated.size,
    fontData: s.fontData,
    baseline: s.baseline,
    glyphMeta: s.glyphMeta,
    populated: s.populated,
    spacingMode: 'proportional',
    charsetKey: 'iso8859_1',
  }))
  return container(name, 'C64 GEOS font', fonts)
}

/** .ttf/.otf: only useful when they carry embedded bitmaps. */
function openTtf(name: string, buf: ArrayBuffer): OpenOutcome {
  if (!isSbitFont(buf)) {
    return noFonts(
      'No bitmap data',
      'This TTF/OTF font contains only vector outlines  —  no embedded bitmaps found.',
    )
  }
  const result = parseSbit(buf)
  if (result.strikes.length === 1) {
    // A single strike opens as a regular font
    return { kind: 'font', descriptor: { name, result: sbitStrikeToConversionData(result.strikes[0], name) } }
  }
  const fonts: ContainerFont[] = result.strikes.map(s => ({
    label: `${s.ppemX}×${s.ppemY}`,
    codepage: 0,
    ...EMPTY_DEVICE,
    startChar: s.startChar,
    width: s.glyphWidth,
    height: s.glyphHeight,
    numChars: s.populated.size,
    fontData: s.fontData,
    baseline: s.baseline,
    meta: s.meta,
    glyphMeta: s.glyphMeta,
    populated: s.populated,
    spacingMode: s.spacingMode,
  }))
  return container(name, 'TTF sbit', fonts)
}

/** .com: DOS/CP/M executables holding one or more fonts on a shared codepage. */
function openComFile(name: string, buf: ArrayBuffer): OpenOutcome {
  const choices = matchCom(buf).map(match => ({ label: match.label, outcome: comFonts(name, match) }))
  return choices.length === 1 ? choices[0].outcome : { kind: 'choice', name, choices }
}

function comFonts(name: string, match: ComMatch): OpenOutcome {
  return {
    kind: 'fonts',
    charsetKey: match.charset,
    descriptors: match.fonts.map(font => ({
      // Several fonts in one .com are told apart by their name or cell size
      name: match.fonts.length > 1 ? `${name} (${font.fontName ?? `${font.glyphWidth}×${font.glyphHeight}`})` : name,
      result: comFontToConversionData(font, match),
    })),
  }
}

/** .fnt BMFont descriptors need their texture pages dropped alongside. */
function bmFontHint(name: string): OpenOutcome {
  return noFonts(
    'BMFont descriptor',
    `${name} is an AngelCode BMFont descriptor.\n\nDrop the .fnt file together with its PNG or TGA texture page(s) to open it.`,
  )
}

// --- Dispatch table ---

interface FormatRoute {
  /** Short label used when the parser throws, e.g. "Failed to open CPI". */
  errorLabel: string
  /** Whether this route handles the file. */
  matches: (name: string, buf: ArrayBuffer) => boolean
  open: (name: string, buf: ArrayBuffer) => OpenOutcome
}

const ROUTES: FormatRoute[] = [
  { errorLabel: 'Failed to open Fonts4OS5 font', matches: n => n.endsWith('.prc'), open: openPrc },
  { errorLabel: 'Failed to open disk image', matches: isFontDisk, open: openDisk },
  { errorLabel: 'Failed to open FON', matches: (n, buf) => n.endsWith('.fon') && !isWindowsFnt(buf), open: openFon },
  { errorLabel: 'Failed to decompress CPX', matches: n => n.endsWith('.cpx'), open: openCpx },
  { errorLabel: 'Failed to open CPI', matches: n => n.endsWith('.cpi'), open: openCpi },
  { errorLabel: 'Failed to open TAP', matches: n => n.endsWith('.tap'), open: openTap },
  { errorLabel: 'Failed to open FOK', matches: n => n.endsWith('.fok'), open: openFok },
  // CVT files usually come off a GEOS disk without an extension
  { errorLabel: 'Failed to open GEOS font', matches: (n, buf) => n.endsWith('.cvt') || isGeosCvt(new Uint8Array(buf)), open: openCvt },
  { errorLabel: 'Failed to open TTF', matches: n => n.endsWith('.ttf') || n.endsWith('.otf'), open: openTtf },
  { errorLabel: 'Failed to open font', matches: n => n.endsWith('.com'), open: openComFile },
  // A BMFont descriptor is recognised by content, not just extension
  { errorLabel: 'Failed to open font', matches: (n, buf) => n.endsWith('.fnt') && isBmFont(buf), open: bmFontHint },
]

/**
 * Work out what `buf` contains, from the file name and its bytes.
 * Pure: no state is read or written, so the whole dispatch is testable.
 */
export function describeOpenedFile(name: string, buf: ArrayBuffer): OpenOutcome {
  const lower = name.toLowerCase()
  if (SHEET_FILE.test(lower)) return { kind: 'sheet', name, buffer: buf }
  const screen = screenFormat(lower, buf)
  if (screen === 'c64rom') return attempt('Failed to open C64 character ROM', () => openC64Rom(name, buf))
  const route = ROUTES.find(r => r.matches(lower, buf))
  if (route) return attempt(route.errorLabel, () => route.open(name, buf))

  // Headerless bitmaps and tiles need the user's dimensions before decoding in the editor.
  if (!screen && (lower.endsWith('.bin') || detectTiles(lower, new Uint8Array(buf)))) return { kind: 'raw', name, buffer: buf }

  // Nothing specific matched: hand it to the generic loader, which detects the
  // format from the bytes, or offer the raw import dialog if it recognises none
  try {
    return { kind: 'font', descriptor: { name, result: loadFontFile(name, buf) } }
  } catch (e) {
    if (e instanceof UnknownFormatError) return { kind: 'raw', name, buffer: buf }
    return error('Failed to open font', e)
  }
}

/** Adapt a single .com font to the shape the generic font path expects. */
function comFontToConversionData(result: ComFont, match: ComMatch): FontConversionData {
  const bpg = glyphByteSize(result.glyphWidth, result.glyphHeight)
  return {
    fontData: result.fontData,
    glyphWidth: result.glyphWidth,
    glyphHeight: result.glyphHeight,
    startChar: result.startChar,
    glyphCount: bpg > 0 ? Math.floor(result.fontData.length / bpg) : 0,
    baseline: result.baseline ?? result.glyphHeight - 1,
    meta: {
      format: match.label,
      properties: {},
    },
    encodings: null,
    glyphMeta: null,
    populated: result.populated ?? null,
    fontName: result.fontName ?? '',
    spacingMode: 'monospace',
    detectedCharset: result.detectedCharset ?? match.charset,
    useCalcMissing: false,
  }
}

/** Adapt one TTF sbit strike to the shape the generic font path expects. */
function sbitStrikeToConversionData(s: SbitStrike, name: string): FontConversionData {
  const bpg = glyphByteSize(s.glyphWidth, s.glyphHeight)
  return {
    fontData: s.fontData,
    glyphWidth: s.glyphWidth,
    glyphHeight: s.glyphHeight,
    startChar: s.startChar,
    glyphCount: bpg > 0 ? Math.floor(s.fontData.length / bpg) : 0,
    baseline: s.baseline,
    meta: s.meta,
    encodings: null,
    glyphMeta: s.glyphMeta,
    populated: s.populated,
    fontName: name,
    spacingMode: s.spacingMode,
    detectedCharset: 'iso8859_1',
    useCalcMissing: true,
  }
}
