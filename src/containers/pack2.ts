/**
 * Files packed for the OS/2 installer with IBM's PACK2, whose signature also
 * says FTCOMP. Each has one or more files, compressed on their own.
 *
 * The data is in blocks, which are unpacked in two steps. Huffman codes give a
 * list of tokens, with codes to repeat recent tokens as well as to spell them
 * out. The tokens are then literals, and matches with what came before. Newer
 * blocks (fT21) also shorten runs of the same byte first.
 *
 * Nothing about the format was published. This was written from what Jason
 * Summers worked out for Deark (https://github.com/jsummers/deark).
 * See docs/containers/pack2.md.
 */

import { inflate } from '../deflate'
import { PACK2_TABLES } from './pack2Tables'

export interface Pack2File {
  path: string
  size: number
  compressedSize: number
  timestamp: Date | null
  /** Where the compressed data starts. */
  offset: number
}

const DAMAGED = 'This packed OS/2 file is damaged'
const HEADER_SIZE = 41
/** How much of a file it takes to know one. */
export const PACK2_HEAD = HEADER_SIZE

export function isPack2(data: Uint8Array, at = 0): boolean {
  return data.length >= at + HEADER_SIZE &&
    data[at] === 0xa5 && data[at + 1] === 0x96 && data[at + 2] === 0xfd && data[at + 3] === 0xff &&
    String.fromCharCode(...data.subarray(at + 24, at + 30)) === 'FTCOMP'
}

function dosDate(date: number, time: number): Date | null {
  if (!date) return null
  return new Date(1980 + (date >> 9), ((date >> 5) & 15) - 1, date & 31, time >> 11, (time >> 5) & 63, (time & 31) * 2)
}

export function listPack2(data: Uint8Array): Pack2File[] {
  const view = new DataView(data.buffer, data.byteOffset, data.length)
  const files: Pack2File[] = []
  let at = 0
  do {
    if (!isPack2(data, at)) throw new Error(DAMAGED)
    const attributes = view.getUint32(at + 12, true)
    const next = view.getUint32(at + 20, true)
    const offset = at + HEADER_SIZE + view.getUint16(at + 39, true)
    const end = attributes || next || data.length
    if (end < offset || end > data.length || (next && next <= at)) throw new Error(DAMAGED)
    const name = new TextDecoder('windows-1252').decode(data.subarray(at + HEADER_SIZE, offset))
    files.push({
      path: name.split('\0')[0].replace(/\\/g, '/').replace(/^([a-z]:)?\/+/i, ''),
      size: view.getUint32(at + 16, true),
      compressedSize: end - offset,
      timestamp: dosDate(view.getUint16(at + 4, true), view.getUint16(at + 6, true)),
      offset,
    })
    at = next
  } while (at)
  return files
}

// Huffman codes

/** Reads bits from the top of each byte down. Past the end they are 0. */
class BitReader {
  private data: Uint8Array
  private at: number

  constructor(data: Uint8Array, offset: number) {
    this.data = data
    this.at = offset * 8
  }

  bits(count: number): number {
    let value = 0
    for (; count > 0; count--, this.at++) {
      value = value << 1 | ((this.data[this.at >>> 3] ?? 0) >> (7 - (this.at & 7)) & 1)
    }
    return value
  }

  symbol(tree: Tree): number {
    while (typeof tree !== 'number') tree = this.bits(1) ? tree.one : tree.zero
    return tree
  }

  /** The first byte that no bit was read from. */
  get nextByte(): number {
    return Math.ceil(this.at / 8)
  }
}

export type Tree = number | { one: Tree; zero: Tree }

interface Weighted<T> {
  weight: number
  value: T
}

/**
 * Sort in the order that IBM's packer does. Items of the same weight change
 * places, and the codes depend on where they end up, so no other sort will do.
 */
function sortByWeight<T>(items: Weighted<T>[], low = 0, high = items.length - 1) {
  if (high - low <= 16) {
    for (let i = low + 1; i <= high; i++) {
      const item = items[i]
      let to = low
      while (to < i && items[to].weight < item.weight) to++
      items.copyWithin(to + 1, to, i)
      items[to] = item
    }
    return
  }
  const middle = items[(low + high) >> 1].weight
  let left = low
  let right = high
  while (left <= right) {
    while (items[left].weight < middle) left++
    while (items[right].weight > middle) right--
    if (left > right) break
    const item = items[left]
    items[left++] = items[right]
    items[right--] = item
  }
  sortByWeight(items, low, right)
  sortByWeight(items, left, high)
}

/** Weights are 16-bit, as they were for the packer. */
export function huffmanTree(weights: ArrayLike<number>): Tree {
  const light: Weighted<Tree>[] = []
  const queue: Weighted<Tree>[] = []
  for (let symbol = 0; symbol < weights.length; symbol++) {
    const weight = weights[symbol]
    if (weight === 1) {
      // Those of weight 1 go first. Each takes the place of the first of the others, which moves to the end
      light.push({ weight, value: symbol })
      if (queue.length) queue.push(queue.shift()!)
    } else if (weight) {
      queue.push({ weight, value: symbol })
    }
  }
  sortByWeight(queue)
  queue.unshift(...light)
  if (queue.length === 0) throw new Error(DAMAGED)
  // A lone symbol still has a code of 1 bit
  if (queue.length === 1) return { one: queue[0].value, zero: queue[0].value }
  for (;;) {
    const [one, zero] = queue.splice(0, 2)
    const value = { one: one.value, zero: zero.value }
    if (queue.length === 0) return value
    const weight = (one.weight + zero.weight) & 0xffff
    let low = 0
    let high = queue.length
    while (low < high) {
      const mid = (low + high) >> 1
      if (queue[mid].weight < weight) low = mid + 1
      else high = mid
    }
    queue.splice(low, 0, { weight, value })
  }
}

// Tokens

/** Starts a match in the tokens. */
const ESCAPE = 0x9e
/** The length of a match is in its flag, up to 66. With this flag it's in the next byte. */
const LONG_MATCH = 0x80
const LONG_MATCH_MIN = 67
/** Flag of a match whose distance is 2 bytes. */
const FAR = 0x40

// Symbols. Those below 256 are literal bytes.
const MATCH = 0x100
const FAR_MATCH = MATCH + FAR
const COPY_PAIR = MATCH + LONG_MATCH + 1
const RECENT_PAIR = COPY_PAIR + 16
const RECENT_MATCH = RECENT_PAIR + 16
const SYMBOLS = RECENT_MATCH + 16

/** In place of a number: 16 weights of 0, or the same number as last time. */
const REPEAT = 0x100

/**
 * Distances of 2 bytes are in bands, by how many low bits are sent as they
 * are. Early in a file the last band is out of reach, or takes 1 bit fewer.
 */
const BANDS = [{ start: 0x100, lowBits: 4 }, { start: 0x1100, lowBits: 6 }, { start: 0x5100, lowBits: 7 }]
const LAST_BAND_IN_FULL = 0x9100

interface Tables {
  /** For the weights at the start of a block. */
  weights: Tree
  /** For the numbers in a match, by version. */
  numbers: { ft19: Tree; ft21: Tree }
  dictionary: Uint8Array
}

let tables: Promise<Tables> | null = null

export function loadTables(): Promise<Tables> {
  tables ??= inflate(Uint8Array.from(atob(PACK2_TABLES), c => c.charCodeAt(0))).then(bytes => {
    const view = new DataView(bytes.buffer)
    const words = (at: number) => Array.from({ length: REPEAT + 1 }, (_, i) => view.getUint16(at + i * 2, true))
    const numbers = words(514)
    return {
      weights: huffmanTree(words(0)),
      numbers: { ft19: huffmanTree(numbers), ft21: huffmanTree([...numbers.slice(0, 252), 4, 4, 0, 0, numbers[REPEAT], 120]) },
      dictionary: bytes.subarray(1028),
    }
  })
  return tables
}

/** Turns numbers into bytes, where some stand for the last byte or, in fT21, the one before it. */
function recentBytes(ft21: boolean): (number: number) => number {
  let last = 0
  let older = 1
  return number => {
    if (!ft21) return last = number === REPEAT ? last : number
    if (number === REPEAT) return last
    let byte = older
    if (number !== REPEAT + 1) {
      // The two that have their own numbers are left out of the count
      byte = number
      if (byte >= Math.min(last, older)) byte++
      if (byte >= Math.max(last, older)) byte++
    }
    older = last
    return last = byte
  }
}

/** The last 16 of something, latest first. */
class Recent {
  private items: number[] = new Array(16).fill(0)

  add(item: number) {
    this.items.unshift(item)
    this.items.pop()
  }

  /** The one at `index`, which is taken out to be added again. */
  take(index: number): number {
    const [item] = this.items.splice(index, 1)
    this.items.push(0)
    return item
  }
}

/** Read `size` bytes of tokens. `position` is how much was unpacked before them. */
function readTokens(reader: BitReader, size: number, position: number, ft21: boolean, { weights, numbers }: Tables): Uint8Array {
  const factors = [reader.bits(8), reader.bits(8), reader.bits(8), reader.bits(8)]
  const counts: number[] = []
  while (counts.length < SYMBOLS) {
    const weight = reader.symbol(weights)
    if (weight === REPEAT) counts.push(...new Array(16).fill(0))
    else counts.push(weight)
  }
  counts.length = SYMBOLS

  // fT19 has no far match of 3 bytes. Its symbol is for a literal that looks like an escape
  const isMatch = (symbol: number) =>
    symbol >= RECENT_MATCH || (symbol >= MATCH && symbol < COPY_PAIR && (ft21 || symbol !== FAR_MATCH))

  // What follows a match is unlike what follows a literal, so each has its codes
  function codes(literalFactor: number, matchFactor: number): Tree {
    const scaled = counts.map((count, symbol) => count * (isMatch(symbol) ? matchFactor : literalFactor))
    const most = Math.max(...scaled)
    if (most < 0x100) return huffmanTree(scaled)
    const scale = Math.floor(0xffff / most)
    return huffmanTree(scaled.map(weight => weight && Math.max(1, (weight * scale) >> 8)))
  }
  const afterLiteral = codes(factors[0], factors[1])
  const afterMatch = factors[2] || factors[3] ? codes(factors[3], factors[2]) : afterLiteral

  // The last token can go past the end
  const tokens = new Uint8Array(size + 8)
  let at = 0
  const put = (...bytes: number[]) => { for (const byte of bytes) tokens[at++] = byte }

  const number = () => reader.symbol(ft21 ? numbers.ft21 : numbers.ft19)
  /** A number in a long match, where 0 has the code for a repeat, and in fT21 1 has the next. */
  const plainNumber = () => {
    const n = number()
    return n >= REPEAT ? n - REPEAT : n + (ft21 ? 2 : 1)
  }
  const nearDistance = recentBytes(ft21)
  const longDistance = recentBytes(ft21)
  const shortestDistance = recentBytes(ft21)
  const bandDistances = BANDS.map(() => recentBytes(ft21))

  function farDistance(shortest: boolean): number {
    let { start, lowBits } = BANDS[0]
    let high = shortestDistance
    if (shortest) {
      lowBits = 2
    } else {
      let band = 0
      if (reader.bits(1)) band = (!ft21 || position >= BANDS[2].start) && reader.bits(1) ? 2 : 1
      ;({ start, lowBits } = BANDS[band])
      if (band === 2 && ft21 && position < LAST_BAND_IN_FULL) lowBits--
      high = bandDistances[band]
    }
    const low = reader.bits(lowBits)
    return start + (high(number()) << lowBits) + low
  }

  const pairs = new Recent()
  const matches = new Recent()
  let tree = afterLiteral
  while (at < size) {
    const symbol = reader.symbol(tree)
    tree = isMatch(symbol) ? afterMatch : afterLiteral
    if (symbol < MATCH) {
      put(symbol)
      if (ft21 && symbol === ESCAPE) put(0xff)
      position++
    } else if (symbol === FAR_MATCH && !ft21) {
      put(ESCAPE, FAR)
    } else if (symbol < COPY_PAIR) {
      const flag = symbol - MATCH
      matches.add(at)
      put(ESCAPE, flag)
      if (flag === LONG_MATCH) {
        const length = plainNumber()
        position += length + LONG_MATCH_MIN
        put(length, plainNumber(), longDistance(number()))
      } else {
        position += (flag & 0x3f) + 3
        if (flag < FAR) {
          put(nearDistance(number()))
        } else {
          const distance = farDistance(flag === FAR)
          put(distance, distance >> 8)
        }
      }
    } else if (symbol < RECENT_MATCH) {
      const from = at - 2 - (symbol - COPY_PAIR)
      const pair = symbol < RECENT_PAIR
        ? (tokens[from] ?? 0) | (tokens[from + 1] ?? 0) << 8
        : pairs.take(symbol - RECENT_PAIR)
      pairs.add(pair)
      put(pair, pair >> 8)
      position += (pair & 0xff) === ESCAPE ? 1 : 2
    } else {
      const from = matches.take(symbol - RECENT_MATCH)
      const flag = tokens[from + 1]
      position += flag === LONG_MATCH ? tokens[from + 2] + LONG_MATCH_MIN : (flag & 0x3f) + 3
      matches.add(at)
      put(...tokens.slice(from, from + (flag === LONG_MATCH ? 5 : flag & FAR ? 4 : 3)))
    }
  }
  return tokens.subarray(0, at)
}

// Unpacking

/** Everything unpacked so far, which matches copy from. */
class History {
  private bytes: Uint8Array
  length: number
  private limit: number

  constructor(start: Uint8Array, limit: number) {
    this.bytes = new Uint8Array(start.length + 0x10000)
    this.bytes.set(start)
    this.length = start.length
    this.limit = start.length + limit
  }

  add(byte: number) {
    if (this.length === this.bytes.length) {
      if (this.length > this.limit) throw new Error(DAMAGED)
      const larger = new Uint8Array(this.length * 2)
      larger.set(this.bytes)
      this.bytes = larger
    }
    this.bytes[this.length++] = byte
  }

  repeat(distance: number, length: number) {
    for (; length > 0; length--) this.add(this.bytes[this.length - 1 - distance] ?? 0)
  }

  since(start: number): Uint8Array {
    return this.bytes.subarray(start, this.length)
  }
}

/** The tokens are in pieces, each with its length and whether it has matches. */
function unpackTokens(tokens: Uint8Array, history: History, ft21: boolean) {
  const literalEscape = ft21 ? 0xff : FAR
  const word = (at: number) => tokens[at] | tokens[at + 1] << 8
  let at = 0
  while (at < tokens.length) {
    const end = at + 2 + word(at)
    if (end < at + 3 || end > tokens.length) throw new Error(DAMAGED)
    const hasMatches = tokens[at + 2] !== 0
    at += 3
    while (at < end) {
      const byte = tokens[at++]
      if (!hasMatches || byte !== ESCAPE) {
        history.add(byte)
        continue
      }
      const flag = tokens[at++]
      if (flag === literalEscape) {
        history.add(ESCAPE)
      } else if (flag === LONG_MATCH) {
        history.repeat(word(at + 1), tokens[at] + LONG_MATCH_MIN)
        at += 3
      } else if (flag & FAR) {
        history.repeat(word(at), (flag & 0x3f) + 3)
        at += 2
      } else {
        history.repeat(tokens[at++], flag + 3)
      }
    }
    if (at !== end) throw new Error(DAMAGED)
  }
}

/**
 * Put back the runs that fT21 takes out. A marker stands for each run, and its
 * length is in a list at the end, as a byte that is shorter the more common
 * that byte is in the block.
 */
function expandRuns(block: Uint8Array): Uint8Array {
  const marker = block[0]
  if (marker === 0xff) return block.subarray(1)
  const listSize = block[1] | block[2] << 8
  if (block.length < 3 + listSize) throw new Error(DAMAGED)
  const listStart = block.length - listSize

  const byteCounts: Weighted<number>[] = Array.from({ length: 256 }, (_, value) => ({ weight: 0, value }))
  for (const byte of block.subarray(0, listStart)) byteCounts[byte].weight++
  sortByWeight(byteCounts)
  const rank = new Uint8Array(256)
  byteCounts.forEach(({ value }, i) => { rank[value] = 255 - i })

  const out: number[] = []
  let list = listStart
  for (let at = 3; at < listStart; at++) {
    if (block[at] !== marker) {
      out.push(block[at])
      continue
    }
    const length = rank[block[list++]]
    // The rarest byte is for a marker that is only itself
    if (length === 0xff) out.push(marker)
    else {
      at++
      for (let i = length + 4; i > 0; i--) out.push(block[at])
    }
  }
  return Uint8Array.from(out)
}

export async function unpack2(data: Uint8Array, file: Pack2File): Promise<Uint8Array> {
  const tables = await loadTables()
  const packed = data.subarray(file.offset, file.offset + file.compressedSize)
  const view = new DataView(packed.buffer, packed.byteOffset, packed.length)
  const version = (at: number) => at + 6 <= packed.length ? String.fromCharCode(...packed.subarray(at, at + 4)) : ''

  let at = 4
  // A file that wouldn't get smaller is kept as it was
  if (!/^fT(19|21)$/.test(version(at))) {
    if (packed.length - at !== file.size) throw new Error(DAMAGED)
    return packed.slice(at)
  }

  const history = new History(tables.dictionary, file.size * 2)
  const blocks: Uint8Array[] = []
  let size = 0
  for (let name = version(at); name === 'fT19' || name === 'fT21'; name = version(at)) {
    const ft21 = name === 'fT21'
    const start = history.length
    const tokenSize = view.getUint16(at + 4, true)
    at += 6
    let tokens: Uint8Array
    if (tokenSize === 0xffff) {
      // Tokens without codes
      if (at + 2 > packed.length) throw new Error(DAMAGED)
      const end = at + 2 + view.getUint16(at, true)
      tokens = packed.subarray(at + 2, end)
      at = end
    } else {
      const reader = new BitReader(packed, at)
      tokens = readTokens(reader, tokenSize, start, ft21, tables)
      at = reader.nextByte
    }
    unpackTokens(tokens, history, ft21)
    const block = ft21 ? expandRuns(history.since(start)) : history.since(start)
    blocks.push(block)
    size += block.length
    if (size > file.size) throw new Error(DAMAGED)
  }
  if (size !== file.size) throw new Error(DAMAGED)

  const out = new Uint8Array(size)
  let to = 0
  for (const block of blocks) {
    out.set(block, to)
    to += block.length
  }
  return out
}
