import { bpr, getBit, setBit, glyphByteSize } from '../bitUtils'
import type { FontWriteData } from '../fontSave'
import { FIRST_STYLE_ID, PALM_STYLES, parseFonts4OS5 } from './fonts4os5Parser'
import { isGlyphEmpty } from './glyphUtils'

export function writeFonts4OS5(font: FontWriteData): Uint8Array {
  return writePalmCollection([font], font.fontName || font.meta?.family || 'Font')
}

// The editor decodes only the monochrome strikes. Reuse the database only
// while those strikes match, so stale grayscale data cannot mask an edit.
function matchesOriginal(fonts: FontWriteData[], family: string, original: ArrayBuffer) {
  const source = parseFonts4OS5(original)
  return fonts.length === source.length && source.every((f, i) => {
    const font = fonts[i]
    const props = font.meta?.properties
    return family === f.fontName &&
      props?.PALM_RESOURCE_ID === f.meta.properties.PALM_RESOURCE_ID &&
      props.PALM_DENSITY === f.meta.properties.PALM_DENSITY &&
      font.startChar === f.startChar && font.baseline === f.baseline &&
      font.glyphWidth === f.glyphWidth && font.glyphHeight === f.glyphHeight &&
      font.fontData.length === f.fontData.length && font.fontData.every((b, j) => b === f.fontData[j]) &&
      JSON.stringify(font.glyphMeta) === JSON.stringify(f.glyphMeta)
  })
}

/** A style has one native resource with shared metrics and up to two bitmaps. */
export function writePalmCollection(fonts: FontWriteData[], family: string, original?: Uint8Array): Uint8Array {
  if (original) {
    const copy = original.slice()
    if (matchesOriginal(fonts, family, copy.buffer)) return copy
  }
  const styles = new Map<number, FontWriteData[]>()
  for (const [i, font] of fonts.entries()) {
    const source = Number(font.meta?.properties.PALM_RESOURCE_ID)
    const id = PALM_STYLES[source - FIRST_STYLE_ID] ? source : FIRST_STYLE_ID + i
    if (!PALM_STYLES[id - FIRST_STYLE_ID]) throw new Error('Fonts4OS5 supports up to four styles')
    const group = styles.get(id) ?? []
    group.push(font)
    styles.set(id, group)
  }
  if (!styles.size) throw new Error('No fonts to write')
  const resources = [...styles].map(([id, group]) => ({ id, data: writeStyle(group) }))
  let offset = 80 + 10 * resources.length
  const bytes = new Uint8Array(resources.reduce((n, r) => n + r.data.length, offset))
  const db = new DataView(bytes.buffer)
  const name = family.slice(0, 31)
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
  db.setUint16(76, resources.length)
  for (const [i, { id, data }] of resources.entries()) {
    const entry = 78 + i * 10
    bytes.set(encoder.encode('afnx'), entry)
    db.setUint16(entry + 4, id)
    db.setUint32(entry + 6, offset)
    bytes.set(data, offset)
    offset += data.length
  }
  return bytes
}

function prepareStrike(font: FontWriteData) {
  const { startChar, glyphCount, fontData, glyphWidth, glyphHeight, glyphMeta, baseline } = font
  const props = font.meta?.properties
  const scale = props?.PALM_DENSITY === '144' ? 2 : 1
  const last = startChar + glyphCount - 1
  if (startChar < 0 || last > 255 || glyphCount < 1)
    throw new Error('Fonts4OS5 requires character codes in the range 0–255')
  const sourceStride = bpr(glyphWidth)
  const glyphBytes = glyphByteSize(glyphWidth, glyphHeight)
  if (glyphWidth < 1 || glyphWidth > 256 * scale || glyphHeight < 1 || glyphHeight > 256 * scale ||
      baseline < 0 || baseline > glyphHeight || fontData.length !== glyphCount * glyphBytes)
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
  const ascent = units(baseline)
  const width = units(glyphWidth)
  const height = units(glyphHeight)
  function paint(bytes: Uint8Array, bitmap: number) {
    for (let i = 0; i < glyphCount; i++) {
      const span = (locations[i + 1] - locations[i]) * scale
      for (let y = 0; y < glyphHeight; y++) {
        for (let x = 0; x < span; x++) {
          if (getBit(fontData, i * glyphBytes + y * sourceStride, x))
            setBit(bytes, bitmap + y * stride, locations[i] * scale + x)
        }
      }
    }
  }
  return { startChar, last, width, height, ascent, maxAdvance, locations, metrics, rowWords,
    density: 72 * scale, length: glyphHeight * stride, paint }
}

function writeStyle(group: FontWriteData[]): Uint8Array {
  const strikes = group.map(prepareStrike).sort((a, b) => a.density - b.density)
  const first = strikes[0]
  for (const other of strikes.slice(1)) {
    if (other.density === first.density || strikes.length > 2) throw new Error('Duplicate Fonts4OS5 density')
    if (first.startChar !== other.startChar || first.last !== other.last ||
        first.width !== other.width || first.height !== other.height || first.ascent !== other.ascent ||
        first.locations.some((x, i) => x !== other.locations[i]) || first.metrics.some((x, i) => x !== other.metrics[i]))
      throw new Error('Fonts4OS5 densities of a style must share character ranges and metrics')
  }
  const loc = 32 + strikes.length * 8
  const ow = loc + first.locations.length * 2
  let bitmap = ow + first.metrics.length
  const size = strikes.reduce((n, strike) => n + strike.length, bitmap)
  if (size > 65535 || first.locations[first.locations.length - 1] > 65535)
    throw new Error('Fonts4OS5 font exceeds the Palm resource size limit')
  const bytes = new Uint8Array(size)
  const view = new DataView(bytes.buffer)
  const word = (pos: number, value: number) => view.setUint16(pos, value, true)
  word(0, 0x9200)
  word(2, first.startChar)
  word(4, first.last)
  word(6, first.maxAdvance)
  word(12, first.width)
  word(14, first.height)
  word(16, (ow - 16) / 2)
  word(18, first.ascent)
  word(20, first.height - first.ascent)
  word(24, first.rowWords)
  word(26, 1) // version
  word(28, strikes.length)
  first.locations.forEach((x, i) => word(loc + 2 * i, x))
  bytes.set(first.metrics, ow)
  for (const [i, strike] of strikes.entries()) {
    word(32 + i * 8, strike.density)
    view.setUint32(36 + i * 8, bitmap, true)
    strike.paint(bytes, bitmap)
    bitmap += strike.length
  }
  return bytes
}
