// Parse DOS .COM loaders written by REXXCOM's Font Mania. The program is read,
// never run: its header says where the font is and how tall it is.
// Layout: docs/formats/DOS-Font-Mania-COM.md

export interface FontManiaComParseResult {
  fontData: Uint8Array
  startChar: number
  glyphWidth: number
  glyphHeight: number
}

const SIGNATURE = 'FONT MANIA'
const SIGNATURE_OFFSET = 8
const HEADER_SIZE = SIGNATURE_OFFSET + SIGNATURE.length
const GLYPHS = 256

export function isFontManiaCom(buf: ArrayBuffer): boolean {
  const bytes = new Uint8Array(buf)
  return bytes.length >= HEADER_SIZE && bytes[0] === 0xEB
    && [...SIGNATURE].every((c, i) => bytes[SIGNATURE_OFFSET + i] === c.charCodeAt(0))
}

export function parseFontManiaCom(buf: ArrayBuffer): FontManiaComParseResult {
  if (buf.byteLength < HEADER_SIZE) throw new Error('File too small for a Font Mania loader')
  const view = new DataView(buf)
  // The header gives the byte before the font
  const offset = view.getUint16(2, true) + 1
  const glyphHeight = view.getUint8(5)
  if (glyphHeight < 1 || glyphHeight > 32) throw new Error(`Unexpected glyph height: ${glyphHeight}`)
  const size = GLYPHS * glyphHeight
  if (offset < HEADER_SIZE || offset + size > buf.byteLength) throw new Error('The font lies outside the file')
  return { fontData: new Uint8Array(buf.slice(offset, offset + size)), startChar: 0, glyphWidth: 8, glyphHeight }
}
