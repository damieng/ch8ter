// Parse AngelCode BMFont descriptors (.fnt).
//
// BMFont .fnt files come in text, XML and binary flavours; this supports text
// and binary. A descriptor references one or more PNG or TGA texture pages
// that hold the actual glyph pixels.

import { setBit } from '../bitUtils'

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
}

export interface BmFontDescriptor {
  face: string
  size: number
  lineHeight: number
  base: number
  scaleW: number
  scaleH: number
  pages: { id: number; file: string }[]
  chars: BmFontChar[]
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
  const desc: BmFontDescriptor = {
    face: '', size: 0, lineHeight: 0, base: 0, scaleW: 0, scaleH: 0,
    pages: [], chars: [],
  }

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const space = line.indexOf(' ')
    const section = space < 0 ? line : line.slice(0, space)
    const tokens = parseTokens(line)

    if (section === 'info') {
      desc.face = typeof tokens.get('face') === 'string' ? tokens.get('face') as string : ''
      desc.size = num(tokens, 'size')
    } else if (section === 'common') {
      desc.lineHeight = num(tokens, 'lineHeight')
      desc.base = num(tokens, 'base')
      desc.scaleW = num(tokens, 'scaleW')
      desc.scaleH = num(tokens, 'scaleH')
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
        xadvance: num(tokens, 'xadvance'),
        page: num(tokens, 'page'),
      })
    }
    // other sections (chars count, kerning(s), distance fields) are ignored
  }

  return checkedDescriptor(desc)
}

function checkedDescriptor(desc: BmFontDescriptor): BmFontDescriptor {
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
  const desc: BmFontDescriptor = {
    face: '', size: 0, lineHeight: 0, base: 0, scaleW: 0, scaleH: 0,
    pages: [], chars: [],
  }

  let pos = 4
  while (pos + 5 <= buf.byteLength) {
    const type = view.getUint8(pos)
    const start = pos + 5
    const end = start + view.getUint32(pos + 1, true) - (wideIds ? 0 : 4)
    if (end < start || end > buf.byteLength) throw new Error('BMFont descriptor is truncated')

    if (type === 1 && end - start >= fontNameOffset) {
      desc.size = view.getInt16(start, true)
      desc.face = names(start + fontNameOffset, end)[0] ?? ''
    } else if (type === 2 && end - start >= 10) {
      desc.lineHeight = view.getUint16(start, true)
      desc.base = view.getUint16(start + 2, true)
      desc.scaleW = view.getUint16(start + 4, true)
      desc.scaleH = view.getUint16(start + 6, true)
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

/**
 * Build an editable font from one descriptor page.
 * Glyphs are cut at their declared rects; a pixel is "on" when it differs
 * from the page's background (sampled from the top-left corner).
 */
export function buildFontFromPage(
  desc: BmFontDescriptor,
  pageIdx: number,
  image: PixelSource,
): {
  fontData: Uint8Array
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

  // Background = most frequent pixel color (dominates real atlas pages and
  // is robust to glyphs touching the corners, unlike a corner sample).
  const counts = new Map<number, number>()
  for (let i = 0; i < image.data.length; i += 4) {
    const key = (image.data[i] << 24) | (image.data[i + 1] << 16) | (image.data[i + 2] << 8) | image.data[i + 3]
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  let bgKey = 0, best = -1
  for (const [key, n] of counts) {
    if (n > best) { best = n; bgKey = key }
  }
  const bg = [(bgKey >>> 24) & 0xFF, (bgKey >>> 16) & 0xFF, (bgKey >>> 8) & 0xFF, bgKey & 0xFF]
  const isOn = (x: number, y: number): boolean => {
    const o = (y * image.width + x) * 4
    return image.data[o] !== bg[0] || image.data[o + 1] !== bg[1]
      || image.data[o + 2] !== bg[2] || image.data[o + 3] !== bg[3]
  }

  const maxId = Math.max(...chars.map(c => c.id))
  const minId = Math.min(...chars.map(c => c.id))
  const span = maxId - minId + 1
  if (span > 65536) {
    throw new Error(`BMFont character range too large (${minId}..${maxId}). Maximum is 65536 glyphs.`)
  }

  // The cell has to hold each glyph where its offsets put it. There is no room
  // left of or above the cell, so a glyph that overhangs there starts at the edge.
  const left = (c: BmFontChar) => Math.max(0, c.xoffset)
  const top = (c: BmFontChar) => Math.max(0, c.yoffset)
  const cellW = Math.max(1, ...chars.map(c => left(c) + c.width))
  const cellH = Math.max(1, ...chars.map(c => top(c) + c.height))
  const bpr = Math.ceil(cellW / 8)
  const bpg = cellH * bpr
  const fontData = new Uint8Array(span * bpg)
  const populated = new Set<number>()
  const glyphMeta: ({ dwidth: [number, number] } | null)[] = new Array(span).fill(null)

  for (const c of chars) {
    const idx = c.id - minId
    if (c.xadvance > 0) glyphMeta[idx] = { dwidth: [c.xadvance, 0] }
    for (let y = 0; y < c.height; y++) {
      for (let x = 0; x < c.width; x++) {
        const sx = c.x + x
        const sy = c.y + y
        if (sx < 0 || sx >= image.width || sy < 0 || sy >= image.height) continue
        if (!isOn(sx, sy)) continue
        setBit(fontData, idx * bpg + (top(c) + y) * bpr, left(c) + x)
      }
    }
    populated.add(idx)
  }

  const allFixed = chars.every(c => c.xadvance === cellW)
  return {
    fontData,
    startChar: minId,
    glyphWidth: cellW,
    glyphHeight: cellH,
    glyphMeta,
    populated,
    spacingMode: allFixed ? 'monospace' : 'proportional',
    baseline: Math.max(0, Math.min(cellH - 1, desc.base)),
    fontName: desc.face,
  }
}
