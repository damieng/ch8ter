// The names inside font files: renaming a font's metadata, and the text
// encoding of formats that hold names as bytes.

import type { FontMeta } from './bdfParser'

/** Windows and Palm OS store names in this encoding, which TextEncoder can't write. */
const windows1252 = new TextDecoder('windows-1252')
const byteOf = new Map(Array.from({ length: 256 }, (_, byte) => [windows1252.decode(Uint8Array.of(byte)), byte]))

/** Encode a name as Windows-1252, with "?" for the characters it lacks. */
export function encodeName(name: string): Uint8Array {
  return Uint8Array.from([...name.normalize('NFC')], ch => byteOf.get(ch) ?? 0x3F)
}

/** Decode a name up to its NUL terminator, if it has one. */
export function decodeName(bytes: Uint8Array): string {
  const end = bytes.indexOf(0)
  return windows1252.decode(end < 0 ? bytes : bytes.subarray(0, end))
}

/** Put a new name wherever the metadata holds the font's family. */
export function renameMeta(meta: FontMeta, name: string): FontMeta {
  // An X11 name has 14 fields, such as -misc-fixed-medium-r-normal--13-120-75-75-c-80-iso8859-1
  const fields = meta.fontName?.split('-')
  const isXlfd = fields?.length === 15 && fields[0] === ''
  if (isXlfd) fields[2] = name.replace(/[-?*,"]/g, ' ')
  const fontName = isXlfd ? fields.join('-') : meta.fontName === meta.family ? name : meta.fontName
  const properties = { ...meta.properties }
  if ('FAMILY_NAME' in properties) properties.FAMILY_NAME = name
  if (fontName && properties.FONT === meta.fontName) properties.FONT = fontName
  return { ...meta, family: name, fontName, properties }
}
