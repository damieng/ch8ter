// Font file saving logic used by both the web UI and CLI.
// No DOM or Preact dependencies — pure TypeScript operating on ArrayBuffer/Uint8Array.

import type { FontMeta, GlyphMeta } from './fileFormats/bdfParser'
import type { FontConversionData } from './fontLoad'
import type { FontColor } from './fontColor'
import { inkLevels } from './fileFormats/inkLevels'

/** Shared parameter interface accepted by all font format writers. */
export interface FontWriteData {
  fontData: Uint8Array
  glyphWidth: number
  glyphHeight: number
  startChar: number
  glyphCount: number
  baseline: number
  meta: FontMeta | null
  glyphMeta: (GlyphMeta | null)[] | null
  fontName: string
  ascender?: number
  descender?: number
  tracking?: number
  detectedCharset?: string
  encodings?: number[] | null
  c64Rom?: Uint8Array
  color?: FontColor
}

import { writeBdf } from './fileFormats/bdfWriter'
import { writePsf } from './fileFormats/psfWriter'
import { writeYaff } from './fileFormats/yaffWriter'
import { writeDraw } from './fileFormats/drawWriter'
import { writeFzx } from './fileFormats/fzxWriter'
import { writeGdosFont } from './fileFormats/gdosFontWriter'
import { exportCpm } from './fileFormats/cpmExport'
import { writePcf } from './fileFormats/pcfWriter'
import { writeBbc } from './fileFormats/bbcWriter'
import { writeEgaCom } from './fileFormats/egaComWriter'
import { writeAtari8Bit } from './fileFormats/atari8BitWriter'
import { writePdbFont } from './fileFormats/pdbFontWriter'
import { writeOpenType } from './fileFormats/openType'
import { writeUfo } from './fileFormats/ufoWriter'
import { writeGlyphs } from './fileFormats/glyphsWriter'
import { ttfToWoff } from './fileFormats/woffExport'
import { writeFonts4OS5 } from './fileFormats/fonts4os5Writer'
import { writeWindowsFnt } from './fileFormats/windowsFntWriter'
import { writeCpi } from './fileFormats/cpiWriter'
import { writeFon } from './fileFormats/fonWriter'
import { writeGeosCvt } from './fileFormats/geosWriter'
import { write64c } from './fileFormats/c64Writer'
import { screenBitmap, writeC64Rom, writeMsxBsave } from './fileFormats/screenFontWriter'
import { writeTap } from './fileFormats/tapWriter'
import { writeDsk, writeMgt, writeSsd } from './fileFormats/diskWriter'
import { writeCpcBasic } from './fileFormats/cpcBasicWriter'
import { keepsTileColors, writeTiles } from './fileFormats/tiles'
import { writePsf1 } from './fileFormats/psfWriter'
import { writeLhaArchive } from './containers/lhaWriter'
import { buildAmigaFontDirectory } from './fileFormats/amigaFontWriter'

/** Formats whose output is text (useful for setting Blob MIME type). */
export const TEXT_FORMATS = new Set(['bdf', 'yaff', 'draw', 'bas', 'glyphs'])

/** Writers that keep a font's colors. The rest write its shape alone. */
export const COLOR_FORMATS = new Set(['bmfont', 'amiga', 'ttf', 'otf', 'cff', 'cff2', 'otsvg', 'woff', 'ufo', 'ufoz', 'glyphs'])

/** Writers that keep the shades of a single ink, and no other color. */
export const GRAY_FORMATS = new Set(['bdf', 'yaff'])

/** Writers that keep the numbers of three colors, but not the colors themselves. */
export const TILE_FORMATS = new Set(['gb', 'nes'])

/** Color writers that keep every palette of a font. The rest write the one in use. */
export const PALETTE_FORMATS = new Set(['ttf', 'otf', 'cff', 'cff2', 'otsvg', 'woff', 'ufo', 'ufoz', 'glyphs'])

/** Whether the saved file holds all of these colors. */
export function keepsColor(format: string, color: FontColor): boolean {
  if (color.sets) return PALETTE_FORMATS.has(format)
  return COLOR_FORMATS.has(format) || (GRAY_FORMATS.has(format) && !!inkLevels(color)?.exact) ||
    (TILE_FORMATS.has(format) && keepsTileColors(color))
}

// WOFF compression is asynchronous in the browser and Node.
export async function saveFontFileAsync(ext: string, data: FontConversionData): Promise<Uint8Array | string> {
  const key = ext.toLowerCase().replace(/^\./, '')
  if (key === 'woff' || key === 'variablewoff') {
    const ttf = writeOpenType(data, key === 'woff' ? 'ttf' : 'variableTtf')
    return new Uint8Array(await ttfToWoff(ttf))
  }
  return saveFontFile(ext, data)
}

export function saveFontFile(ext: string, data: FontConversionData): Uint8Array | string {
  const e = ext.toLowerCase().replace(/^\./, '')

  switch (e) {
    case 'glyphs': return writeGlyphs(data)
    case 'ufo':
    case 'ufoz': return writeUfo(data)
    case 'otf': return new Uint8Array(writeOpenType(data, 'cff'))
    case 'ttf':
    case 'cff':
    case 'cff2': return new Uint8Array(writeOpenType(data, e))
    case 'otsvg': return new Uint8Array(writeOpenType(data, 'cff', true))
    case 'variablettf': return new Uint8Array(writeOpenType(data, 'variableTtf'))
    case 'variablecff2': return new Uint8Array(writeOpenType(data, 'variableCff2'))
    case 'bin':   return new Uint8Array(data.fontData)
    case 'ch8':
      if (data.glyphWidth !== 8 || data.glyphHeight !== 8) {
        throw new Error('ZX Spectrum CH8 export requires 8x8 fonts. Use .bin for other glyph sizes.')
      }
      return new Uint8Array(data.fontData)
    case 'bdf':   return writeBdf(data)
    case 'psf':   return writePsf(data)
    case 'yaff':  return writeYaff(data)
    case 'draw':  return writeDraw(data)
    case 'fzx':   return writeFzx(data)
    case 'fnt':   return writeGdosFont(data)
    case 'windows': return writeWindowsFnt(data)
    case 'pcf':   return writePcf(data)
    case 'pdb':   return writePdbFont(data)
    case 'prc':   return writeFonts4OS5(data)
    case 'amiga': {
      // Full Amiga installation as an LHA archive: the .font directory file
      // plus the size-suffixed hunk font in the standard FONTS: layout
      return writeLhaArchive(buildAmigaFontDirectory(data))
    }
    case 'atari8': return writeAtari8Bit(data)
    case 'ega':   return writeEgaCom(data)
    case 'bbc':   return writeBbc(data)
    case 'ssd':   return writeSsd(data)
    case 'bas':   return writeCpcBasic(data)
    case 'cpcdsk': return writeDsk(data, 'cpc')
    case 'dsk':   return writeDsk(data, 'plus3')
    case 'mgt':   return writeMgt(data)
    case 'com':   return exportCpm(data)
    case 'cpi':   return writeCpi(data)
    case 'fon':   return writeFon(data)
    case 'geos':  return writeGeosCvt(data)
    case '64c':   return write64c(data)
    case 'c64mixed': return write64c(data, 'c64')
    case 'c64upper': return write64c(data, 'c64upper')
    case 'c64rom': return writeC64Rom(data)
    case 'msx': return screenBitmap(data, 'msx')
    case 'msxbsave': return writeMsxBsave(data)
    case 'gb':
    case 'nes':   return writeTiles(data, e)
    case 'tap':   return writeTap(data)
    case 'psf1':  return writePsf1(data)
    default:
      throw new Error(`Unsupported output format: .${e}`)
  }
}
