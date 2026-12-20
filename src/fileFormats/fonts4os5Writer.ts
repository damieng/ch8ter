import { bpr, getBit, setBit } from '../bitUtils'
import type { FontWriteData } from '../fontSave'
import { FIRST_STYLE_ID, PALM_STYLES } from './fonts4os5Parser'
import { isGlyphEmpty } from './glyphUtils'

/** Write the active bitmap as a single native Palm OS 5 font resource. */
export function writeFonts4OS5(font: FontWriteData): Uint8Array {
  const { startChar, glyphCount, fontData, glyphWidth, glyphHeight, glyphMeta, baseline } = font
  const props = font.meta?.properties
  const scale = props?.PALM_DENSITY === '144' ? 2 : 1
  const id = Number(props?.PALM_RESOURCE_ID)
  const last = startChar + glyphCount - 1
  if (startChar < 0 || last > 255 || glyphCount < 1)
    throw new Error('Fonts4OS5 requires character codes in the range 0–255')
  const sourceStride = bpr(glyphWidth)
  const glyphBytes = glyphHeight * sourceStride
  if (glyphWidth < 1 || glyphWidth > 256 * scale || glyphHeight < 1 || glyphHeight > 256 * scale ||
      baseline < 0 || baseline >= glyphHeight || fontData.length !== glyphCount * glyphBytes)
    throw new Error('Invalid Fonts4OS5 bitmap dimensions or baseline')

  // Locations, advances and vertical metrics are always in 72 dpi units.
  function units(value: number): number {
    if (!Number.isInteger(value / scale))
      throw new Error('144 dpi Fonts4OS5 fonts require even cell dimensions, ascent, offsets and advances')
    return value / scale
  }
  const locations = [0]
  const metrics = new Uint8Array((glyphCount + 1) * 2)
  let maxAdvance = 0
  for (let i = 0; i < glyphCount; i++) {
    const gm = glyphMeta?.[i]
    const base = i * glyphBytes
    if (glyphMeta && !gm && isGlyphEmpty(fontData, base, glyphBytes)) {
      metrics.fill(0xff, i * 2, i * 2 + 2)
      locations.push(locations[i])
      continue
    }
    const advance = units(gm?.dwidth?.[0] ?? glyphWidth)
    const bearing = units(gm?.bbx?.[2] ?? 0)
    if (advance < 0 || advance > 255 || bearing < -128 || bearing > 127 || (bearing === -1 && advance === 255))
      throw new Error('Glyph metrics exceed the Fonts4OS5 offset and advance range')
    metrics[i * 2] = bearing
    metrics[i * 2 + 1] = advance
    maxAdvance = Math.max(maxAdvance, advance)

    // Keep proportional spans compact, extending them for edits past the old edge.
    let span = Math.max(0, Math.min(gm?.bbx?.[0] ?? glyphWidth, glyphWidth))
    for (let y = 0; y < glyphHeight && span < glyphWidth; y++) {
      for (let x = glyphWidth - 1; x >= span; x--) {
        if (getBit(fontData, base + y * sourceStride, x)) {
          span = x + 1
          break
        }
      }
    }
    locations.push(locations[i] + Math.ceil(span / scale))
  }
  const totalWidth = locations[glyphCount]
  locations.push(totalWidth) // empty fallback glyph
  const rowWords = Math.max(1, Math.ceil(totalWidth / 16))
  const stride = rowWords * 2 * scale
  const loc = 40 // aligned FontTypeV2 header and one density descriptor
  const ow = loc + locations.length * 2
  const bitmap = ow + metrics.length
  const size = bitmap + glyphHeight * stride
  if (totalWidth > 65535 || size > 65535) throw new Error('Fonts4OS5 font exceeds the Palm resource size limit')

  const resource = 90 // PRC header, one 10-byte entry and a two-byte gap
  const bytes = new Uint8Array(resource + size)
  const db = new DataView(bytes.buffer)
  const name = (font.fontName || font.meta?.family || 'Font').slice(0, 31)
  for (let i = 0; i < name.length; i++) {
    const c = name.charCodeAt(i)
    bytes[i] = c >= 32 && c <= 255 ? c : 63
  }
  db.setUint16(32, 1) // resource database
  db.setUint16(34, 1)
  const now = Math.floor(Date.now() / 1000) + 2082844800 // Palm epoch
  db.setUint32(36, now)
  db.setUint32(40, now)
  const encoder = new TextEncoder()
  bytes.set(encoder.encode('FontFOS5'), 60)
  db.setUint16(76, 1)
  bytes.set(encoder.encode('afnx'), 78)
  db.setUint16(82, PALM_STYLES[id - FIRST_STYLE_ID] ? id : FIRST_STYLE_ID)
  db.setUint32(84, resource)

  const view = new DataView(bytes.buffer, resource)
  const word = (pos: number, value: number) => view.setUint16(pos, value, true)
  word(0, 0x9200)
  word(2, startChar)
  word(4, last)
  word(6, maxAdvance)
  word(12, units(glyphWidth))
  word(14, units(glyphHeight))
  word(16, (ow - 16) / 2)
  word(18, units(baseline + 1))
  word(20, units(glyphHeight - baseline - 1))
  word(24, rowWords)
  word(26, 1) // version
  word(28, 1) // density count
  word(32, 72 * scale)
  view.setUint32(36, bitmap, true)
  locations.forEach((x, i) => word(loc + 2 * i, x))
  bytes.set(metrics, resource + ow)
  for (let i = 0; i < glyphCount; i++) {
    const span = (locations[i + 1] - locations[i]) * scale
    for (let y = 0; y < glyphHeight; y++) {
      for (let x = 0; x < span; x++) {
        if (getBit(fontData, i * glyphBytes + y * sourceStride, x))
          setBit(bytes, resource + bitmap + y * stride, locations[i] * scale + x)
      }
    }
  }
  return bytes
}
