// CP/M Plus .com font parser — PSF2AMS format
// Header is 512 bytes; glyph height at offset 0x2F; font data starts at offset 512; always 256 glyphs

const HEADER_SIZE = 512

/**
 * The loader stub starts EB 04 EB C3 lo hi: the Z80 reads two harmless
 * instructions and JP hhll, while the 8086 jumps to offset 6 and prints the
 * "Requires CPC, PCW…" message with MOV AH,9.
 */
export function isCpmCom(buf: ArrayBuffer): boolean {
  if (buf.byteLength < HEADER_SIZE) return false
  const bytes = new Uint8Array(buf, 0, HEADER_SIZE)
  if (bytes[0] !== 0xEB || bytes[1] !== 0x04 || bytes[2] !== 0xEB || bytes[3] !== 0xC3) return false
  const entry = (bytes[4] | (bytes[5] << 8)) - 0x100
  return entry > 0x2F && entry < HEADER_SIZE && bytes[6] === 0xB4 && bytes[7] === 0x09 && bytes[8] === 0xBA
}

export function parseCpm(buf: ArrayBuffer) {
  const bytes = new Uint8Array(buf)
  if (bytes.length < HEADER_SIZE)
    throw new Error('File too small to be a CP/M font .com')
  const glyphHeight = bytes[0x2f]
  if (glyphHeight === 0 || glyphHeight > 64)
    throw new Error(`Unexpected glyph height at 0x2F: ${glyphHeight}`)
  const bpg = glyphHeight // 8px wide = 1 byte per row
  const expected = HEADER_SIZE + 256 * bpg
  if (bytes.length < expected)
    throw new Error(`File too small for ${glyphHeight}px font (expected ${expected} bytes)`)
  return { fontData: bytes.slice(HEADER_SIZE, expected), glyphHeight, glyphWidth: 8, startChar: 0 }
}
