/**
 * Decoders for the PKZIP 1.x compression methods that came before Deflate:
 * Shrink (method 1, dynamic LZW) and Implode (method 6, LZ77 with
 * Shannon-Fano coded lengths and distances). Archives from before PKZIP 2.04g
 * (1993) mostly use these, which covers many old DOS font collections.
 *
 * Both follow PKWARE's APPNOTE, with the quirks of the real PKZIP encoders as
 * described by Hans Wennborg's "Shrink, Reduce, and Implode" write-up and
 * matched by Info-ZIP UnZip.
 */

/** Reads bits least-significant first, the order both methods use. */
class BitReader {
  private pos = 0
  private buf = 0
  private count = 0
  private data: Uint8Array

  constructor(data: Uint8Array) {
    this.data = data
  }

  /** Next `n` bits (n <= 24), or -1 once the data runs out. */
  bits(n: number): number {
    while (this.count < n) {
      if (this.pos >= this.data.length) return -1
      this.buf |= this.data[this.pos++] << this.count
      this.count += 8
    }
    const v = this.buf & ((1 << n) - 1)
    this.buf >>>= n
    this.count -= n
    return v
  }
}

// ─── Shrink ────────────────────────────────────────────────

const SHRINK_MAX_CODE = 8191
const SHRINK_CONTROL = 256
const FREE = -1

/**
 * Decompress Shrink data. Codes start at 9 bits and grow to 13 on request;
 * control code 256 is followed by 1 (one bit wider) or 2 (partial clear:
 * every code that isn't the prefix of another code is freed for reuse).
 */
export function unshrink(data: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size)
  if (size === 0) return out
  const reader = new BitReader(data)
  // prefix[c] is FREE for an unused code; codes 0-255 are the literals
  const prefix = new Int16Array(SHRINK_MAX_CODE + 1).fill(FREE)
  const suffix = new Uint8Array(SHRINK_MAX_CODE + 1)
  for (let i = 0; i < 256; i++) suffix[i] = i
  // Free codes in ascending order; new entries always take the lowest
  let queue: number[] = []
  for (let c = 257; c <= SHRINK_MAX_CODE; c++) queue.push(c)
  let head = 0
  let width = 9
  const stack = new Uint8Array(SHRINK_MAX_CODE + 1)

  const isLiteral = (c: number) => c < 256
  const inUse = (c: number) => isLiteral(c) || (c > 256 && prefix[c] !== FREE)

  function partialClear() {
    const isPrefix = new Uint8Array(SHRINK_MAX_CODE + 1)
    for (let c = 257; c <= SHRINK_MAX_CODE; c++) {
      if (prefix[c] !== FREE) isPrefix[prefix[c]] = 1
    }
    queue = []
    head = 0
    for (let c = 257; c <= SHRINK_MAX_CODE; c++) {
      if (!isPrefix[c]) {
        prefix[c] = FREE
        queue.push(c)
      }
    }
  }

  /** Next data code, acting on control codes on the way; -1 at the end. */
  function readCode(): number {
    for (;;) {
      const c = reader.bits(width)
      if (c !== SHRINK_CONTROL) return c
      const sub = reader.bits(width)
      if (sub === 1 && width < 13) width++
      else if (sub === 2) partialClear()
      else throw new Error('Shrink data is damaged (bad control code)')
    }
  }

  function firstByte(c: number): number {
    let n = 0
    while (!isLiteral(c)) {
      if (n++ > SHRINK_MAX_CODE || !inUse(c)) throw new Error('Shrink data is damaged (bad code)')
      c = prefix[c]
    }
    return c
  }

  /** Write code `c`'s string at `pos`; returns its first byte. */
  function emit(c: number, pos: number): { first: number; end: number } {
    let n = 0
    // Walk the prefix chain back to a literal. A chain that loops or reaches
    // a freed code can't come from a real encoder.
    while (!isLiteral(c)) {
      if (n > SHRINK_MAX_CODE || !inUse(c)) throw new Error('Shrink data is damaged (bad code)')
      stack[n++] = suffix[c]
      c = prefix[c]
    }
    stack[n++] = c
    if (pos + n > size) throw new Error('Shrink data is longer than its declared size')
    for (let i = 0; i < n; i++) out[pos + i] = stack[n - 1 - i]
    return { first: c, end: pos + n }
  }

  let prev = readCode()
  if (prev < 0) throw new Error('Shrink data is empty')
  if (!isLiteral(prev)) throw new Error('Shrink data is damaged (first code is not a literal)')
  out[0] = prev
  let pos = 1

  while (pos < size) {
    const c = readCode()
    if (c < 0) break
    if (c === SHRINK_CONTROL) throw new Error('Shrink data is damaged (bad code)')
    const next = head < queue.length ? queue[head] : -1
    if (c === next) {
      // KwKwK: the code being defined right now is prev's string plus its own first byte
      if (!inUse(prev)) throw new Error('Shrink data is damaged (bad code)')
      prefix[c] = prev
      suffix[c] = firstByte(prev)
    } else if (!inUse(c)) {
      throw new Error('Shrink data is damaged (unknown code)')
    }
    const { first, end } = emit(c, pos)
    pos = end
    // The entry the encoder added after writing prev: prev's string plus this one's first byte.
    // prev may have just been freed by a partial clear; the entry is kept anyway,
    // like PKZIP does, and is only an error if it is ever used while prev is free.
    if (next >= 0) {
      head++
      prefix[next] = prev
      suffix[next] = first
    }
    prev = c
  }

  if (pos < size) throw new Error('Shrink data ended early')
  return out
}

// ─── Implode ───────────────────────────────────────────────

/** A Shannon-Fano code, decoded canonically (see readTree). */
interface Tree {
  /** Number of codes of each length, 1-16. */
  count: Uint16Array
  /** Symbols ordered by code length, then symbol value. */
  symbols: Uint16Array
}

/**
 * Read a code-length table: a byte holding the number of entries minus one,
 * then bytes of (run length - 1) << 4 | (code length - 1).
 */
function readTree(d: Uint8Array, pos: number, numSymbols: number): { tree: Tree; pos: number } {
  if (pos >= d.length) throw new Error('Implode data is truncated')
  const entries = d[pos++] + 1
  const lengths = new Uint8Array(numSymbols)
  let n = 0
  for (let i = 0; i < entries; i++) {
    if (pos >= d.length) throw new Error('Implode data is truncated')
    const b = d[pos++]
    const len = (b & 0x0f) + 1
    const run = (b >> 4) + 1
    if (n + run > numSymbols) throw new Error('Implode code table is damaged')
    lengths.fill(len, n, n + run)
    n += run
  }
  if (n !== numSymbols) throw new Error('Implode code table is damaged')

  const count = new Uint16Array(17)
  for (const len of lengths) count[len]++
  // Every symbol has a code and the code must be complete
  let left = 1
  for (let len = 1; len <= 16; len++) {
    left = left * 2 - count[len]
    if (left < 0) throw new Error('Implode code table is damaged')
  }
  if (left !== 0) throw new Error('Implode code table is damaged')

  const offs = new Uint16Array(17)
  for (let len = 1; len < 16; len++) offs[len + 1] = offs[len] + count[len]
  const symbols = new Uint16Array(numSymbols)
  for (let s = 0; s < numSymbols; s++) symbols[offs[lengths[s]]++] = s
  return { tree: { count, symbols }, pos }
}

/**
 * Decode one symbol. PKZIP gives the last symbol the all-zeros code and
 * counts upwards towards the first: inverting each bit turns that into the
 * ordinary canonical code (shortest first, then by symbol), read
 * most-significant bit first.
 */
function decodeSymbol(r: BitReader, tree: Tree): number {
  let code = 0
  let first = 0
  let index = 0
  for (let len = 1; len <= 16; len++) {
    const bit = r.bits(1)
    if (bit < 0) throw new Error('Implode data is truncated')
    code |= bit ^ 1
    const count = tree.count[len]
    if (code - first < count) return tree.symbols[index + code - first]
    index += count
    first = (first + count) << 1
    code <<= 1
  }
  throw new Error('Implode data is damaged (bad code)')
}

/**
 * Decompress Implode data. General purpose flag bit 1 selects an 8 KB
 * window (else 4 KB) and bit 2 a coded literal table (else raw bytes).
 *
 * `pk101` reproduces PKZIP 1.01/1.02, which chose the minimum match length
 * from the window size instead of the literal table; callers retry with it
 * when the normal reading fails its CRC.
 */
export function explode(data: Uint8Array, size: number, flags: number, pk101 = false): Uint8Array {
  const largeWindow = (flags & 2) !== 0
  const literalTree = (flags & 4) !== 0
  const out = new Uint8Array(size)
  if (size === 0) return out

  let pos = 0
  let lit: Tree | null = null
  if (literalTree) ({ tree: lit, pos } = readTree(data, pos, 256))
  const { tree: lenTree, pos: p2 } = readTree(data, pos, 64)
  const { tree: distTree, pos: p3 } = readTree(data, p2, 64)
  const r = new BitReader(data.subarray(p3))

  const lowBits = largeWindow ? 7 : 6
  const minMatch = (pk101 ? largeWindow : literalTree) ? 3 : 2
  let o = 0
  while (o < size) {
    const flag = r.bits(1)
    if (flag < 0) throw new Error('Implode data is truncated')
    if (flag === 1) {
      const b = lit ? decodeSymbol(r, lit) : r.bits(8)
      if (b < 0) throw new Error('Implode data is truncated')
      out[o++] = b
      continue
    }
    const low = r.bits(lowBits)
    if (low < 0) throw new Error('Implode data is truncated')
    const dist = (low | (decodeSymbol(r, distTree) << lowBits)) + 1
    let len = decodeSymbol(r, lenTree)
    if (len === 63) {
      const extra = r.bits(8)
      if (extra < 0) throw new Error('Implode data is truncated')
      len += extra
    }
    len += minMatch
    if (len > size - o) throw new Error('Implode data is longer than its declared size')
    // Byte by byte: a match may overlap its own output, and anything
    // before the start of the file reads as zero
    for (let i = 0; i < len; i++, o++) out[o] = o >= dist ? out[o - dist] : 0
  }
  return out
}
