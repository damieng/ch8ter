import { describe, expect, it } from 'vitest'
import { bpr, getBit, setBit } from '../bitUtils'
import { type FontColor, withPalettes } from '../fontColor'
import type { FontConversionData } from '../fontLoad'
import { keepsColor, saveFontFileAsync } from '../fontSave'
import { buildEditableOutlines } from './editableOutlines'
import { colorLayers } from './colorLayers'

const RED = 0xff0000ff, GREEN = 0x00ff00ff, GLASS = 0x0000ff80

/** One glyph per drawing. Digits are palette entries and '.' is empty. */
function font(glyphs: string[][], colors: number[], textColor?: number): FontConversionData & { color: FontColor } {
  const w = glyphs[0][0].length, h = glyphs[0].length, stride = bpr(w)
  const fontData = new Uint8Array(glyphs.length * h * stride)
  const pixels = Uint8Array.from(glyphs.flat().join(''), c => c === '.' ? 0 : Number(c))
  pixels.forEach((index, i) => { if (index) setBit(fontData, Math.floor(i / w) * stride, i % w) })
  return {
    fontData, color: { pixels, palette: [0, ...colors].map((rgba, i) => i === textColor ? { rgba, text: true } : { rgba }) },
    glyphWidth: w, glyphHeight: h, startChar: 65, glyphCount: glyphs.length, baseline: h - 1,
    meta: null, encodings: null, glyphMeta: null, populated: null, fontName: 'Test',
    spacingMode: 'monospace', detectedCharset: 'iso8859_1', useCalcMissing: false,
  }
}

function layers(rows: string[], colors: number[], textColor?: number) {
  const f = font([rows], colors, textColor)
  return colorLayers(f, f.color, 0).map(({ index, ink, whole }) => [index, ...rows.map((row, y) =>
    Array.from(row, (_, x) => getBit(ink, y * bpr(row.length), x) ? '#' : '.').join('')), whole])
}

describe('color layers', () => {
  it('continues each opaque color beneath the later colors it touches', () => {
    expect(layers(['112', '132'], [RED, GREEN, 0xffffffff])).toEqual([
      [1, '###', '###', true], [2, '..#', '.##', false], [3, '...', '.#.', false],
    ])
  })

  it('leaves separate shapes alone, including those that only meet at a corner', () => {
    expect(layers(['1.2', '1.2'], [RED, GREEN])).toEqual([
      [1, '#..', '#..', false], [2, '..#', '..#', false],
    ])
    expect(layers(['1.', '.2'], [RED, GREEN])[0]).toEqual([1, '#.', '..', false])
  })

  it('cuts translucent colors out exactly', () => {
    expect(layers(['131', '222'], [RED, GREEN, GLASS])).toEqual([
      [1, '#.#', '###', false], [2, '...', '###', false], [3, '.#.', '...', false],
    ])
  })

  it('puts the text color at the bottom and needs no layers for text color alone', () => {
    expect(layers(['12'], [RED, GREEN], 2)).toEqual([[2, '##', true], [1, '#.', false]])
    expect(layers(['11'], [RED], 1)).toEqual([])
    expect(layers(['..'], [RED])).toEqual([])
  })

  it('cuts out a translucent shade of the text color, even alone', () => {
    expect(layers(['12'], [RED, 0x80], 2)).toEqual([[1, '#.', false], [2, '.#', false]])
    expect(layers(['1.'], [0x80], 1)).toEqual([[1, '#.', false]])
  })

  it('does not lay one text color beneath another, as the text may be translucent', () => {
    const f = font([['123']], [0xff, 0x112233ff, RED], 1)
    f.color.palette[2].text = true
    expect(colorLayers(f, f.color, 0).map(l => [l.index, l.ink[0]])).toEqual([[1, 0x80], [2, 0x60], [3, 0x20]])
  })
})

function table(bytes: Uint8Array, tag: string): DataView | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let i = 0; i < view.getUint16(4); i++) {
    const at = 12 + i * 16
    if (String.fromCharCode(...bytes.subarray(at, at + 4)) === tag)
      return new DataView(bytes.buffer, bytes.byteOffset + view.getUint32(at + 8), view.getUint32(at + 12))
  }
  return null
}

describe('fonts with several palettes', () => {
  /** Red and green, or blue and a translucent red. The second palette is in use. */
  function several(flags = {}) {
    const f = font([['12', '12']], [RED, GREEN])
    f.color = withPalettes(f.color.pixels, [{ colors: f.color.palette },
      { colors: [{ rgba: 0 }, { rgba: 0x0000ffff }, { rgba: 0xff000080 }], ...flags }], 1)
    return f
  }

  it('only lays a color beneath others that are opaque in every palette', () => {
    const f = several()
    const stacked = (color: FontColor) => colorLayers(f, color, 0).map(l => [l.index, l.ink[0]])
    expect(stacked(f.color)).toEqual([[1, 0x80], [2, 0x40]])
    expect(stacked({ ...f.color, at: 0, palette: f.color.sets![0].colors })).toEqual([[1, 0x80], [2, 0x40]])
    expect(stacked({ pixels: f.color.pixels, palette: f.color.sets![0].colors })).toEqual([[1, 0xc0], [2, 0x40]])
  })

  it('writes them all in CPAL, starting with the default', async () => {
    const cpal = table(await saveFontFileAsync('ttf', several()) as Uint8Array, 'CPAL')!
    // Version, entries, palettes and colors, then where each palette starts
    expect([0, 2, 4, 6, 12, 14].map(at => cpal.getUint16(at))).toEqual([0, 2, 2, 4, 0, 2])
    const colors = cpal.getUint32(8)
    expect(cpal.byteLength).toBeGreaterThanOrEqual(colors + 16)
    expect([0, 1, 2, 3].map(i => cpal.getUint32(colors + i * 4))).toEqual([0x0000ffff, 0x00ff00ff, 0xff0000ff, 0x0000ff80])
  })

  it('marks palettes for light and dark backgrounds with version 1', async () => {
    const cpal = table(await saveFontFileAsync('cff', several({ dark: true })) as Uint8Array, 'CPAL')!
    expect([cpal.getUint16(0), cpal.getUint32(20), cpal.getUint32(24)]).toEqual([1, 0, 0])
    const types = cpal.getUint32(16)
    expect([cpal.getUint32(types), cpal.getUint32(types + 4)]).toEqual([0, 2])
    expect(cpal.getUint32(cpal.getUint32(8))).toBe(0x0000ffff)
  })

  it('draws SVG in the default palette', async () => {
    const svg = new TextDecoder().decode(await saveFontFileAsync('otsvg', several()) as Uint8Array)
    expect(svg).toContain('<path fill="#ff0000" d')
    expect(svg).toContain('<path fill="#00ff00" d')
    expect(svg).not.toContain('fill="#0000ff"')
  })

  it('counts as saved only in formats that keep every palette', () => {
    const { color } = several()
    for (const format of ['ttf', 'cff', 'cff2', 'woff', 'otsvg', 'ufo', 'glyphs']) expect(keepsColor(format, color), format).toBe(true)
    for (const format of ['bmfont', 'amiga', 'bdf', 'gb', 'ch8']) expect(keepsColor(format, color), format).toBe(false)
  })

  it('writes them all in editable sources', async () => {
    expect(await saveFontFileAsync('glyphs', several())).toContain(
      'value = (((255,0,0,255), (0,255,0,255)),\n((0,0,255,255), (255,0,0,128)));')
    const ufo = new TextDecoder().decode(await saveFontFileAsync('ufo', several()) as Uint8Array).replace(/\n/g, '')
    const real = (...channels: number[]) => '<array>' + channels.map(c => `<real>${c}</real>`).join('') + '</array>'
    expect(ufo).toContain(`colorPalettes</key><array><array>${real(1, 0, 0, 1)}${real(0, 1, 0, 1)}</array>` +
      `<array>${real(0, 0, 1, 1)}${real(1, 0, 0, 0.50196)}</array></array>`)
  })
})

describe('color outline export', () => {
  const colored = () => font([['11', '12'], ['33', '33'], ['..', '..'], ['13', '13']], [RED, GREEN, 0x112233ff], 3)

  it.each(['ttf', 'cff', 'cff2'])('stacks glyphs in COLR and CPAL for %s', async format => {
    const bytes = await saveFontFileAsync(format, colored()) as Uint8Array
    const cpal = table(bytes, 'CPAL')!
    expect([0, 2, 4, 6].map(at => cpal.getUint16(at))).toEqual([0, 3, 1, 3])
    // Blue, green, red, alpha
    expect([14, 18, 22].map(at => cpal.getUint32(at))).toEqual([0x0000ffff, 0x00ff00ff, 0x332211ff])

    const colr = table(bytes, 'COLR')!
    const words = (at: number, n: number) => Array.from({ length: n }, (_, i) => colr.getUint16(at + i * 2))
    expect(words(0, 2)).toEqual([0, 2])
    expect(colr.getUint16(12)).toBe(4)
    // Glyph 1 (A) and glyph 4 (D). B follows the text color and C is empty.
    expect(words(colr.getUint32(4), 6)).toEqual([1, 0, 2, 4, 2, 2])
    // A's first layer is A itself. 0xFFFF is the text color.
    expect(words(colr.getUint32(8), 8)).toEqual([1, 0, 5, 1, 4, 0xffff, 6, 0])
    expect(table(bytes, 'maxp')!.getUint16(4)).toBe(7)
    const hmtx = table(bytes, 'hmtx')!
    expect(hmtx.getUint16(5 * 4)).toBe(hmtx.getUint16(4))
  })

  it('adds the same layers as SVG drawings for Adobe apps', async () => {
    const glass = font([['11', '12'], ['33', '33'], ['..', '..'], ['14', '1.']], [RED, GREEN, 0x112233ff, GLASS], 3)
    const bytes = await saveFontFileAsync('otsvg', glass) as Uint8Array
    expect(String.fromCharCode(...bytes.subarray(0, 4))).toBe('OTTO')
    const svg = table(bytes, 'SVG ')!
    expect([svg.getUint16(0), svg.getUint32(2), svg.getUint32(6), svg.getUint16(10)]).toEqual([0, 10, 0, 2])
    const documents = [0, 1].map(i => {
      const at = 12 + i * 12
      expect(svg.getUint16(at + 2)).toBe(svg.getUint16(at))
      const start = svg.byteOffset + 10 + svg.getUint32(at + 4)
      return [svg.getUint16(at), new TextDecoder().decode(new Uint8Array(svg.buffer, start, svg.getUint32(at + 8)))]
    })
    const open = '<svg xmlns="http://www.w3.org/2000/svg">'
    // Pixels are 100 units and the baseline is below the second row. The B
    // follows the text color throughout, so its plain outline is enough.
    expect(documents).toEqual([
      [1, open + '<g id="glyph1"><path fill="#ff0000" d="M0 -200h200v200h-200z"/>' +
        '<path fill="#00ff00" d="M100 -100h100v100h-100z"/></g></svg>'],
      [4, open + '<g id="glyph4"><path fill="#ff0000" d="M0 -200h100v200h-100z"/>' +
        '<path fill="#0000ff" fill-opacity="0.502" d="M100 -200h100v100h-100z"/></g></svg>'],
    ])
    expect(table(bytes, 'COLR')).not.toBeNull()

    const text = font([['31', '33']], [RED, GREEN, GREEN], 3)
    expect(new TextDecoder().decode(await saveFontFileAsync('otsvg', text) as Uint8Array))
      .toContain('<g id="glyph1" fill="currentColor"><path fill="context-fill" d="M0 -200h200v200h-200z"/><path fill="#ff0000"')
  })

  it('adds version 1 records for glyphs with translucent text color', async () => {
    // Glyph 1 is half text color, half solid. Glyph 2 only has fixed colors.
    const smooth = font([['12', '12'], ['31', '31']], [0xff, 0x80, RED], 1)
    smooth.color.palette[2].text = true
    smooth.color.pixels.set([3, 3, 3, 3], 4)
    const bytes = await saveFontFileAsync('ttf', smooth) as Uint8Array
    const colr = table(bytes, 'COLR')!
    const [version, count] = [colr.getUint16(0), colr.getUint16(2)]
    expect([version, count, colr.getUint32(4)]).toEqual([1, 2, 34])
    // Version 0's records remain, with the shade in its own color
    const old = colr.getUint32(8)
    const first = Array.from({ length: 2 }, (_, i) => [colr.getUint16(old + i * 4), colr.getUint16(old + i * 4 + 2)])
    expect(first.map(l => l[1])).toEqual([0xffff, 1])

    const list = colr.getUint32(14), layerList = colr.getUint32(18)
    expect([22, 26, 30].map(at => colr.getUint32(at))).toEqual([0, 0, 0])
    expect([colr.getUint32(list), colr.getUint16(list + 4)]).toEqual([1, 1])
    const stack = list + colr.getUint32(list + 6)
    expect([colr.getUint8(stack), colr.getUint8(stack + 1), colr.getUint32(stack + 2)]).toEqual([1, 2, 0])
    expect(colr.getUint32(layerList)).toBe(2)
    const paints = [0, 1].map(i => {
      const at = layerList + colr.getUint32(layerList + 4 + i * 4)
      const fill = at + (colr.getUint32(at) & 0xffffff)
      expect([colr.getUint8(at), colr.getUint8(fill)]).toEqual([10, 2])
      return [colr.getUint16(at + 4), colr.getUint16(fill + 1), colr.getUint16(fill + 3)]
    })
    expect(paints).toEqual([[first[0][0], 0xffff, 0x4000], [first[1][0], 0xffff, 8224]])

    const svg = new TextDecoder().decode(await saveFontFileAsync('otsvg', smooth) as Uint8Array)
    expect(svg).toContain('<g id="glyph1" fill="currentColor"><path fill="context-fill" d="M0 -200h100v200h-100z"/>' +
      '<path fill="context-fill" opacity="0.502" d="M100 -200h100v200h-100z"/></g>')
  })

  it('leaves SVG drawings out of every other outline and out of mono fonts', async () => {
    const { color: _, ...mono } = colored()
    for (const format of ['ttf', 'cff', 'cff2']) expect(table(await saveFontFileAsync(format, colored()) as Uint8Array, 'SVG ')).toBeNull()
    expect(await saveFontFileAsync('otsvg', mono)).toEqual(await saveFontFileAsync('cff', mono))
  })

  it('writes plain fonts for mono, text color alone and variable outlines', async () => {
    const { color: _, ...mono } = colored()
    const text = font([['11', '1.']], [RED], 1)
    for (const [format, data] of [['ttf', mono], ['ttf', text], ['variablettf', colored()], ['variablecff2', colored()]] as const)
      expect(table(await saveFontFileAsync(format, data) as Uint8Array, 'COLR')).toBeNull()
    expect(await saveFontFileAsync('variablettf', colored())).toEqual(await saveFontFileAsync('variablettf', mono))
  })

  it('does not add layer glyphs to editable sources', () => {
    expect(buildEditableOutlines(colored()).glyphs).toHaveLength(5)
  })
})
