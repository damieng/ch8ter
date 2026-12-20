import { bpr, getBit, setBit } from '../bitUtils'
import type { GlyphMeta } from './bdfParser'

export const PALM_STYLES = ['Standard', 'Bold', 'Large', 'Large Bold']
export const FIRST_STYLE_ID = 32000

// Palm OS 5 native 'afnx' resources use little-endian, aligned FontTypeV2
// structs even though the surrounding PRC resource directory is big-endian.
function parseResource(bytes: Uint8Array, id: number, name: string) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const word = (pos: number) => view.getUint16(pos, true)
  if (bytes.length < 32 || !(word(0) & 0x200) || word(26) !== 1)
    throw new Error('Invalid Fonts4OS5 extended font header')

  const startChar = word(2)
  const count = word(4) - startChar + 1
  const height = word(14)
  const ascent = word(18)
  const rowWords = word(24)
  const densities = word(28)
  const loc = 32 + densities * 8
  const ow = 16 + 2 * word(16)
  const tableEnd = ow + 2 * (count + 1)
  if (count < 1 || word(4) > 255 || !height || height > 256 || ascent > height || !rowWords)
    throw new Error('Invalid Fonts4OS5 font dimensions')
  if (densities < 1 || densities > 2 || ow < loc + (count + 2) * 2 || tableEnd > bytes.length)
    throw new Error('Invalid Fonts4OS5 metric tables')

  const positions = Array.from({ length: count + 2 }, (_, i) => word(loc + i * 2))
  let width = word(12)
  for (let i = 1; i < positions.length; i++) {
    const span = positions[i] - positions[i - 1]
    if (span < 0 || positions[i] > rowWords * 16) throw new Error('Invalid Fonts4OS5 glyph location')
    if (i <= count) width = Math.max(width, span)
  }
  if (!width || width > 256) throw new Error('Invalid Fonts4OS5 cell width')

  const strikes = Array.from({ length: densities }, (_, i) => ({
    density: word(32 + 8 * i),
    offset: view.getUint32(36 + 8 * i, true),
  })).sort((a, b) => a.density - b.density)
  if (new Set(strikes.map(s => s.density)).size !== densities)
    throw new Error('Duplicate Fonts4OS5 density')

  return strikes.map(({ density, offset }) => {
    if (density !== 72 && density !== 144) throw new Error('Unsupported Fonts4OS5 density')
    const scale = density / 72
    const glyphHeight = height * scale
    const glyphWidth = width * scale
    const stride = rowWords * 2 * scale
    const end = offset + stride * glyphHeight
    if (offset < tableEnd || end > bytes.length || strikes.some(s => s.density !== density && s.offset >= offset && s.offset < end))
      throw new Error('Invalid Fonts4OS5 bitmap bounds')

    const rowBytes = bpr(glyphWidth)
    const fontData = new Uint8Array(count * glyphHeight * rowBytes)
    const glyphMeta: (GlyphMeta | null)[] = new Array(count).fill(null)
    const populated = new Set<number>()
    for (let i = 0; i < count; i++) {
      const entry = ow + i * 2
      if (word(entry) === 0xffff) continue
      const xStart = positions[i] * scale
      const span = positions[i + 1] * scale - xStart
      glyphMeta[i] = {
        bbx: [span, glyphHeight, view.getInt8(entry) * scale, 0],
        dwidth: [bytes[entry + 1] * scale, 0],
      }
      for (let y = 0; y < glyphHeight; y++) {
        for (let x = 0; x < span; x++) {
          if (getBit(bytes, offset + y * stride, xStart + x)) {
            setBit(fontData, (i * glyphHeight + y) * rowBytes, x)
            populated.add(i)
          }
        }
      }
    }

    const style = PALM_STYLES[id - FIRST_STYLE_ID]
    return {
      fontData, glyphWidth, glyphHeight, startChar, glyphMeta, populated,
      baseline: Math.max(0, ascent * scale - 1),
      fontName: name,
      meta: {
        format: 'Fonts4OS5', family: name, weight: style.includes('Bold') ? 'Bold' : 'Medium',
        fontAscent: ascent * scale, fontDescent: word(20) * scale,
        xDpi: density, yDpi: density,
        properties: { PALM_RESOURCE_ID: String(id), PALM_STYLE: style, PALM_DENSITY: String(density) },
      },
    }
  })
}

export function parseFonts4OS5(buf: ArrayBuffer) {
  const bytes = new Uint8Array(buf)
  const view = new DataView(buf)
  const text = (start: number, length: number) => String.fromCharCode(...bytes.subarray(start, start + length))
  if (bytes.length < 78 || text(60, 8) !== 'FontFOS5' || !(view.getUint16(32) & 1))
    throw new Error('Expected a Fonts4OS5 font resource database (Font/FOS5)')
  const name = text(0, 32).split('\0')[0] || 'Fonts4OS5'
  const count = view.getUint16(76)
  const tableEnd = 78 + count * 10
  if (tableEnd > bytes.length) throw new Error('Truncated Fonts4OS5 resource directory')
  const entries = Array.from({ length: count }, (_, i) => {
    const p = 78 + i * 10
    return { type: text(p, 4), id: view.getUint16(p + 4), offset: view.getUint32(p + 6) }
  }).sort((a, b) => a.offset - b.offset)

  const resources = new Map<number, Uint8Array>()
  for (const [i, { type, id, offset }] of entries.entries()) {
    const end = entries[i + 1]?.offset ?? bytes.length
    if (offset < tableEnd || end > bytes.length || end <= offset)
      throw new Error('Invalid Fonts4OS5 resource bounds')
    if (type !== 'afnx' || !PALM_STYLES[id - FIRST_STYLE_ID]) continue
    if (resources.has(id)) throw new Error('Duplicate Fonts4OS5 style')
    resources.set(id, bytes.subarray(offset, end))
  }
  if (!resources.size) throw new Error('No supported Fonts4OS5 bitmap fonts found')
  return [...resources].sort(([a], [b]) => a - b).flatMap(([id, data]) => parseResource(data, id, name))
}
