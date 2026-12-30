// Parse AngelCode BMFont descriptors (.fnt).
//
// BMFont .fnt files come in text, XML and binary flavours; this supports text
// and binary. A descriptor references one or more PNG or TGA texture pages
// that hold the actual glyph pixels.

import { setBit, glyphByteSize } from '../bitUtils'
import type { FontColor } from '../fontColor'
import { allocGlyphs } from './glyphUtils'
import { indexColors, isSmoothedInk, TRANSPARENT_BACKGROUND } from './pngImport'

export interface BmFontChar {
  id: number       // unicode codepoint
  x: number
  y: number
  width: number
  height: number
  xoffset: number
  yoffset: number
  xadvance: number
  page: number
  /** Channels holding the glyph: 1 = blue, 2 = green, 4 = red, 8 = alpha, 15 = all. */
  chnl: number
}

const ALL_CHANNELS = 15
/** Where each channel bit sits in an RGBA pixel. */
const CHANNELS = [{ bit: 1, offset: 2 }, { bit: 2, offset: 1 }, { bit: 4, offset: 0 }, { bit: 8, offset: 3 }]

export interface BmFontDescriptor {
  face: string
  size: number
  lineHeight: number
  base: number
  scaleW: number
  scaleH: number
  /** Glyph edges are smoothed, so shades of one ink don't make a color font. */
  smooth: boolean
  /** Each channel of a page has its own glyphs. */
  packed: boolean
  pages: { id: number; file: string }[]
  chars: BmFontChar[]
}

function emptyDescriptor(): BmFontDescriptor {
  return {
    face: '', size: 0, lineHeight: 0, base: 0, scaleW: 0, scaleH: 0,
    smooth: true, packed: false, pages: [], chars: [],
  }
}

/** Sniff whether an .fnt buffer is a BMFont text descriptor rather than a binary Windows/GDOS FNT. */
export function isBmFontText(buf: ArrayBuffer): boolean {
  const bytes = new Uint8Array(buf, 0, Math.min(8, buf.byteLength))
  let start = 0
  if (bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) start = 3 // UTF-8 BOM
  const prefix = String.fromCharCode(...bytes.subarray(start))
  return prefix.startsWith('info ')
}

/** Binary descriptors start with "BMF" and the format version. */
export function isBmFontBinary(buf: ArrayBuffer): boolean {
  if (buf.byteLength < 9) return false
  const b = new Uint8Array(buf, 0, 5)
  return b[0] === 0x42 && b[1] === 0x4D && b[2] === 0x46 && b[3] >= 1 && b[3] <= 3 && b[4] >= 1 && b[4] <= 5
}

export function isBmFont(buf: ArrayBuffer): boolean {
  return isBmFontText(buf) || isBmFontBinary(buf)
}

/** Whether a file could be a texture page of a BMFont descriptor. */
export function isBmFontPage(name: string): boolean {
  return /\.(png|tga)$/i.test(name)
}

/** Read a descriptor in either format. */
export function readBmFont(buf: ArrayBuffer): BmFontDescriptor {
  return isBmFontBinary(buf) ? parseBmFontBinary(buf) : parseBmFont(new TextDecoder().decode(buf))
}

function parseTokens(line: string): Map<string, string | number> {
  const tokens = new Map<string, string | number>()
  const re = /(\w+)="([^"]*)"|(\w+)=(-?\d+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(line)) !== null) {
    if (m[1] !== undefined) tokens.set(m[1], m[2])
    else tokens.set(m[3], parseInt(m[4], 10))
  }
  return tokens
}

const num = (tokens: Map<string, string | number>, key: string, fallback = 0): number => {
  const v = tokens.get(key)
  return typeof v === 'number' ? v : fallback
}

export function parseBmFont(text: string): BmFontDescriptor {
  const desc = emptyDescriptor()

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const space = line.indexOf(' ')
    const section = space < 0 ? line : line.slice(0, space)
    const tokens = parseTokens(line)

    if (section === 'info') {
      desc.face = typeof tokens.get('face') === 'string' ? tokens.get('face') as string : ''
      desc.size = num(tokens, 'size')
      desc.smooth = num(tokens, 'smooth', 1) !== 0 || num(tokens, 'aa', 1) > 1
    } else if (section === 'common') {
      desc.lineHeight = num(tokens, 'lineHeight')
      desc.base = num(tokens, 'base')
      desc.scaleW = num(tokens, 'scaleW')
      desc.scaleH = num(tokens, 'scaleH')
      desc.packed = num(tokens, 'packed') !== 0
    } else if (section === 'page') {
      const file = tokens.get('file')
      desc.pages.push({ id: num(tokens, 'id'), file: typeof file === 'string' ? file : '' })
    } else if (section === 'char') {
      desc.chars.push({
        id: num(tokens, 'id'),
        x: num(tokens, 'x'),
        y: num(tokens, 'y'),
        width: num(tokens, 'width'),
        height: num(tokens, 'height'),
        xoffset: num(tokens, 'xoffset'),
        yoffset: num(tokens, 'yoffset'),
        xadvance: num(tokens, 'xadvance', -1),
        page: num(tokens, 'page'),
        chnl: num(tokens, 'chnl', ALL_CHANNELS),
      })
    }
    // other sections (chars count, kerning(s), distance fields) are ignored
  }

  return checkedDescriptor(desc)
}

/** Id -1 is the glyph for missing characters. It reads as the largest number that fits when ids are unsigned. */
const isCharacter = (id: number) => id >= 0 && id <= 0x10FFFF && id !== 0xFFFF

function checkedDescriptor(desc: BmFontDescriptor): BmFontDescriptor {
  desc.chars = desc.chars.filter(c => isCharacter(c.id))
  if (desc.pages.length === 0) {
    throw new Error('BMFont descriptor contains no page entries')
  }
  if (desc.chars.length === 0) {
    throw new Error('BMFont descriptor contains no chars entries')
  }
  return desc
}

/**
 * Parse a binary descriptor: "BMF", a version byte, then blocks of a type byte,
 * a 32-bit size and data. Versions 1 and 2 count the size field in the size and
 * have 16-bit character ids; version 3 does neither.
 */
export function parseBmFontBinary(buf: ArrayBuffer): BmFontDescriptor {
  const view = new DataView(buf)
  const latin1 = new TextDecoder('latin1')
  const names = (start: number, end: number) =>
    latin1.decode(new Uint8Array(buf, start, end - start)).split('\0').filter(Boolean)
  const version = view.getUint8(3)
  const wideIds = version >= 3
  const fontNameOffset = version >= 2 ? 14 : 13 // version 2 added the outline field
  const desc = emptyDescriptor()

  let pos = 4
  while (pos + 5 <= buf.byteLength) {
    const type = view.getUint8(pos)
    const start = pos + 5
    const end = start + view.getUint32(pos + 1, true) - (wideIds ? 0 : 4)
    if (end < start || end > buf.byteLength) throw new Error('BMFont descriptor is truncated')

    if (type === 1 && end - start >= fontNameOffset) {
      desc.size = view.getInt16(start, true)
      desc.smooth = (view.getUint8(start + 2) & 0x80) !== 0 || view.getUint8(start + 6) > 1
      desc.face = names(start + fontNameOffset, end)[0] ?? ''
    } else if (type === 2 && end - start >= 10) {
      desc.lineHeight = view.getUint16(start, true)
      desc.base = view.getUint16(start + 2, true)
      desc.scaleW = view.getUint16(start + 4, true)
      desc.scaleH = view.getUint16(start + 6, true)
      if (end - start >= 11) desc.packed = (view.getUint8(start + 10) & 1) !== 0
    } else if (type === 3) {
      desc.pages = names(start, end).map((file, id) => ({ id, file }))
    } else if (type === 4) {
      const recordSize = wideIds ? 20 : 18
      for (let p = start; p + recordSize <= end; p += recordSize) {
        const rest = p + (wideIds ? 4 : 2)
        desc.chars.push({
          id: wideIds ? view.getUint32(p, true) : view.getUint16(p, true),
          x: view.getUint16(rest, true),
          y: view.getUint16(rest + 2, true),
          width: view.getUint16(rest + 4, true),
          height: view.getUint16(rest + 6, true),
          xoffset: view.getInt16(rest + 8, true),
          yoffset: view.getInt16(rest + 10, true),
          xadvance: view.getInt16(rest + 12, true),
          page: view.getUint8(rest + 14),
          chnl: view.getUint8(rest + 15),
        })
      }
    }
    // kerning pairs (type 5) are ignored, as in text descriptors
    pos = end
  }
  return checkedDescriptor(desc)
}

/** A structural stand-in for ImageData so the glyph extractor stays testable. */
export interface PixelSource {
  width: number
  height: number
  data: Uint8ClampedArray
}

/** Whether glyphs share space on the page by using different channels. */
function hasChannelGlyphs(desc: BmFontDescriptor, chars: BmFontChar[]): boolean {
  // Some tools write 0, or one channel for every glyph, on an ordinary page
  const used = new Set(chars.filter(c => c.width > 0 && c.height > 0 && c.chnl !== 0).map(c => c.chnl))
  return used.size > 1 || (desc.packed && !used.has(ALL_CHANNELS))
}

/** The colors of a page, one palette index per page pixel, or null when it has a single ink. */
function pageColors(
  desc: BmFontDescriptor, chars: BmFontChar[], image: PixelSource, background: number,
  isOn: (x: number, y: number) => boolean,
): FontColor | null {
  const source = new Uint32Array(image.width * image.height)
  const counts = new Map<number, number>()
  const view = new DataView(image.data.buffer, image.data.byteOffset, image.data.byteLength)
  for (const c of chars) {
    for (let y = Math.max(0, c.y); y < Math.min(c.y + c.height, image.height); y++) {
      for (let x = Math.max(0, c.x); x < Math.min(c.x + c.width, image.width); x++) {
        if (!isOn(x, y)) continue
        const i = y * image.width + x
        source[i] = view.getUint32(i * 4)
        counts.set(source[i], (counts.get(source[i]) ?? 0) + 1)
      }
    }
  }
  if (counts.size === 0) return null
  const color = indexColors(source, counts)
  if (desc.smooth) return isSmoothedInk({ palette: color.palette, background }) ? null : color
  // Games tint white glyphs, and black on white is just as plain
  const [ink] = counts.keys()
  const plain = counts.size === 1 && ink >>> 24 === ((ink >>> 16) & 255) && ink >>> 24 === ((ink >>> 8) & 255)
  return plain ? null : color
}

/** Some tools leave an unused alpha channel at zero, which would make the whole page transparent. */
function withUsableAlpha(image: PixelSource): PixelSource {
  for (let i = 3; i < image.data.length; i += 4) if (image.data[i] !== 0) return image
  return { ...image, data: image.data.map((v, i) => i % 4 === 3 ? 255 : v) }
}

/**
 * Build an editable font from one descriptor page.
 * Glyphs are cut at their declared rects. A pixel is "on" when it differs from
 * the page's background, or when a glyph has channels of its own, when any of
 * them is set. A page with more than one ink gives a color font.
 */
export function buildFontFromPage(
  desc: BmFontDescriptor,
  pageIdx: number,
  pageImage: PixelSource,
): {
  fontData: Uint8Array
  color?: FontColor
  startChar: number
  glyphWidth: number
  glyphHeight: number
  glyphMeta: ({ dwidth: [number, number] } | null)[]
  populated: Set<number>
  spacingMode: 'monospace' | 'proportional'
  baseline: number
  fontName: string
} {
  const chars = desc.chars.filter(c => c.page === pageIdx)
  if (chars.length === 0) {
    throw new Error(`BMFont page ${pageIdx} has no chars`)
  }
  const byChannel = hasChannelGlyphs(desc, chars)
  const image = byChannel ? pageImage : withUsableAlpha(pageImage)

  // Background = transparency when the page has any, else the most frequent
  // pixel color (dominates real atlas pages and is robust to glyphs touching
  // the corners, unlike a corner sample).
  const counts = new Map<number, number>()
  const pagePixels = new DataView(image.data.buffer, image.data.byteOffset, image.data.byteLength)
  for (let i = 0; i < image.data.length; i += 4) {
    const key = pagePixels.getUint32(i)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  let bgKey = 0, best = -1
  let transparent = false
  for (const [key, n] of counts) {
    if ((key & 255) === 0) transparent = true
    if (n > best) { best = n; bgKey = key }
  }
  const isOn = (x: number, y: number): boolean => {
    const key = pagePixels.getUint32((y * image.width + x) * 4)
    return transparent ? (key & 255) !== 0 : key !== bgKey
  }
  const inChannel = (x: number, y: number, chnl: number): boolean =>
    CHANNELS.some(({ bit, offset }) => (chnl & bit) !== 0 && image.data[(y * image.width + x) * 4 + offset] !== 0)
  const page = byChannel ? null
    : pageColors(desc, chars, image, transparent ? TRANSPARENT_BACKGROUND : bgKey >>> 8, isOn)

  const largest = (values: number[]) => values.reduce((a, b) => Math.max(a, b), 1)
  const minId = chars.reduce((least, c) => Math.min(least, c.id), Infinity)
  const span = largest(chars.map(c => c.id - minId + 1))

  // The cell has to hold each glyph where its offsets put it. There is no room
  // left of or above the cell, so a glyph that overhangs there starts at the edge.
  const left = (c: BmFontChar) => Math.max(0, c.xoffset)
  const top = (c: BmFontChar) => Math.max(0, c.yoffset)
  const cellW = largest(chars.map(c => left(c) + c.width))
  const cellH = largest(chars.map(c => top(c) + c.height))
  const bpr = Math.ceil(cellW / 8)
  const bpg = glyphByteSize(cellW, cellH)
  const fontData = allocGlyphs('BMFont', span, cellW, cellH, !!page)
  const pixels = page && new Uint8Array(span * cellW * cellH)
  const populated = new Set<number>()
  const glyphMeta: ({ dwidth: [number, number] } | null)[] = new Array(span).fill(null)

  for (const c of chars) {
    const idx = c.id - minId
    const ownChannels = byChannel && c.chnl !== 0 && c.chnl !== ALL_CHANNELS
    if (c.xadvance >= 0) glyphMeta[idx] = { dwidth: [c.xadvance, 0] }
    for (let y = Math.max(0, -c.y); y < Math.min(c.height, image.height - c.y); y++) {
      for (let x = Math.max(0, -c.x); x < Math.min(c.width, image.width - c.x); x++) {
        const sx = c.x + x
        const sy = c.y + y
        if (!(ownChannels ? inChannel(sx, sy, c.chnl) : isOn(sx, sy))) continue
        setBit(fontData, idx * bpg + (top(c) + y) * bpr, left(c) + x)
        if (pixels) pixels[(idx * cellH + top(c) + y) * cellW + left(c) + x] = page.pixels[sy * image.width + sx]
      }
    }
    populated.add(idx)
  }

  const allFixed = chars.every(c => c.xadvance === cellW)
  return {
    fontData,
    color: pixels ? { ...page, pixels } : undefined,
    startChar: minId,
    glyphWidth: cellW,
    glyphHeight: cellH,
    glyphMeta,
    populated,
    spacingMode: allFixed ? 'monospace' : 'proportional',
    baseline: Math.max(0, Math.min(cellH, desc.base)),
    fontName: desc.face,
  }
}
