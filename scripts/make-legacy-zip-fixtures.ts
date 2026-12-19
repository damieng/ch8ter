// Generate the Shrink (method 1) and Implode (method 6) ZIP fixtures in
// src/testFixtures/zip/.
//
// No tool still writes these PKZIP 1.x methods, so this file carries its own
// encoders, used only here. Their output is not trusted on its own: every
// archive is checked with Info-ZIP UnZip, an independent decoder, which must
// report no errors and reproduce each input byte for byte. The script fails
// if it does not. Needs an `unzip` built with USE_UNSHRINK (UnZip 6.00 is;
// Git for Windows ships one), or set UNZIP_BIN.
//
//   pnpm tsx scripts/make-legacy-zip-fixtures.ts
//
// The archives are committed, so this only needs re-running to change them.

import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { parseLha } from '../src/containers/lha'
import { crc32 } from '../src/containers/zip'

const here = dirname(fileURLToPath(import.meta.url))
const fixtures = join(here, '..', 'src', 'testFixtures')
const outDir = join(fixtures, 'zip')
const unzipBin = process.env.UNZIP_BIN ?? 'unzip'

class BitWriter {
  bytes: number[] = []
  buf = 0
  n = 0
  write(v: number, bits: number) {
    for (let i = 0; i < bits; i++) {
      this.buf |= ((v >> i) & 1) << this.n
      if (++this.n === 8) { this.bytes.push(this.buf); this.buf = 0; this.n = 0 }
    }
  }
  finish(): Uint8Array {
    if (this.n > 0) this.bytes.push(this.buf)
    return new Uint8Array(this.bytes)
  }
}

// ─── Shrink ───
function shrink(data: Uint8Array): Uint8Array {
  const w = new BitWriter()
  let width = 9
  const MAX = 8191
  const dict = new Map<number, number>()   // prefix*256+byte -> code
  const prefixOf = new Int32Array(MAX + 1).fill(-1)
  const keyOf = new Int32Array(MAX + 1).fill(-1)
  let queue: number[] = []
  for (let c = 257; c <= MAX; c++) queue.push(c)
  let clears = 0, widens = 0

  const writeCode = (c: number) => {
    while (c >= 1 << width) { w.write(256, width); w.write(1, width); width++; widens++ }
    w.write(c, width)
  }
  const partialClear = () => {
    const isPrefix = new Uint8Array(MAX + 1)
    for (let c = 257; c <= MAX; c++) if (prefixOf[c] >= 0) isPrefix[prefixOf[c]] = 1
    queue = []
    for (let c = 257; c <= MAX; c++) {
      if (isPrefix[c]) continue
      if (keyOf[c] >= 0) dict.delete(keyOf[c])
      prefixOf[c] = -1
      keyOf[c] = -1
      queue.push(c)
    }
    clears++
  }

  if (data.length === 0) return new Uint8Array(0)
  let cur = data[0]
  for (let i = 1; i < data.length; i++) {
    const b = data[i]
    const key = cur * 256 + b
    const hit = dict.get(key)
    if (hit !== undefined) { cur = hit; continue }
    writeCode(cur)
    if (queue.length === 0) {
      partialClear()
      w.write(256, width); w.write(2, width)
    }
    if (queue.length > 0) {
      const nc = queue.shift()!
      dict.set(key, nc)
      prefixOf[nc] = cur
      keyOf[nc] = key
    }
    cur = b
  }
  writeCode(cur)
  console.log(`  shrink: ${data.length} -> ${w.bytes.length} bytes, ${clears} partial clears, ${widens} widenings`)
  return w.finish()
}

// ─── Implode ───
function huffmanLengths(freq: number[], maxLen: number): number[] {
  let f = freq.map(x => Math.max(1, x))
  for (;;) {
    type Node = { w: number; sym?: number; l?: Node; r?: Node }
    let nodes: Node[] = f.map((w, sym) => ({ w, sym }))
    while (nodes.length > 1) {
      nodes.sort((a, b) => a.w - b.w)
      const [a, b] = nodes.splice(0, 2)
      nodes.push({ w: a.w + b.w, l: a, r: b })
    }
    const lens = new Array(f.length).fill(0)
    const walk = (n: Node, d: number) => { if (n.sym !== undefined) lens[n.sym] = Math.max(1, d); else { walk(n.l!, d + 1); walk(n.r!, d + 1) } }
    walk(nodes[0], 0)
    if (Math.max(...lens) <= maxLen) return lens
    f = f.map(x => (x >> 1) | 1)
  }
}

function writeTable(out: number[], lens: number[]) {
  const pairs: number[] = []
  for (let i = 0; i < lens.length;) {
    let run = 1
    while (i + run < lens.length && lens[i + run] === lens[i] && run < 16) run++
    pairs.push(((run - 1) << 4) | (lens[i] - 1))
    i += run
  }
  out.push(pairs.length - 1, ...pairs)
}

/** Deflate-style canonical codes: shortest first, then by symbol. */
function canonical(lens: number[]): number[] {
  const count = new Array(17).fill(0)
  for (const l of lens) count[l]++
  count[0] = 0
  const next = new Array(17).fill(0)
  let code = 0
  for (let bits = 1; bits <= 16; bits++) { code = (code + count[bits - 1]) << 1; next[bits] = code }
  return lens.map(l => next[l]++)
}

/**
 * PKZIP's Shannon-Fano codes are the canonical codes with every bit
 * inverted, written most-significant bit first.
 */
function writeSym(w: BitWriter, codes: number[], lens: number[], s: number) {
  const c = codes[s], l = lens[s]
  for (let j = l - 1; j >= 0; j--) w.write(((c >> j) & 1) ^ 1, 1)
}

function implode(data: Uint8Array, flags: number): Uint8Array {
  const large = (flags & 2) !== 0
  const litTree = (flags & 4) !== 0
  const window = large ? 8192 : 4096
  const lowBits = large ? 7 : 6
  const minLen = litTree ? 3 : 2
  const maxLen = minLen + 63 + 255
  type Tok = { lit: number } | { dist: number; len: number }
  const toks: Tok[] = []
  const chains = new Map<number, number[]>()
  for (let i = 0; i < data.length;) {
    let bestLen = 0, bestDist = 0
    if (i + 1 < data.length) {
      const cands = chains.get(data[i] * 256 + data[i + 1]) ?? []
      for (let k = cands.length - 1; k >= 0; k--) {
        const p = cands[k]
        if (i - p > window) break
        let l = 0
        while (l < maxLen && i + l < data.length && data[p + l] === data[i + l]) l++
        if (l > bestLen) { bestLen = l; bestDist = i - p; if (l === maxLen) break }
      }
    }
    const adv = bestLen >= minLen ? bestLen : 1
    if (bestLen >= minLen) toks.push({ dist: bestDist, len: bestLen })
    else toks.push({ lit: data[i] })
    for (let j = 0; j < adv; j++, i++) {
      if (i + 1 < data.length) {
        const key = data[i] * 256 + data[i + 1]
        let a = chains.get(key)
        if (!a) chains.set(key, a = [])
        a.push(i)
      }
    }
  }
  const litF = new Array(256).fill(0), lenF = new Array(64).fill(0), distF = new Array(64).fill(0)
  let matches = 0, longMatches = 0
  for (const t of toks) {
    if ('lit' in t) litF[t.lit]++
    else {
      matches++
      const ls = Math.min(63, t.len - minLen)
      if (ls === 63) longMatches++
      lenF[ls]++
      distF[(t.dist - 1) >> lowBits]++
    }
  }
  const litL = huffmanLengths(litF, 16), lenL = huffmanLengths(lenF, 16), distL = huffmanLengths(distF, 16)
  const litC = canonical(litL), lenC = canonical(lenL), distC = canonical(distL)
  const head: number[] = []
  if (litTree) writeTable(head, litL)
  writeTable(head, lenL)
  writeTable(head, distL)
  const w = new BitWriter()
  for (const t of toks) {
    if ('lit' in t) {
      w.write(1, 1)
      if (litTree) writeSym(w, litC, litL, t.lit)
      else w.write(t.lit, 8)
    } else {
      w.write(0, 1)
      w.write((t.dist - 1) & ((1 << lowBits) - 1), lowBits)
      writeSym(w, distC, distL, (t.dist - 1) >> lowBits)
      const ls = t.len - minLen
      if (ls >= 63) { writeSym(w, lenC, lenL, 63); w.write(ls - 63, 8) }
      else writeSym(w, lenC, lenL, ls)
    }
  }
  const body = w.finish()
  console.log(`  implode flags=${flags}: ${data.length} -> ${head.length + body.length} bytes, ${matches} matches (${longMatches} long)`)
  return new Uint8Array([...head, ...body])
}

// ─── ZIP container ───
const u16 = (n: number) => [n & 255, (n >>> 8) & 255]
const u32 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]
const TIME = (12 << 11) | (0 << 5) | 0
const DATE = ((1992 - 1980) << 9) | (3 << 5) | 14

function zip(files: { name: string; data: Uint8Array; method: number; flags?: number }[]): Uint8Array {
  const L: number[] = [], C: number[] = []
  for (const f of files) {
    const name = new TextEncoder().encode(f.name)
    const packed = f.method === 1 ? shrink(f.data) : implode(f.data, f.flags ?? 0)
    const crc = crc32(f.data), off = L.length, flags = f.flags ?? 0
    const fixed = [...u16(flags), ...u16(f.method), ...u16(TIME), ...u16(DATE), ...u32(crc), ...u32(packed.length), ...u32(f.data.length), ...u16(name.length), ...u16(0)]
    L.push(...u32(0x04034b50), ...u16(10), ...fixed, ...name, ...packed)
    C.push(...u32(0x02014b50), ...u16(10), ...u16(10), ...fixed, ...u16(0), ...u16(0), ...u16(0), ...u32(0x20), ...u32(off), ...name)
  }
  return new Uint8Array([...L, ...C, ...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(C.length), ...u32(L.length), ...u16(0)])
}

// ─── Inputs ───
const lha = parseLha(new Uint8Array(readFileSync(join(fixtures, 'lha/lh5.lzh'))))
const gpl: Uint8Array = lha.entries.find((e: { filename: string }) => e.filename === 'gpl-2').data
const cpi = new Uint8Array(readFileSync(join(fixtures, 'cpi/sample.cpi')))
// Mixed: text, pseudo-random bytes (many new codes, forcing partial clears),
// then a long run of one byte (long matches; ties up shrink codes)
let seed = 12345
const rnd = new Uint8Array(12000).map(() => (seed = (seed * 1103515245 + 12345) >>> 0) >>> 24)
const run = new Uint8Array(20000).fill(0x41)
const mixed = new Uint8Array([...gpl.subarray(0, 6000), ...rnd, ...run, ...gpl.subarray(6000, 9000)])

mkdirSync(outDir, { recursive: true })
const gplHead = gpl.subarray(0, 8000)
const archives: Record<string, { name: string; data: Uint8Array; method: number; flags?: number }[]> = {
  'shrink.zip': [
  { name: 'GPL-2.TXT', data: gpl, method: 1 },
  { name: 'SAMPLE.CPI', data: cpi, method: 1 },
  { name: 'MIXED.BIN', data: mixed, method: 1 },
  ],
  'implode.zip': [
  { name: 'GPL4K2.TXT', data: gplHead, method: 6, flags: 0 },
  { name: 'GPL8K2.TXT', data: gplHead, method: 6, flags: 2 },
  { name: 'GPL4K3.TXT', data: gplHead, method: 6, flags: 4 },
  { name: 'GPL8K3.TXT', data: gpl, method: 6, flags: 6 },
  { name: 'SAMPLE.CPI', data: cpi, method: 6, flags: 6 },
  { name: 'MIXED.BIN', data: mixed, method: 6, flags: 2 },
  ],
}

// Check each archive with Info-ZIP before keeping it
const scratch = mkdtempSync(join(tmpdir(), 'legacy-zip-'))
try {
  for (const [file, files] of Object.entries(archives)) {
    console.log(file)
    const bytes = zip(files)
    const path = join(scratch, file)
    writeFileSync(path, bytes)
    execFileSync(unzipBin, ['-tq', path], { stdio: 'inherit' })
    for (const f of files) {
      const out = execFileSync(unzipBin, ['-p', path, f.name], { maxBuffer: 1 << 24 })
      if (Buffer.compare(out, Buffer.from(f.data)) !== 0) throw new Error(`Info-ZIP extracted ${file}/${f.name} differently`)
    }
    writeFileSync(join(outDir, file), bytes)
  }
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
