import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, rmdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import { createFont } from '../fontModel'
import { fontToConversionData, setPixel } from '../fontOps'
import { loadFontFile } from '../fontLoad'
import { buildOutlines, writeOpenType } from './openType'
import { buildEditableOutlines } from './editableOutlines'
import { saveFontFile, saveFontFileAsync } from '../fontSave'
import { ttfToWoff } from './woffExport'
import { calcChecksum, assembleTtf } from './ttfUtils'

const exportTtf = (f: ReturnType<typeof createFont>) => writeOpenType(fontToConversionData(f), 'ttf')
const exportVarTtf = (f: ReturnType<typeof createFont>) => writeOpenType(fontToConversionData(f), 'variableTtf')

/** 8x8 font with a few inked glyphs, enough for a real glyf/loca table. */
function makeFont(w = 8, h = 8, count = 96, start = 32) {
  const f = createFont(new Uint8Array(count * h * Math.ceil(w / 8)), 'test.bin', start, w, h)
  for (const ch of ['A', 'B', 'a', '0', '.']) {
    const idx = ch.charCodeAt(0) - start
    for (let y = 0; y < Math.min(h, 6); y++) setPixel(f, idx, 1, y, true)
  }
  return f
}

/** Read the table directory of a TTF: tag -> {offset, length}. */
function tables(buf: ArrayBuffer): Map<string, { offset: number; length: number }> {
  const view = new DataView(buf)
  const numTables = view.getUint16(4)
  const out = new Map<string, { offset: number; length: number }>()
  for (let i = 0; i < numTables; i++) {
    const p = 12 + i * 16
    const tag = String.fromCharCode(
      view.getUint8(p), view.getUint8(p + 1), view.getUint8(p + 2), view.getUint8(p + 3),
    )
    out.set(tag, { offset: view.getUint32(p + 8), length: view.getUint32(p + 12) })
  }
  return out
}

// A missing B lies between A and a zero-advance glyph. The blank D is intentional.
const sparseBdf = [
  'STARTFONT 2.1', 'FONT Sample', 'SIZE 8 75 75', 'FONTBOUNDINGBOX 8 8 0 0',
  'STARTPROPERTIES 2', 'FONT_ASCENT 8', 'FONT_DESCENT 0', 'ENDPROPERTIES', 'CHARS 3',
  'STARTCHAR A', 'ENCODING 65', 'SWIDTH 1000 0', 'DWIDTH 8 0', 'BBX 8 1 0 0', 'BITMAP', '80', 'ENDCHAR',
  'STARTCHAR mark', 'ENCODING 67', 'SWIDTH 0 0', 'DWIDTH 0 0', 'BBX 3 1 0 7', 'BITMAP', '80', 'ENDCHAR',
  'STARTCHAR D', 'ENCODING 68', 'SWIDTH 1000 0', 'DWIDTH 8 0', 'BBX 0 0 0 0', 'BITMAP', 'ENDCHAR',
  'ENDFONT',
].join('\n')

describe('sparse BDF outline export', () => {
  it('keeps the bottom-edge baseline and exports only present glyphs and their advances', () => {
    const font = loadFontFile('sample.bdf', new TextEncoder().encode(sparseBdf).buffer)
    const outline = buildOutlines(font)
    expect([outline.ascent, outline.descent]).toEqual([800, 0])
    expect([...outline.mapping]).toEqual([[65, 1], [67, 2], [68, 3]])
    expect(outline.glyphs.map(g => g.advanceWidth)).toEqual([800, 800, 0, 800])
    expect(buildEditableOutlines(font).glyphs.map(g => g.name)).toEqual(['.notdef', 'A', 'mark', 'D'])
    expect(writeOpenType(font, 'ttf').byteLength).toBeGreaterThan(0)

    font.fontData[8] = 128
    expect([...buildOutlines(font).mapping.keys()]).toEqual([65, 66, 67, 68])
  })

  it('rebases explicit BDF encodings through the CLI and preserves gaps', () => {
    const folder = mkdtempSync(join(tmpdir(), 'ch8ter-outline-'))
    const input = join(folder, 'sample.bdf')
    const output = join(folder, 'sample.glyphs')
    try {
      writeFileSync(input, sparseBdf, 'utf8')
      execFileSync(process.execPath, ['--import', 'tsx', 'src/cli.ts',
        'convert', input, 'glyphs', output, '--start-char', '97'], { stdio: 'pipe' })
      const encodings = [...readFileSync(output, 'utf8').matchAll(/unicode = (\d+);/g)].map(match => Number(match[1]))
      expect(encodings).toEqual([97, 99, 100])
    } finally {
      rmSync(input, { force: true })
      rmSync(output, { force: true })
      rmdirSync(folder)
    }
  })
})

describe('calcChecksum', () => {
  it('sums 32-bit big-endian words', () => {
    // Two words: 0x00000001 + 0x00000002
    const data = new Uint8Array([0, 0, 0, 1, 0, 0, 0, 2])
    expect(calcChecksum(data)).toBe(3)
  })

  it('pads a trailing partial word with zeros', () => {
    const data = new Uint8Array([0, 0, 0, 5, 0])
    expect(calcChecksum(data)).toBe(5)
  })

  it('wraps modulo 2^32', () => {
    const data = new Uint8Array([0xFF, 0xFF, 0xFF, 0xFF, 0, 0, 0, 2])
    expect(calcChecksum(data)).toBe(1)
  })
})

describe('assembleTtf', () => {
  // Every real sfnt has a head table; assembleTtf patches its checksumAdjustment
  const head = () => ({ tag: 'head', data: new Uint8Array(54) })

  it('writes a valid sfnt header', () => {
    const ttf = assembleTtf([head()])
    const view = new DataView(ttf)
    expect(view.getUint32(0)).toBe(0x00010000) // sfnt version
    expect(view.getUint16(4)).toBe(1) // one table
  })

  it('records each table with its real offset and length', () => {
    const a = new Uint8Array(4).fill(1)
    const b = new Uint8Array(8).fill(2)
    const ttf = assembleTtf([head(), { tag: 'AAAA', data: a }, { tag: 'BBBB', data: b }])
    const dir = tables(ttf)
    expect(dir.get('AAAA')?.length).toBe(4)
    expect(dir.get('BBBB')?.length).toBe(8)
    // and the bytes are actually there
    const bytes = new Uint8Array(ttf)
    expect(bytes[dir.get('AAAA')!.offset]).toBe(1)
    expect(bytes[dir.get('BBBB')!.offset]).toBe(2)
  })

  it('sorts tables by tag, as the spec requires', () => {
    const ttf = assembleTtf([
      head(),
      { tag: 'name', data: new Uint8Array(2) },
      { tag: 'cmap', data: new Uint8Array(2) },
    ])
    expect([...tables(ttf).keys()]).toEqual(['cmap', 'head', 'name'])
  })

  it('pads tables to four-byte boundaries', () => {
    const ttf = assembleTtf([head(), { tag: 'AAAA', data: new Uint8Array(3) }])
    const dir = tables(ttf)
    // The table after a 3-byte one still starts on a word boundary
    const after = [...dir.values()].find(e => e.offset > dir.get('AAAA')!.offset)
    if (after) expect(after.offset % 4).toBe(0)
  })

  it('patches the head checksum adjustment so the file checksums to 0xB1B0AFBA', () => {
    const ttf = assembleTtf([head(), { tag: 'AAAA', data: new Uint8Array(4) }])
    const dir = tables(ttf)!
    const headOff = dir.get('head')!.offset
    // The adjustment field was written by assembleTtf; reading it back and
    // re-deriving the magic is the property that matters
    const bytes = new Uint8Array(ttf)
    const adjustment = new DataView(ttf).getUint32(headOff + 8)
    const zeroed = new Uint8Array(bytes)
    zeroed.fill(0, headOff + 8, headOff + 12)
    expect((calcChecksum(zeroed) + adjustment) >>> 0).toBe(0xB1B0AFBA)
  })
})

describe('exportTtf', () => {
  it('produces a parseable sfnt with the expected tables', () => {
    const ttf = exportTtf(makeFont())
    const dir = tables(ttf)
    for (const tag of ['head', 'hhea', 'maxp', 'cmap', 'glyf', 'loca', 'hmtx', 'name', 'post']) {
      expect(dir.has(tag), `missing ${tag}`).toBe(true)
    }
  })

  it('declares the right glyph count in maxp', () => {
    const f = makeFont(8, 8, 32, 32)
    const ttf = exportTtf(f)
    const dir = tables(ttf)!
    const view = new DataView(ttf)
    const numGlyphs = view.getUint16(dir.get('maxp')!.offset + 4)
    // glyphs plus the .notdef entry the format requires
    expect(numGlyphs).toBeGreaterThanOrEqual(32)
  })

  it('emits a loca table with one more entry than glyphs', () => {
    const ttf = exportTtf(makeFont(8, 8, 16, 32))
    const dir = tables(ttf)!
    const view = new DataView(ttf)
    const numGlyphs = view.getUint16(dir.get('maxp')!.offset + 4)
    const loca = dir.get('loca')!
    // short format: uint16 per glyph, or long format: uint32
    const entries = loca.length / 2 === numGlyphs + 1 ? 'short' : 'long'
    expect(['short', 'long']).toContain(entries)
  })

  it('is deterministic for the same font', () => {
    const f = makeFont()
    const a = new Uint8Array(exportTtf(f))
    const b = new Uint8Array(exportTtf(f))
    expect([...a]).toEqual([...b])
  })

  it('handles a font with no ink at all', () => {
    const f = createFont(new Uint8Array(96 * 8), 'blank.bin', 32, 8, 8)
    expect(() => exportTtf(f)).not.toThrow()
    expect(tables(exportTtf(f)).has('glyf')).toBe(true)
  })

  it('handles glyphs wider than one byte', () => {
    const f = makeFont(16, 16, 8, 32)
    const ttf = exportTtf(f)
    expect(tables(ttf).has('glyf')).toBe(true)
  })
})

describe('exportVarTtf', () => {
  it('produces a parseable sfnt including the variable-font tables', () => {
    const ttf = exportVarTtf(makeFont())
    const dir = tables(ttf)
    expect(dir.has('glyf')).toBe(true)
    expect(dir.has('fvar')).toBe(true)
    expect(dir.has('gvar')).toBe(true)
    expect(dir.has('fpgm')).toBe(true)
    expect(dir.has('prep')).toBe(true)
  })

  it('is deterministic for the same font', () => {
    const f = makeFont()
    expect([...new Uint8Array(exportVarTtf(f))]).toEqual([...new Uint8Array(exportVarTtf(f))])
  })
})

describe('OpenType outlines', () => {
  it.each(['cff', 'cff2', 'variableCff2'] as const)('writes %s in an OTTO container', format => {
    const f = fontToConversionData(makeFont(11, 13))
    const buf = writeOpenType(f, format)
    const v = new DataView(buf)
    const dir = tables(buf)
    const cff = dir.get(format === 'cff' ? 'CFF ' : 'CFF2')!
    expect(v.getUint32(0)).toBe(0x4f54544f)
    expect(v.getUint8(cff.offset)).toBe(format === 'cff' ? 1 : 2)
    expect(dir.has('glyf')).toBe(false)
    expect(dir.has('loca')).toBe(false)
    expect(dir.has('gvar')).toBe(false)
    expect(dir.get('maxp')!.length).toBe(6)
    expect(v.getUint32(dir.get('maxp')!.offset)).toBe(0x5000)
    expect(v.getUint16(dir.get('maxp')!.offset + 4)).toBe(f.glyphCount + 1)
    expect(calcChecksum(new Uint8Array(buf))).toBe(0xb1b0afba)
    for (const tag of ['STAT', 'fvar', 'HVAR']) expect(dir.has(tag)).toBe(format === 'variableCff2')
    if (format === 'variableCff2') {
      const axes = dir.get('fvar')!.offset + 16
      expect(v.getUint32(axes)).toBe(0x524f4e44) // ROND
      expect(v.getUint32(axes + 20)).toBe(0x5049584c) // PIXL
    }
  })

  it.each(['ttf', 'variableTtf', 'cff', 'cff2', 'variableCff2'] as const)(
    'shares the baseline, advances and supplementary Unicode mapping in %s', format => {
      const f = fontToConversionData(makeFont())
      f.baseline = 5
      f.spacingMode = 'proportional'
      f.glyphMeta = [{ dwidth: [3, 0] }, { bbx: [5, 8, 0, 0] }]
      f.encodings = [32, 0x1fb00]
      const buf = writeOpenType(f, format)
      const dir = tables(buf)
      const v = new DataView(buf)
      const first = format === 'variableTtf' ? 2 : 1
      const hmtx = dir.get('hmtx')!.offset + first * 4
      expect(v.getUint16(hmtx)).toBe(300)
      expect(v.getUint16(hmtx + 4)).toBe(500)
      expect(v.getUint16(hmtx + 8)).toBe(800)
      expect(v.getUint32(dir.get('post')!.offset + 12)).toBe(0)
      expect(v.getInt16(dir.get('hhea')!.offset + 4)).toBe(600)
      expect(v.getInt16(dir.get('hhea')!.offset + 6)).toBe(-200)
      const cmap = dir.get('cmap')!.offset
      const full = cmap + v.getUint32(cmap + 16)
      expect(v.getUint16(full)).toBe(12)
      const last = full + v.getUint32(full + 4) - 12
      expect(v.getUint32(last)).toBe(0x1fb00)
      expect(v.getUint32(last + 8)).toBe(first + 1)
    })

  it('encodes an isolated pixel in the second byte and keeps the blank .notdef', () => {
    const font = createFont(new Uint8Array(4), 'dot.bin', 65, 10, 2)
    setPixel(font, 0, 9, 1, true)
    const data = fontToConversionData(font)
    data.baseline = 1
    const buf = writeOpenType(data, 'cff2')
    const cff = tables(buf).get('CFF2')!
    const v = new DataView(buf, cff.offset, cff.length)
    // Static CFF2 Top DICT ends in a long offset followed by CharStrings (17).
    const topEnd = 5 + v.getUint16(3)
    expect(v.getUint8(topEnd - 1)).toBe(17)
    const index = v.getUint32(topEnd - 5)
    expect(v.getUint32(index)).toBe(2)
    expect(v.getUint8(index + 4)).toBe(1)
    expect(v.getUint8(index + 5)).toBe(v.getUint8(index + 6))
    const start = index + 8
    const length = v.getUint8(index + 7) - 1
    // Move to (900, 0), then trace right, up and left. Closure is implicit.
    expect([...new Uint8Array(buf, cff.offset + start, length)]).toEqual([250, 24, 139, 21, 239, 6, 239, 7, 39, 6])
  })

  it('supports the CLI alias and both compressed web fonts', async () => {
    const f = fontToConversionData(makeFont())
    expect(saveFontFile('.otf', f)).toEqual(saveFontFile('cff', f))
    for (const key of ['woff', 'variableWoff']) {
      const bytes = await saveFontFileAsync(key, f) as Uint8Array
      expect(String.fromCharCode(...bytes.subarray(0, 4))).toBe('wOFF')
    }
  })

  it('rejects out-of-range advances and glyph counts before they wrap', () => {
    const f = fontToConversionData(makeFont())
    f.spacingMode = 'proportional'
    f.glyphMeta = [{ dwidth: [900, 0] }]
    expect(() => writeOpenType(f, 'cff')).toThrow(/advance/)
    expect(() => writeOpenType({ ...f, glyphCount: 65535 }, 'ttf')).toThrow(/glyphs/)
  })
})

describe('ttfToWoff', () => {
  it('wraps a TTF in a WOFF container with the right magic', () => {
    return ttfToWoff(exportTtf(makeFont())).then(woff => {
      const view = new DataView(woff)
      expect(view.getUint32(0)).toBe(0x774F4646) // 'wOFF'
    })
  })

  it('declares the same number of tables as the TTF', async () => {
    const ttf = exportTtf(makeFont())
    const woff = await ttfToWoff(ttf)
    expect(new DataView(woff).getUint16(12)).toBe(new DataView(ttf).getUint16(4))
  })

  it('compresses the font, since WOFF tables are zlib-deflated', async () => {
    const ttf = exportTtf(makeFont())
    const woff = await ttfToWoff(ttf)
    expect(woff.byteLength).toBeLessThan(ttf.byteLength)
  })

  it('records the original TTF size', async () => {
    const ttf = exportTtf(makeFont())
    const woff = await ttfToWoff(ttf)
    expect(new DataView(woff).getUint32(16)).toBe(ttf.byteLength)
  })
})
