// The formats a .com file can hold. The extension covers any DOS or CP/M
// program, so each format has to recognise its own loader. To support another
// one, add an entry to COM_FORMATS: dispatch, the format chooser, error
// messages and the CLI's --input-format all follow from it.

import type { Charset } from '../charsets'
import { AmbiguousFormatError, matchFormats, readAsFormat, type FormatCandidate, type FormatMatch } from './formatRouter'
import { isEgaCom, parseEgaCom } from './egaComParser'
import { isTsrCom, parseTsrCom } from './tsrComParser'
import { isCpmCom, parseCpm } from './cpmParser'
import { isFontManiaCom, parseFontManiaCom } from './fontManiaComParser'
import { isVfontCom, parseVfontCom } from './vfontComParser'
import { isFclCom, parseFclCom } from './fclComParser'

export interface ComFont {
  fontData: Uint8Array
  startChar: number
  glyphWidth: number
  glyphHeight: number
  /** Name stored in the file, which tells fonts of one size apart. */
  fontName?: string
  baseline?: number
  /** Set when the file defines only some of the glyphs. */
  populated?: Set<number>
  /** Set when the file records a codepage, which then replaces the format's own. */
  detectedCharset?: Charset
}

interface ComFormat<Id extends string> extends FormatCandidate<ComFont, Id> {
  charset: Charset
}

/** Infers the union of ids while checking each entry. */
const registry = <Id extends string>(formats: ComFormat<Id>[]) => formats

/** Earlier entries win when two formats read identical fonts from one file. */
export const COM_FORMATS = registry([
  { id: 'tsr', label: 'PC Magazine TSR', charset: 'cp437', accepts: isTsrCom, parse: parseTsrCom },
  { id: 'ega', label: 'EGA/VGA', charset: 'cp437', accepts: isEgaCom, parse: buf => [parseEgaCom(buf)] },
  { id: 'fontmania', label: 'Font Mania', charset: 'cp437', accepts: isFontManiaCom, parse: buf => [parseFontManiaCom(buf)] },
  { id: 'vfont', label: 'VFONT', charset: 'cp437', accepts: isVfontCom, parse: parseVfontCom },
  { id: 'fcl', label: 'HP Palmtop FCL', charset: 'cp437', accepts: isFclCom, parse: parseFclCom },
  { id: 'cpm', label: 'CP/M Plus', charset: 'cpm', accepts: isCpmCom, parse: buf => [parseCpm(buf)] },
])

export type ComFormatId = (typeof COM_FORMATS)[number]['id']

export interface ComMatch extends FormatMatch<ComFont, ComFormatId> {
  charset: Charset
}

export function isComFormat(id: string | undefined): id is ComFormatId {
  return COM_FORMATS.some(f => f.id === id)
}

function sameFont(a: ComFont, b: ComFont): boolean {
  return a.glyphWidth === b.glyphWidth && a.glyphHeight === b.glyphHeight && a.startChar === b.startChar
    && a.fontData.length === b.fontData.length && a.fontData.every((v, i) => v === b.fontData[i])
}

function withCharset(match: FormatMatch<ComFont, ComFormatId>): ComMatch {
  return { ...match, charset: COM_FORMATS.find(f => f.id === match.id)!.charset }
}

/** Every format that can read this .com file; throws if there are none. */
export function matchCom(buf: ArrayBuffer): ComMatch[] {
  return matchFormats(COM_FORMATS, buf, '.com file', sameFont).map(withCharset)
}

/** Open a .com file as `format`, or as the only format that fits it. */
export function openCom(buf: ArrayBuffer, format?: ComFormatId): ComMatch {
  if (format) return withCharset(readAsFormat(COM_FORMATS, buf, format))
  const matches = matchCom(buf)
  if (matches.length > 1) throw new AmbiguousFormatError(matches)
  return matches[0]
}
