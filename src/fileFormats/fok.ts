// FOK files from FoaK ("Font of all Knowledge"), a font editor for the ZX
// Spectrum Next: 128 8×8 glyphs at 4 bits per pixel, and one or more palettes
// that recolor all of them. Little-endian.
//
//   [0..2]     "FOK"
//   [3]        version (1)
//   [4]        0
//   [5..12]    ID of the program that wrote the file
//   [13..32]   font name
//   [33]       0
//   [34]       number of palettes
//   [35..36]   1-bit mask: bit n is set when color n is ink in a 1-bit font
//   [37..4132] glyphs from character 0, 32 bytes each, left pixel in the high bits
//   then:      palettes of 40 bytes: an 8-byte name and 16 words of RRRGGGBBB
//
// FoaK's own files have one more palette than the count says, with no name.
// Its published description disagrees with them; see docs/formats/FOK.md.

import { getBit, setBit } from '../bitUtils'
import { nextColor } from '../colorSystems'
import { type FontColor, type PaletteColor, TRANSPARENT, entryRgba, inkIndex, packIndices, rgbaFromHex, unpackIndices } from '../fontColor'
import type { FontWriteData } from '../fontSave'
import type { FontMeta } from './bdfParser'
import { requireCharsInRange } from './glyphUtils'

export const FOK_FORMAT = 'FoaK'

const VERSION = 1
/** Program IDs: ours, and those of the FoaK versions whose files are known to look like this. */
const OWN_ID = 'Ch8ter'
const FOAK_ID = /^FoaK00..$/
const GLYPHS = 128
const PIXELS = GLYPHS * 64
const BITMAP_AT = 37
const PALETTES_AT = BITMAP_AT + PIXELS / 2
const PALETTE_BYTES = 40
const NAME_BYTES = 8
/** Colors besides 0, which is transparent. */
const MAX_INK = 15

/** A palette, with a transparent entry 0. */
export interface FokPalette {
  name: string
  colors: PaletteColor[]
}

/** The font in one of the file's palettes. */
export interface FokFont {
  /** Empty when the file has none. */
  fontName: string
  /** Name of the palette. */
  label: string
  fontData: Uint8Array
  color: FontColor
  glyphWidth: 8
  glyphHeight: 8
  startChar: 0
  glyphCount: number
  baseline: number
  meta: FontMeta
  detectedCharset: 'zx'
}

function readText(bytes: Uint8Array, at: number, size: number): string {
  const raw = bytes.subarray(at, at + size)
  // FoaK leaves the end of a longer old name after the 0
  const end = raw.indexOf(0)
  return String.fromCharCode(...(end < 0 ? raw : raw.subarray(0, end))).trim()
}

function writeText(bytes: Uint8Array, at: number, size: number, text: string) {
  bytes.set(Array.from(text, c => c.charCodeAt(0) < 256 ? c.charCodeAt(0) : 0x3f).slice(0, size), at)
}

function fromNext(value: number): PaletteColor {
  return { rgba: rgbaFromHex(nextColor(value)) }
}

/** The nearest color on the Next, which has no opacity. Text is white there, so its shades become grays. */
function toNext(entry: PaletteColor): number {
  const rgba = entryRgba(entry, 0xffffffff)
  const level = entry.text ? (rgba & 255) / 255 : 1
  const channel = (shift: number) => Math.round((rgba >>> shift & 255) * level * 7 / 255)
  return channel(24) << 6 | channel(16) << 3 | channel(8)
}

const maskOf = (slots: Iterable<number>) => [...slots].reduce((mask, slot) => mask | 1 << slot, 0) & 0xfffe

/** Read the font once for each of its palettes. */
export function parseFok(buf: ArrayBuffer): FokFont[] {
  const bytes = new Uint8Array(buf)
  const view = new DataView(buf)
  if (bytes.length < 4 || readText(bytes, 0, 3) !== 'FOK') throw new Error('Not a FOK file')
  if (bytes[3] !== VERSION) throw new Error(`FOK version ${bytes[3]} is not supported`)
  const id = readText(bytes, 5, 8)
  if (id !== OWN_ID && !FOAK_ID.test(id)) throw new Error(`FOK files written by "${id}" are not supported`)
  if (bytes.length < PALETTES_AT + PALETTE_BYTES) throw new Error('The FOK file is cut short')
  const count = bytes[34]
  if (!count) throw new Error('The FOK file has no palettes')
  if (bytes.length < PALETTES_AT + count * PALETTE_BYTES) throw new Error('The FOK file is cut short')

  const pixels = unpackIndices(bytes.subarray(BITMAP_AT, PALETTES_AT), 4, PIXELS)
  const fontData = new Uint8Array(GLYPHS * 8)
  pixels.forEach((index, i) => { if (index) setBit(fontData, i >> 3, i & 7) })
  const used = new Set(pixels)
  const highest = Math.max(1, ...used)

  const fontName = readText(bytes, 13, 20)
  const mask = view.getUint16(35, true)
  return Array.from({ length: count }, (_, i) => {
    const at = PALETTES_AT + i * PALETTE_BYTES
    const values = Array.from({ length: MAX_INK + 1 }, (_, n) => view.getUint16(at + NAME_BYTES + n * 2, true))
    // Entries that were never set are black
    while (values.length - 1 > highest && !values[values.length - 1]) values.pop()
    const label = readText(bytes, at, NAME_BYTES) || `Palette ${i + 1}`
    const properties: Record<string, string> = { FOK_PALETTE: label }
    // Otherwise every color is ink, and that should include any that are added
    if (mask !== maskOf(used)) properties.FOK_MASK = mask.toString(16).padStart(4, '0')
    return {
      fontName, label, fontData,
      color: { pixels, palette: [TRANSPARENT, ...values.slice(1).map(fromNext)] },
      glyphWidth: 8, glyphHeight: 8, startChar: 0, glyphCount: GLYPHS, baseline: 7,
      meta: { format: FOK_FORMAT, family: fontName || undefined, properties },
      detectedCharset: 'zx',
    }
  })
}

/** All the palettes of a file, from the fonts it opened as. */
export function fokPalettes(fonts: { meta?: FontMeta | null; color?: FontColor | null }[]): FokPalette[] {
  return fonts.flatMap(({ meta, color }) => color ? [{ name: meta?.properties.FOK_PALETTE ?? '', colors: color.palette }] : [])
}

/**
 * Which of the file's palettes a font is in, or -1. Drawing with a new color
 * adds it to the end. Any other change to a font's palette can renumber its
 * pixels, and then the file's other palettes no longer fit them.
 */
function findPalette(palettes: FokPalette[], colors: PaletteColor[], name?: string): number {
  const fits = palettes.map(p => p.colors.every((c, i) => c.rgba === colors[i]?.rgba))
  const named = palettes.findIndex((p, i) => fits[i] && p.name === name)
  return named < 0 ? fits.indexOf(true) : named
}

/**
 * The number each color gets in the file. They keep the ones they have, except
 * that any above 15 take numbers no pixel uses, black ones first.
 */
function assignSlots(used: number[], palette: PaletteColor[]): Map<number, number> {
  if (used.length > MAX_INK) {
    throw new Error(`FOK files hold ${MAX_INK} colors besides the background, and this font uses ${used.length}. Merge some of its colors first.`)
  }
  const isSet = (slot: number) => palette[slot] && toNext(palette[slot]) ? 1 : 0
  const free = Array.from({ length: MAX_INK }, (_, i) => i + 1).filter(i => !used.includes(i)).sort((a, b) => isSet(a) - isSet(b))
  return new Map(used.map(index => [index, index <= MAX_INK ? index : free.shift()!]))
}

/** Write characters 0 to 127, with the other palettes of the file the font came from when they still fit it. */
export function writeFok(font: FontWriteData): Uint8Array {
  const { fontData, glyphWidth, glyphHeight, startChar, glyphCount, color, meta, fontName, fokPalettes: known = [] } = font
  if (glyphWidth !== 8 || glyphHeight !== 8) throw new Error('FOK files need 8×8 glyphs.')
  requireCharsInRange(font, 0, GLYPHS - 1, FOK_FORMAT)

  const indices = new Uint8Array(PIXELS)
  for (let code = Math.max(0, startChar); code < Math.min(GLYPHS, startChar + glyphCount); code++) {
    for (let i = 0; i < 64; i++) {
      const source = (code - startChar) * 64 + i
      if (getBit(fontData, source >> 3, source & 7)) indices[code * 64 + i] = color ? inkIndex(color, source) : 1
    }
  }

  const palette = color?.palette ?? [TRANSPARENT, { rgba: 0xffffffff }]
  const used = [...new Set(indices)].filter(Boolean).sort((a, b) => a - b)
  const slots = assignSlots(used, palette)
  const values = new Uint16Array(MAX_INK + 1)
  for (let i = 1; i < values.length && i < palette.length; i++) values[i] = toNext(palette[i])
  for (const [index, slot] of slots) values[slot] = toNext(palette[index])

  const name = meta?.properties.FOK_PALETTE
  const own = findPalette(known, palette, name)
  const added = own < 0 ? [] : used.filter(i => i >= known[own].colors.length).map(i => slots.get(i)!)
  const palettes = own < 0 ? [{ name: name || 'Default', values }] : known.map((p, i) => {
    if (i === own) return { name: name || p.name, values }
    const others = Uint16Array.from(values, (_, n) => n && p.colors[n] ? toNext(p.colors[n]) : 0)
    // A color drawn since is the same in every palette, unless one has another color there
    for (const slot of added) others[slot] ||= values[slot]
    return { name: p.name, values: others }
  })

  const out = new Uint8Array(PALETTES_AT + (palettes.length + 1) * PALETTE_BYTES)
  const view = new DataView(out.buffer)
  writeText(out, 0, 3, 'FOK')
  out[3] = VERSION
  writeText(out, 5, 8, OWN_ID)
  writeText(out, 13, 20, fontName)
  out[34] = palettes.length
  const mask = parseInt(meta?.properties.FOK_MASK ?? '', 16)
  view.setUint16(35, isNaN(mask) ? maskOf(slots.values()) : mask | maskOf(added), true)
  out.set(packIndices(indices.map(i => slots.get(i) ?? 0), 4), BITMAP_AT)
  palettes.forEach((p, i) => {
    const at = PALETTES_AT + i * PALETTE_BYTES
    writeText(out, at, NAME_BYTES, p.name)
    p.values.forEach((value, n) => view.setUint16(at + NAME_BYTES + n * 2, value, true))
  })
  // The unnamed palette at the end of FoaK's own files, which holds nothing but this
  view.setUint16(PALETTES_AT + palettes.length * PALETTE_BYTES + NAME_BYTES + 2, 1, true)
  return out
}
