// Coverage for the .com dispatch and the EGA/VGA and CP/M parsers.
//
// A .com file can be several quite different things: a PC Magazine / Mefford TSR
// loader, an EGA/VGA loader, or a CP/M Plus font with a 512-byte PSF2AMS header.
// Each format is asked whether it recognises the bytes.

import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { matchCom, openCom } from './comOpener'
import { AmbiguousFormatError } from './formatRouter'
import { isEgaCom, parseEgaCom } from './egaComParser'
import { isTsrCom, parseTsrCom } from './tsrComParser'
import { isCpmCom, parseCpm } from './cpmParser'
import { exportCpm } from './cpmExport'
import { describeOpenedFile } from '../openFile'
import { summarizeLinkOffer } from '../openHash'
import { loadFontFile } from '../fontLoad'

/** A copy of these bytes, typed as a plain ArrayBuffer for the parsers. */
function buf(u8: Uint8Array): ArrayBuffer {
  return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer
}

/** The shape of a CP/M Plus font without its loader code: height at 0x2F, then 256 glyphs from 512. */
function makeCpm(height = 8): Uint8Array {
  const out = new Uint8Array(512 + 256 * height)
  out[0x2F] = height
  // Give 'A' some ink so it is a plausible font
  const a = 512 + 65 * height
  for (let r = 0; r < height; r++) out[a + r] = 0xFF
  return out
}

/**
 * An EGA/VGA loader: a COM stub containing the INT 10h function-11 call
 * pattern, with the font bitmap somewhere after it.
 */
function makeEga(height = 14): Uint8Array {
  const fontOffset = 0x200
  const total = fontOffset + 256 * height
  const out = new Uint8Array(total)

  // JMP short at the start, as real loaders have
  out[0] = 0xE9
  // isEgaCom requires "font" in the version string within the first 80 bytes
  const banner = new TextEncoder().encode('EGA font loader')
  out.set(banner, 3)

  // MOV AX, 1110h  ->  B8 10 11
  out[0x10] = 0xB8
  out[0x11] = 0x10
  out[0x12] = 0x11
  // MOV BH, height ->  BB xx HH
  out[0x14] = 0xBB
  out[0x15] = 0x00
  out[0x16] = height
  // MOV BP, fontOffset+0x100 -> BD lo hi
  const bp = fontOffset + 0x100
  out[0x18] = 0xBD
  out[0x19] = bp & 0xFF
  out[0x1A] = (bp >> 8) & 0xFF
  // INT 10h -> CD 10
  out[0x1C] = 0xCD
  out[0x1D] = 0x10

  // Font bitmap: space blank, 'A' and 'B' inked
  const a = fontOffset + 65 * height
  const b = fontOffset + 66 * height
  for (let r = 0; r < height; r++) {
    out[a + r] = 0xFF
    out[b + r] = 0x0F
  }
  return out
}

/** A CP/M Plus font with the real PSF2AMS loader. */
function psf2ams(height: number): Uint8Array {
  return exportCpm({
    fontData: makeCpm(height).slice(512), glyphWidth: 8, glyphHeight: height, startChar: 0, glyphCount: 256,
    baseline: height - 1, meta: null, glyphMeta: null, fontName: '',
  })
}

/** A PC Magazine loader holding one plausible font per height. */
function makeTsr(heights: number[], jump = 0xEB): Uint8Array {
  // One inked byte between fonts stops the scanner starting a font early
  const out = new Uint8Array(0x101 + heights.reduce((n, h) => n + 256 * h + 1, 0)).fill(0xFF)
  out[0] = jump
  out.set(new TextEncoder().encode('PC Magazine font'), 3)
  let offset = 0x101
  for (const height of heights) {
    out.fill(0, offset, offset + height)
    out.fill(0, offset + 32 * height, offset + 33 * height)
    offset += 256 * height + 1
  }
  return out
}

/** Carries both banners, and the EGA load call points at a different font. */
function ambiguousCom(): Uint8Array {
  const tsr = makeTsr([16], 0xE9)
  const out = new Uint8Array(tsr.length + 256 * 8).fill(0x3C)
  out.set(tsr)
  // MOV AX,1100h; MOV BX,0800h; MOV BP,font; INT 10h
  const bp = tsr.length + 0x100
  out.set([0xB8, 0x00, 0x11, 0xBB, 0x00, 0x08, 0xBD, bp & 0xFF, bp >> 8, 0xCD, 0x10], 0x20)
  return out
}

describe('parseCpm', () => {
  it('reads the height from the header and the glyphs after it', () => {
    const parsed = parseCpm(buf(makeCpm(8)))
    expect(parsed.glyphHeight).toBe(8)
    expect(parsed.fontData.length).toBe(256 * 8)
  })

  it('supports a taller font', () => {
    expect(parseCpm(buf(makeCpm(16))).glyphHeight).toBe(16)
  })

  it('rejects a file smaller than the 512-byte header', () => {
    expect(() => parseCpm(buf(new Uint8Array(100)))).toThrow(/too small/)
  })

  it('rejects an implausible glyph height', () => {
    const bad = makeCpm(8)
    bad[0x2F] = 0
    expect(() => parseCpm(buf(bad))).toThrow(/Unexpected glyph height/)

    const huge = makeCpm(8)
    huge[0x2F] = 65
    expect(() => parseCpm(buf(huge))).toThrow(/Unexpected glyph height/)
  })

  it('rejects a file too short for the declared height', () => {
    const short = new Uint8Array(600)
    short[0x2F] = 16 // needs 512 + 4096 bytes
    expect(() => parseCpm(buf(short))).toThrow(/too small for 16px font/)
  })
})

describe('isEgaCom / parseEgaCom', () => {
  it('recognises an EGA loader by its INT 10h function-11 pattern', () => {
    expect(isEgaCom(buf(makeEga(14)))).toBe(true)
  })

  it('rejects a plain CP/M font', () => {
    expect(isEgaCom(buf(makeCpm(8)))).toBe(false)
  })

  it('rejects a buffer too short to contain the pattern', () => {
    expect(isEgaCom(buf(new Uint8Array(10)))).toBe(false)
  })

  it('extracts the font and its height', () => {
    const parsed = parseEgaCom(buf(makeEga(14)))
    expect(parsed.glyphHeight).toBe(14)
    expect(parsed.fontData.length).toBe(256 * 14)
  })

  it('finds the bitmap through the fallback scan when the stub is absent', () => {
    // No INT 10h pattern, but a plausible bitmap: a blank space glyph plus
    // inked 'A' and 'B'. The scan tries 16, 14 then 8 and takes the first
    // self-consistent size, so just require it to find one.
    const height = 16
    const out = new Uint8Array(256 * height)
    for (let r = 0; r < height; r++) {
      out[65 * height + r] = 0xFF
      out[66 * height + r] = 0xFF
    }
    const parsed = parseEgaCom(buf(out))
    expect(parsed.fontData.length).toBe(256 * parsed.glyphHeight)
    expect([8, 14, 16]).toContain(parsed.glyphHeight)
  })

  it('throws when there is no plausible font anywhere', () => {
    // All zeroes has a blank space but no inked 'A'/'B', so nothing matches
    const zeros = new Uint8Array(4096)
    expect(() => parseEgaCom(buf(zeros))).toThrow(/Cannot determine font height/)
  })
})

describe('isTsrCom', () => {
  it('requires a jump instruction at the start', () => {
    const loader = new Uint8Array(300)
    loader.set(new TextEncoder().encode('PC Magazine'), 2)
    expect(isTsrCom(buf(loader))).toBe(false)
  })

  it('recognises a Magazine loader', () => {
    const loader = new Uint8Array(300)
    loader[0] = 0xE9
    loader.set(new TextEncoder().encode('PC Magazine FONT'), 2)
    expect(isTsrCom(buf(loader))).toBe(true)
  })

  it('recognises a Mefford loader', () => {
    const loader = new Uint8Array(300)
    loader[0] = 0xEB
    loader.set(new TextEncoder().encode('Mefford'), 2)
    expect(isTsrCom(buf(loader))).toBe(true)
  })

  it('ignores a short buffer', () => {
    const loader = new Uint8Array(100)
    loader[0] = 0xE9
    loader.set(new TextEncoder().encode('PC Magazine'), 2)
    expect(isTsrCom(buf(loader))).toBe(false)
  })

  it('reports no fonts when the loader holds none', () => {
    const loader = new Uint8Array(300)
    loader[0] = 0xE9
    loader.set(new TextEncoder().encode('Mefford'), 2)
    expect(() => parseTsrCom(buf(loader))).toThrow(/No valid font data/)
  })
})

describe('isCpmCom', () => {
  it('recognises the PSF2AMS stub that ch8ter writes', () => {
    expect(isCpmCom(buf(psf2ams(8)))).toBe(true)
  })

  it('does not accept a file only because its size and height byte fit', () => {
    expect(isCpmCom(buf(makeCpm(8)))).toBe(false)
  })

  it('needs the Z80 entry point to be inside the header', () => {
    const bytes = psf2ams(8)
    bytes[5] = 0x40
    expect(isCpmCom(buf(bytes))).toBe(false)
  })
})

describe('openCom dispatch', () => {
  it('opens a CP/M font with the right shape', () => {
    const result = openCom(buf(psf2ams(8)))
    expect(result).toMatchObject({ id: 'cpm', label: 'CP/M Plus', charset: 'cpm' })
    expect(result.fonts).toHaveLength(1)
    expect(result.fonts[0]).toMatchObject({ glyphHeight: 8, glyphWidth: 8, startChar: 0 })
    expect(result.fonts[0].fontData[65 * 8]).toBe(0xFF)
  })

  it('opens an EGA font with the right shape', () => {
    const result = openCom(buf(makeEga(14)))
    expect(result).toMatchObject({ id: 'ega', charset: 'cp437' })
    expect(result.fonts[0].glyphHeight).toBe(14)
  })

  it('opens every font in a TSR loader', () => {
    const result = openCom(buf(makeTsr([16, 8])))
    expect(result).toMatchObject({ id: 'tsr', charset: 'cp437' })
    expect(result.fonts.map(f => f.glyphHeight)).toEqual([16, 8])
  })

  it('names the formats it tried for an unknown program', () => {
    // The right size and height for the old CP/M catch-all
    expect(() => openCom(buf(makeCpm(8)))).toThrow(
      'does not match any supported font format. Tried PC Magazine TSR, EGA/VGA, Font Mania, VFONT, HP Palmtop FCL and CP/M Plus.')
  })

  it('says what is wrong with a loader it recognises', () => {
    const loader = new Uint8Array(1000)
    loader[0] = 0xEB
    loader.set(new TextEncoder().encode('PC Magazine font'), 3)
    expect(() => openCom(buf(loader))).toThrow(/PC Magazine TSR: No valid font data/)
    expect(() => openCom(buf(psf2ams(16).slice(0, 1000)))).toThrow(/CP\/M Plus: File too small for 16px font/)
  })

  it('does not ask when two formats read the same font', () => {
    const both = makeTsr([16], 0xE9)
    expect(isEgaCom(buf(both))).toBe(true)
    expect(matchCom(buf(both)).map(m => m.id)).toEqual(['tsr'])
  })

  it('reports each reading when two formats disagree', () => {
    const both = ambiguousCom()
    expect(matchCom(buf(both)).map(m => m.id)).toEqual(['tsr', 'ega'])
    expect(() => openCom(buf(both))).toThrow(AmbiguousFormatError)
    expect(() => openCom(buf(both))).toThrow('PC Magazine TSR (tsr) or EGA/VGA (ega)')
    expect(openCom(buf(both), 'ega').fonts[0].glyphHeight).toBe(8)
    expect(openCom(buf(both), 'tsr').fonts[0].glyphHeight).toBe(16)
  })

  it('reads an unmarked file when the format is named', () => {
    expect(openCom(buf(makeCpm(8)), 'cpm').fonts[0].glyphHeight).toBe(8)
  })
})

describe('.com files through the app and command line', () => {
  it('opens a single match directly', () => {
    expect(describeOpenedFile('a.com', buf(psf2ams(8)))).toMatchObject({
      kind: 'fonts', charsetKey: 'cpm', descriptors: [{ name: 'a.com', result: { meta: { format: 'CP/M Plus' } } }],
    })
  })

  it('offers each format of an ambiguous file with a ready outcome', () => {
    const out = describeOpenedFile('both.com', buf(ambiguousCom()))
    if (out.kind !== 'choice') throw new Error('expected a choice, got ' + out.kind)
    expect(out.name).toBe('both.com')
    expect(out.choices.map(c => c.label)).toEqual(['PC Magazine TSR', 'EGA/VGA'])
    expect(out.choices.map(c => summarizeLinkOffer(c.outcome)!.fonts[0].glyphHeight)).toEqual([16, 8])
    // The link confirmation leaves the asking to the format chooser
    expect(summarizeLinkOffer(out)).toBeNull()
  })

  it('reports an unknown program as an error', () => {
    const out = describeOpenedFile('game.com', buf(new Uint8Array(5000)))
    expect(out).toMatchObject({ kind: 'error', message: expect.stringContaining('Tried PC Magazine TSR') })
  })

  it('loads the named format, whatever the extension', () => {
    const both = buf(ambiguousCom())
    expect(() => loadFontFile('both.com', both)).toThrow(AmbiguousFormatError)
    expect(loadFontFile('both.com', both, { inputFormat: 'ega' })).toMatchObject({ glyphHeight: 8, source: 'ega' })
    expect(loadFontFile('both.dat', both, { inputFormat: 'tsr' })).toMatchObject({ glyphHeight: 16, source: 'tsr' })
  })

  it('takes the format from --input-format', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ch8ter-com-'))
    try {
      const input = join(dir, 'both.com')
      writeFileSync(input, ambiguousCom())
      const run = (...args: string[]) => spawnSync(process.execPath,
        ['--import', 'tsx', 'src/cli.ts', 'convert', input, 'bdf', join(dir, 'out.bdf'), ...args], { encoding: 'utf8' })
      const asked = run()
      expect(asked.status).toBe(1)
      expect(asked.stderr).toContain('PC Magazine TSR (tsr) or EGA/VGA (ega)')
      expect(asked.stderr).toContain('--input-format')
      const named = run('--input-format', 'ega')
      expect(named.stderr).toContain('8x8, 256 glyphs')
      expect(named.status).toBe(0)
      expect(run('--input-format', 'nope').stderr).toContain('requires one of: msx')
    } finally {
      rmSync(dir, { recursive: true })
    }
  }, 30_000)
})
