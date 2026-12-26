import { describe, it, expect } from 'vitest'
import { buildFontFromPage, parseBmFont, readBmFont, type PixelSource } from './bmFontParser'
import { bmFontDescriptorText, packBmFontAtlas, renderAtlas } from './bmFontWriter'
import { decodePng } from '../pngDecode'
import { encodePng } from '../pngEncode'
import { createFont, fontToConversionData } from '../store'
import { containerFromStored, toStoredContainers } from '../persistence'

const RED = 0xff0000ff
const BLUE = 0x0000ffff
const WHITE = 0xffffffff

interface Char { id: number; x: number; width: number; chnl?: number }

function descriptor(chars: Char[], { smooth = 0, packed = 0, aa = 1 } = {}) {
  return parseBmFont([
    `info face="T" size=2 smooth=${smooth} aa=${aa}`,
    `common lineHeight=2 base=1 scaleW=8 scaleH=2 pages=1 packed=${packed}`,
    'page id=0 file="p.png"',
    ...chars.map(({ id, x, width, chnl = 15 }) =>
      `char id=${id} x=${x} y=0 width=${width} height=2 xoffset=0 yoffset=0 xadvance=3 page=0 chnl=${chnl}`),
  ].join('\n'))
}

/** An 8 by 2 page. */
function page(colors: number[], background = 0): PixelSource {
  const data = new Uint8ClampedArray(64)
  const view = new DataView(data.buffer)
  for (let i = 0; i < 16; i++) view.setUint32(i * 4, colors[i] ?? background)
  return { width: 8, height: 2, data }
}

const A: Char[] = [{ id: 65, x: 0, width: 3 }]
const B: Char[] = [...A, { id: 66, x: 3, width: 2 }]

describe('BMFont colors', () => {
  it('keeps the colors of a page, commonest first', () => {
    const font = buildFontFromPage(descriptor(B), 0, page([RED, BLUE, 0, BLUE, BLUE]))
    expect(font.color!.palette.map(c => c.rgba)).toEqual([0, BLUE, RED])
    expect(font.color!.textColor).toBeNull()
    expect(Array.from(font.color!.pixels)).toEqual([2, 1, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0])
    expect(Array.from(font.fontData)).toEqual([0xC0, 0, 0xC0, 0])
  })

  it('ignores colors outside the glyphs', () => {
    const image = page([WHITE, WHITE, 0, 0, 0, 0, RED, BLUE])
    expect(buildFontFromPage(descriptor(A), 0, image).color).toBeUndefined()
  })

  it('stays mono for one plain ink but keeps a single color', () => {
    const color = (ink: number, background = 0) => buildFontFromPage(descriptor(A), 0, page([ink], background)).color
    expect(color(WHITE)).toBeUndefined()
    expect(color(0xff, WHITE)).toBeUndefined()
    expect(color(RED)!.palette.map(c => c.rgba)).toEqual([0, RED])
  })

  it('takes smoothed edges for one ink only when the descriptor says so', () => {
    const image = page([WHITE, 0xffffff80, 0xffffff40])
    const on = [0xE0, 0]
    for (const smoothed of [{ smooth: 1 }, { aa: 4 }]) {
      const font = buildFontFromPage(descriptor(A, smoothed), 0, image)
      expect(font.color).toBeUndefined()
      expect(Array.from(font.fontData)).toEqual(on)
    }
    expect(buildFontFromPage(descriptor(A), 0, image).color!.palette.length).toBe(4)
    // An outline is a second ink even when smoothed
    expect(buildFontFromPage(descriptor(A, { smooth: 1 }), 0, page([WHITE, 0xff, 0x808080ff])).color).toBeDefined()
  })

  it('takes any transparency as the background, even when ink covers more', () => {
    const font = buildFontFromPage(descriptor([{ id: 65, x: 0, width: 8 }]), 0, page([...Array(14).fill(RED), BLUE]))
    expect(Array.from(font.fontData)).toEqual([0xFF, 0xFE])
    expect(font.color!.palette.map(c => c.rgba)).toEqual([0, RED, BLUE])
  })

  it('reads pages whose alpha channel was left empty', () => {
    const font = buildFontFromPage(descriptor(A), 0, page([0xff000000, 0x0000ff00]))
    expect(Array.from(font.fontData)).toEqual([0xC0, 0])
    expect(font.color!.palette.map(c => c.rgba)).toEqual([0, RED, BLUE])
  })

  it('reopens our own export pixel for pixel', async () => {
    const pixels = Uint8Array.of(1, 2, 3, 0, 0, 2, 3, 3, 0, 0, 1, 1)
    const ink = Uint8Array.of(0xE0, 0x20, 0xC0, 0x60)
    const palette = [0, 0x112233ff, 0x44556680, RED].map(rgba => ({ rgba }))
    const source = fontToConversionData(createFont(ink, 'T', 65, 3, 2, { color: { pixels, palette, textColor: null } }))
    const atlas = packBmFontAtlas(source)
    const image = await decodePng(await encodePng(renderAtlas(source, atlas), true))
    const text = new TextEncoder().encode(bmFontDescriptorText(source, atlas, 'p.png'))
    const font = buildFontFromPage(readBmFont(text.buffer as ArrayBuffer), 0, image!)
    expect(Array.from(font.fontData)).toEqual(Array.from(ink))
    const shown = (c: { pixels: Uint8Array; palette: { rgba: number }[] }) => Array.from(c.pixels, p => c.palette[p].rgba)
    expect(shown(font.color!)).toEqual(shown({ pixels, palette }))
  })

  it('survives being saved in a container', () => {
    const { color, fontData } = buildFontFromPage(descriptor(B), 0, page([RED, BLUE, 0, BLUE, BLUE]))
    const entry = { label: 'p', codepage: 1252, deviceName: '', deviceType: 1, startChar: 65, width: 3, height: 2, numChars: 2, fontData }
    const container = { id: 'c', fileName: 'f.fnt', format: 'AngelCode BMFont', meta: null, fonts: [{ ...entry, color }, entry] }
    const stored = JSON.parse(JSON.stringify(toStoredContainers([container])))
    const [first, second] = containerFromStored(stored[0]).fonts
    expect(first.color).toEqual(color)
    expect(second.color).toBeNull()
  })
})

describe('BMFont channels', () => {
  /** Four glyphs share one 3 by 2 area. */
  const shared: Char[] = [1, 2, 4, 8].map((chnl, i) => ({ id: 65 + i, x: 0, width: 3, chnl }))
  // Red, green, blue and alpha each have their own pixels, some where alpha is 0
  const image = page([0xff000000, 0x00ff0000, 0x0000ff00, 0, 0, 0, 0, 0, 0xffff00ff])
  const glyphs = [[0x20, 0x00], [0x40, 0x80], [0x80, 0x80], [0x00, 0x80]].flat()

  it('separates glyphs that share space', () => {
    for (const packed of [0, 1]) {
      const font = buildFontFromPage(descriptor(shared, { packed }), 0, image)
      expect(Array.from(font.fontData)).toEqual(glyphs)
      expect(font.color).toBeUndefined()
    }
  })

  it('ignores a channel that every glyph on an ordinary page has', () => {
    const plain = page([0xff, 0xff], WHITE)
    for (const chnl of [0, 1, 8]) {
      const font = buildFontFromPage(descriptor([{ id: 65, x: 0, width: 3, chnl }]), 0, plain)
      expect(Array.from(font.fontData)).toEqual([0xC0, 0])
    }
  })
})
