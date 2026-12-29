/** Bytes per row for a glyph of the given pixel width. */
export function bpr(w: number): number { return Math.ceil(w / 8) }

/** Bytes per glyph for given pixel dimensions. */
export function glyphByteSize(w: number, h: number): number { return h * bpr(w) }

/** Read bit `x` from `data` starting at byte offset `offset`. */
export function getBit(data: Uint8Array, offset: number, x: number): boolean {
  return (data[offset + (x >> 3)] & (0x80 >> (x & 7))) !== 0
}

/** Set bit `x` in `data` starting at byte offset `offset`. */
export function setBit(data: Uint8Array, offset: number, x: number): void {
  data[offset + (x >> 3)] |= (0x80 >> (x & 7))
}

/** Add the ink of the first `w` bits of a row to another row, starting at its bit `x`. */
export function addRow(data: Uint8Array, offset: number, x: number, source: Uint8Array, sourceOffset: number, w: number): void {
  const shift = x & 7
  const count = bpr(w)
  let at = offset + (x >> 3)
  for (let i = 0; i < count; i++, at++) {
    let byte = source[sourceOffset + i]
    // Bits after the end of the row may be set
    if (i === count - 1 && w & 7) byte &= 0xFF << (8 - (w & 7))
    if (!byte) continue
    data[at] |= byte >> shift
    if (shift) data[at + 1] |= byte << (8 - shift)
  }
}

/** Clear bit `x` in `data` starting at byte offset `offset`. */
export function clearBit(data: Uint8Array, offset: number, x: number): void {
  data[offset + (x >> 3)] &= ~(0x80 >> (x & 7))
}
