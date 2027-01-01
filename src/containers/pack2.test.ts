// Real files can't be kept in the repository, so the ones here are packed by
// the small packer below. The reader was also checked on the 3,313 files
// packed on the OS/2 Warp 4 CD. All of those are fT19. None was found in fT21.

import { describe, it, expect } from 'vitest'
import { detectArchive, openArchive } from './archive'
import { findFonts } from './archiveFonts'
import { huffmanTree, isPack2, listPack2, loadTables, unpack2, type Tree } from './pack2'
import { unpackFile } from './singleFile'

const ascii = (s: string) => [...new TextEncoder().encode(s)]
const u16 = (n: number) => [n & 255, n >> 8 & 255]
const u32 = (n: number) => [...u16(n), ...u16(n >>> 16)]

/** Put packed data into a file. */
function packFile(files: { name: string; size: number; data: number[] }[]): Uint8Array {
  const out: number[] = []
  files.forEach(({ name, size, data }, i) => {
    const path = [...ascii(name), 0]
    const next = i < files.length - 1 ? out.length + 41 + path.length + data.length : 0
    // 1996-08-09 04:47:12
    out.push(0xa5, 0x96, 0xfd, 0xff, ...u16(16 << 9 | 8 << 5 | 9), ...u16(4 << 11 | 47 << 5 | 6), 0x20, 0, 0, 0,
      ...u32(0), ...u32(size), ...u32(next), ...ascii('FTCOMP'), 0, 0, 0, 0, 0, ...u32(0), ...u16(path.length), ...path, ...data)
  })
  return Uint8Array.from(out)
}

const STREAM = [0, 0, 0, 0]
const literals = (bytes: number[]) => [...u16(bytes.length + 1), 0, ...bytes]
/** A block whose tokens have no codes. */
const plainBlock = (version: string, tokens: number[]) => [...ascii(version), 0xff, 0xff, ...u16(tokens.length), ...tokens]

async function unpackBlocks(size: number, ...blocks: number[][]): Promise<number[]> {
  const file = packFile([{ name: 'A.BIN', size, data: [...STREAM, ...blocks.flat()] }])
  return [...await unpack2(file, listPack2(file)[0])]
}

function codesOf(tree: Tree, code = '', codes = new Map<number, string>()): Map<number, string> {
  if (typeof tree === 'number') codes.set(tree, code)
  else {
    codesOf(tree.one, code + '1', codes)
    codesOf(tree.zero, code + '0', codes)
  }
  return codes
}

type Step =
  | { literal: number }
  | { length: number; distance: number }
  | { pairBack: number }
  | { recentPair: number }
  | { recentMatch: number }

/** Pack tokens with codes. `before` is how much was unpacked ahead of them. */
async function codedBlock(version: 'fT19' | 'fT21', steps: Step[], before: number): Promise<number[]> {
  const ft21 = version === 'fT21'
  const tables = await loadTables()
  const numberCodes = codesOf(ft21 ? tables.numbers.ft21 : tables.numbers.ft19)
  const weightCodes = codesOf(tables.weights)
  const isMatch = (s: number) => s >= 417 || (s >= 256 && s < 385 && (ft21 || s !== 320))
  // Many of the same weight, so that the order they are sorted in matters
  const weights = Array.from({ length: 433 }, (_, s) => 1 + s * 7 % 5)
  const factors = [3, 1, 2, 5]
  const codes = (literal: number, match: number) => codesOf(huffmanTree(weights.map((w, s) => w * (isMatch(s) ? match : literal))))
  const after = { literal: codes(factors[0], factors[1]), match: codes(factors[3], factors[2]) }

  let bits = ''
  const send = (codes: Map<number, string>, value: number) => {
    const code = codes.get(value)
    if (code === undefined) throw new Error(`No code for ${value}`)
    bits += code
  }
  const sendBits = (value: number, count: number) => { bits += value.toString(2).padStart(count, '0') }
  for (const weight of weights) send(weightCodes, weight)

  const tokens: number[] = []
  let position = ft21 ? before : Infinity
  let matched = false
  const sendSymbol = (symbol: number) => {
    send(matched ? after.match : after.literal, symbol)
    matched = isMatch(symbol)
  }
  function recent() {
    let [last, older] = [0, 1]
    return (byte: number) => {
      let n = byte
      if (byte === last) n = 256
      else if (ft21 && byte === older) n = 257
      else if (ft21) n = byte - Number(byte > last) - Number(byte > older)
      if (byte !== last) [last, older] = [byte, last]
      send(numberCodes, n)
    }
  }
  const sendPlain = (value: number) => send(numberCodes, value < (ft21 ? 2 : 1) ? 256 + value : value - (ft21 ? 2 : 1))
  const near = recent(), long = recent(), shortest = recent(), bands = [recent(), recent(), recent()]
  const pairs: number[][] = []
  const matches: number[][] = []

  for (const step of steps) {
    if ('literal' in step) {
      if (step.literal === 0x9e && !ft21) sendSymbol(320)
      else {
        sendSymbol(step.literal)
        position++
      }
      tokens.push(step.literal, ...step.literal === 0x9e ? [ft21 ? 0xff : 0x40] : [])
    } else if ('length' in step) {
      const { length, distance } = step
      let token: number[]
      if (length > 66) {
        sendSymbol(384)
        sendPlain(length - 67)
        sendPlain(distance & 255)
        long(distance >> 8)
        token = [0x9e, 0x80, length - 67, ...u16(distance)]
        position += length
      } else if (distance < 256) {
        sendSymbol(256 + length - 3)
        position += length
        near(distance)
        token = [0x9e, length - 3, distance]
      } else {
        const flag = 0x40 + length - 3
        sendSymbol(256 + flag)
        position += length
        if (flag === 0x40) {
          sendBits(distance & 3, 2)
          shortest((distance - 0x100) >> 2)
        } else if (distance < 0x1100) {
          sendBits(0, 1)
          sendBits(distance & 15, 4)
          bands[0]((distance - 0x100) >> 4)
        } else if (distance < 0x5100) {
          sendBits(1, 1)
          if (position >= 0x5100) sendBits(0, 1)
          sendBits((distance - 0x1100) & 63, 6)
          bands[1]((distance - 0x1100) >> 6)
        } else {
          const low = position < 0x9100 ? 6 : 7
          sendBits(3, 2)
          sendBits((distance - 0x5100) & (2 ** low - 1), low)
          bands[2]((distance - 0x5100) >> low)
        }
        token = [0x9e, flag, ...u16(distance)]
      }
      matches.unshift(token)
      tokens.push(...token)
    } else if ('recentMatch' in step) {
      sendSymbol(417 + step.recentMatch)
      const [token] = matches.splice(step.recentMatch, 1)
      matches.unshift(token)
      tokens.push(...token)
      position += token[1] === 0x80 ? token[2] + 67 : (token[1] & 63) + 3
    } else {
      let pair: number[]
      if ('pairBack' in step) {
        sendSymbol(385 + step.pairBack)
        pair = tokens.slice(-2 - step.pairBack, step.pairBack ? -step.pairBack : undefined)
      } else {
        sendSymbol(401 + step.recentPair)
        ;[pair] = pairs.splice(step.recentPair, 1)
      }
      pairs.unshift(pair)
      tokens.push(...pair)
      position += pair[0] === 0x9e ? 1 : 2
    }
  }
  const bytes = bits.match(/.{1,8}/g)!.map(b => parseInt(b.padEnd(8, '0'), 2))
  return [...ascii(version), ...u16(tokens.length), ...factors, ...bytes]
}

/** Tokens start with their length, which is sent as literals. */
const piece = (tokenLength: number): Step[] => [...u16(tokenLength + 1), 1].map(literal => ({ literal }))

const MATCHES: Step[] = [
  ...ascii('The quick').map(literal => ({ literal })), // 9 bytes of tokens
  { literal: 0x9e }, // 2
  { literal: 65 }, // 1
  { literal: 66 }, // 1
  { pairBack: 0 }, // 2
  { length: 5, distance: 8 }, // 3
  { length: 66, distance: 3 }, // 3
  { length: 20, distance: 0x0abc }, // 4
  { length: 66, distance: 0x1300 }, // 4
  { length: 300, distance: 0x0107 }, // 5
  { recentMatch: 2 }, // 4
  { length: 4, distance: 8 }, // 3
  { recentPair: 0 }, // 2
  { recentMatch: 2 }, // 5
  { literal: 67 }, // 1
]
const MATCH_TOKENS = 49

async function expected(steps: Step[]): Promise<number[]> {
  const out = [...(await loadTables()).dictionary]
  const start = out.length
  const matches: { length: number; distance: number }[] = []
  const copy = (match: { length: number; distance: number }) => {
    matches.unshift(match)
    for (let i = 0; i < match.length; i++) out.push(out[out.length - 1 - match.distance] ?? 0)
  }
  for (const step of steps) {
    if ('literal' in step) out.push(step.literal)
    else if ('length' in step) copy(step)
    else if ('recentMatch' in step) copy(matches.splice(step.recentMatch, 1)[0])
    else out.push(65, 66)
  }
  return out.slice(start)
}

describe('PACK2', () => {
  it('reads names, sizes and times, and unpacks each file', async () => {
    const file = packFile([
      { name: 'C:\\OS2\\DLL\\A.FON', size: 3, data: [...STREAM, 1, 2, 3] },
      { name: '\\B.TXT', size: 2, data: [...STREAM, ...plainBlock('fT19', literals([7, 8]))] },
    ])
    expect(isPack2(file)).toBe(true)
    const files = listPack2(file)
    expect(files).toMatchObject([{ path: 'OS2/DLL/A.FON', size: 3 }, { path: 'B.TXT', size: 2 }])
    expect(files[0].timestamp).toEqual(new Date(1996, 7, 9, 4, 47, 12))
    expect(await unpack2(file, files[0])).toEqual(Uint8Array.of(1, 2, 3))
    expect(await unpack2(file, files[1])).toEqual(Uint8Array.of(7, 8))
  })

  it.each(['fT19', 'fT21'] as const)('unpacks codes, matches and repeats (%s)', async version => {
    // Blocks of fT21 start with a mark for runs, where 255 is for none
    const none: Step[] = version === 'fT21' ? [{ literal: 0xff }] : []
    // Only fT21 has a far match this short
    const shortest: Step[] = version === 'fT21' ? [{ length: 3, distance: 0x3ff }] : []
    const steps = [...none, ...MATCHES, ...shortest]
    const block = await codedBlock(version, [...piece(MATCH_TOKENS + none.length + shortest.length * 4), ...steps], 4986)
    const out = (await expected(steps)).slice(none.length)
    expect(await unpackBlocks(out.length, block)).toEqual(out)
  })

  it.each(['fT19', 'fT21'] as const)('reads far distances, which depend on how much was unpacked (%s)', async version => {
    const none: Step[] = version === 'fT21' ? [{ literal: 0xff }] : []
    const filler = Array.from({ length: 20000 }, (_, i) => i * i >> 3 & 127)
    const first = plainBlock(version, literals([...none.length ? [0xff] : [], ...filler]))
    const far = (distance: number): Step[] => [...none, { length: 30, distance }, { length: 10, distance: 0x2345 }]
    const all = [...(await loadTables()).dictionary]
    const data: number[] = []
    const blocks: number[][] = []
    const add = (bytes: number[], block: number[]) => {
      all.push(...none.length ? [0xff] : [], ...bytes)
      data.push(...bytes)
      blocks.push(block)
    }
    for (const distance of [0x5234, 0x9000]) {
      add(filler, first)
      const before = all.length
      const copied = [...all, ...none.length ? [0xff] : []]
      const start = copied.length
      for (const step of far(distance)) {
        if ('length' in step) for (let i = 0; i < step.length; i++) copied.push(copied[copied.length - 1 - step.distance])
      }
      add(copied.slice(start), await codedBlock(version, [...piece(8 + none.length), ...far(distance)], before))
    }
    expect(await unpackBlocks(data.length, ...blocks)).toEqual(data)
  })

  it('keeps the order that symbols of the same weight are sorted in', () => {
    // As IBM's packer sorts them, which the files on the Warp 4 CD confirm
    const codes = codesOf(huffmanTree(Array.from({ length: 433 }, (_, s) => 1 + s * 7 % 5)))
    expect([0, 1, 2, 65, 66, 200, 256, 320, 385, 432].map(s => codes.get(s))).toMatchInlineSnapshot(`
      [
        "1010111001",
        "001101010",
        "01111111",
        "1010101100",
        "001010011",
        "1101000001",
        "001001111",
        "1101111001",
        "1101101100",
        "01001100",
      ]
    `)
  })

  it('puts back runs of fT21', async () => {
    // "A" is the most common, so as a length it's the shortest run, which is 4
    const block = [1, 1, 0, ...ascii('AAAA'), 1, ...ascii('BC'), ...ascii('A')]
    expect(await unpackBlocks(9, plainBlock('fT21', literals(block)))).toEqual(ascii('AAAABBBBC'))
  })

  it('rejects damaged files', async () => {
    const block = await codedBlock('fT19', [...piece(MATCH_TOKENS), ...MATCHES], 4986)
    const { length } = await expected(MATCHES)
    await expect(unpackBlocks(length + 1, block)).rejects.toThrow(/damaged/)
    await expect(unpackBlocks(length - 1, block)).rejects.toThrow(/damaged/)
    await expect(unpackBlocks(length, block.slice(0, 200))).rejects.toThrow(/damaged/)
    await expect(unpackBlocks(9, [1, 2, 3])).rejects.toThrow(/damaged/)
    const file = packFile([{ name: 'A', size: 1, data: STREAM }])
    file.set(u32(5000), 20)
    expect(() => listPack2(file)).toThrow(/damaged/)
  })

  it('opens as an archive whatever it is called, and lists its fonts', async () => {
    const file = packFile([
      { name: '\\OS2\\A.CH8', size: 1, data: [...STREAM, 1] },
      { name: '\\OS2\\README', size: 1, data: [...STREAM, 1] },
    ])
    expect(detectArchive('BUNDLE', file)).toBe('PACK2')
    const fonts = findFonts(await openArchive('PACK2', file))
    await fonts.finished
    expect(fonts.found.value.map(f => f.path)).toEqual(['OS2/A.CH8'])
  })
})

describe('unpackFile', () => {
  // "SZDD", the missing letter, the size, then 5 literals and a copy of the first 3
  const szdd = [0x53, 0x5a, 0x44, 0x44, 0x88, 0xf0, 0x27, 0x33, 0x41, 0x4e, ...u32(10), 0x1f, ...ascii('FONTS'), 0xf0, 0xf0, 0xf3, 0xf0]

  it('opens a file compressed twice, under the name it had', async () => {
    const inner = Uint8Array.from(szdd)
    expect(await unpackFile('VGA.FO_', inner)).toEqual({ name: 'VGA.FON', data: Uint8Array.from(ascii('FONTSFONTS')) })
    const packed = packFile([{ name: '\\SYSTEM\\VGA.FON', size: inner.length, data: [...STREAM, ...inner] }])
    const { name, data } = await unpackFile('VGAFONT', packed)
    expect(name).toBe('VGA.FON')
    expect(String.fromCharCode(...data)).toMatch(/^FONTSFON/)
  })

  it('leaves other files, and packed files with several inside, as they are', async () => {
    const plain = Uint8Array.of(1, 2, 3)
    expect(await unpackFile('a.bin', plain)).toEqual({ name: 'a.bin', data: plain })
    const several = packFile([{ name: 'A', size: 1, data: [...STREAM, 1] }, { name: 'B', size: 1, data: [...STREAM, 1] }])
    expect(await unpackFile('BUNDLE', several)).toEqual({ name: 'BUNDLE', data: several })
  })

  it('rejects a compressed file that is cut short', async () => {
    await expect(unpackFile('A.FO_', Uint8Array.from(szdd.slice(0, 18)))).rejects.toThrow(/damaged/)
  })
})
