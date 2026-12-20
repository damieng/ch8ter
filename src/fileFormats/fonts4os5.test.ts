import { describe, expect, it } from 'vitest'
import { loadFontFile, loadPrcFonts } from '../fontLoad'
import { describeOpenedFile } from '../openFile'
import { containerFromStored, toStoredContainers } from '../persistence'
import { saveContainerFile } from '../containerSave'
import { saveFontFile } from '../fontSave'
import { openContainerFont } from '../panes/ContainerPane'
import { fontToConversionData, removeFont } from '../store'
import { writeFonts4OS5 } from './fonts4os5Writer'

// Independent fixture with two styles, two distinct rasters per style, and
// an unrelated resource. Both the style and density entries are out of order.
function fixture(first = 65) {
  const bytes = new Uint8Array(276)
  const db = new DataView(bytes.buffer)
  const text = (at: number, s: string) => bytes.set(new TextEncoder().encode(s), at)
  text(0, 'Demo')
  db.setUint16(32, 1)
  text(60, 'FontFOS5')
  db.setUint16(76, 3)
  text(78, 'afnx')
  db.setUint16(82, 32001)
  db.setUint32(84, 192)
  text(88, 'GrFf')
  db.setUint32(94, 274)
  text(98, 'afnx')
  db.setUint16(102, 32000)
  db.setUint32(104, 110)
  for (const base of [110, 192]) {
    const v = new DataView(bytes.buffer, base)
    const words = [0x9200, first, first + 1, 4, 0, 0, 3, 2, 20, 1, 1, 0, 1, 1, 2]
    words.forEach((word, i) => v.setUint16(i * 2, word, true))
    v.setUint16(32, 144, true)
    v.setUint32(36, 66, true)
    v.setUint16(40, 72, true)
    v.setUint32(44, 62, true)
    bytes.set([0, 0, 3, 0, 5, 0, 5, 0, 0, 4, 0, 2, 0, 0], base + 48)
    bytes.set([0xa8, 0, 0xd0, 0], base + 62)
    bytes.set([0x84, 0x40, 0, 0, 0x78, 0, 0, 0, 0, 0, 0, 0, 0x30, 0x80, 0, 0], base + 66)
  }
  return bytes.buffer
}

describe('Palm OS Fonts4OS5', () => {
  it('lists both styles and densities in the editor and selects them in the same order in the CLI', () => {
    const buf = fixture()
    const opened = describeOpenedFile('Demo.PRC', buf)
    expect(opened.kind).toBe('container')
    if (opened.kind !== 'container') return
    expect(opened.descriptor.fonts.map(f => f.label)).toEqual([
      'Standard (72 dpi)', 'Standard (144 dpi)', 'Bold (72 dpi)', 'Bold (144 dpi)',
    ])
    expect(opened.descriptor.fonts[3]).toMatchObject({ charsetKey: 'palmos', spacingMode: 'proportional' })
    const low = loadFontFile('demo.prc', buf)
    expect(low).toMatchObject({ fontName: 'Demo', startChar: 65, glyphWidth: 3, glyphHeight: 2, baseline: 0 })
    expect([...low.fontData]).toEqual([0xa0, 0xc0, 0x40, 0x80])
    const high = loadFontFile('demo.prc', buf, { prcFont: 4 })
    expect(high).toMatchObject({ glyphWidth: 6, glyphHeight: 4, baseline: 1, meta: { weight: 'Bold' } })
    expect([...high.fontData]).toEqual([0x84, 0x78, 0, 0x30, 0x10, 0, 0, 0x20])
    expect(high.glyphMeta?.[0]?.dwidth).toEqual([8, 0])
    expect(() => loadFontFile('demo.prc', buf, { prcFont: 5 })).toThrow(/1 to 4/)
    expect(() => loadFontFile('demo.pdb', buf, { prcFont: 1 })).toThrow(/requires/)
  })

  it('saves a 144 dpi selection from the container without changing its recorded baseline', () => {
    const buf = fixture(72) // H and I are used for baseline detection.
    // Ink ends on row 1, so a detected baseline of 2 would give an odd ascent.
    new Uint8Array(buf).fill(0, 110 + 66 + 8, 110 + 66 + 16)
    const opened = describeOpenedFile('Demo.PRC', buf)
    if (opened.kind !== 'container') throw new Error('Expected a font container')
    const container = { ...opened.descriptor, id: 'demo' }
    const selected = container.fonts[1]
    const font = openContainerFont(container, selected)
    try {
      const bytes = saveFontFile('prc', fontToConversionData(font)) as Uint8Array
      const saved = loadPrcFonts(bytes.buffer as ArrayBuffer)
      expect(saved).toHaveLength(1)
      expect(saved[0]).toMatchObject({ baseline: 1, meta: { xDpi: 144 }, glyphMeta: selected.glyphMeta })
      expect(saved[0].fontData).toEqual(selected.fontData)
    } finally {
      removeFont(font.id)
    }
  })

  it('preserves every resource and header byte when downloading an unchanged container, even after restore', () => {
    const buf = fixture()
    new Uint8Array(buf).set([0xab, 0xcd], 274) // GrFf payload
    const opened = describeOpenedFile('Demo.PRC', buf)
    if (opened.kind !== 'container') throw new Error('Expected a font container')
    const container = { ...opened.descriptor, id: 'demo' }
    const restored = containerFromStored(JSON.parse(JSON.stringify(toStoredContainers([container])))[0])
    for (const c of [container, restored]) {
      const bytes = saveContainerFile('prc', c)
      expect(bytes).toEqual(new Uint8Array(buf))
      bytes[274] = 0
      expect(saveContainerFile('prc', c)[274]).toBe(0xab)
    }
  })

  it('rebuilds changed PRC strikes without stale grayscale resources and supports older workspaces', () => {
    const opened = describeOpenedFile('Demo.PRC', fixture())
    if (opened.kind !== 'container') throw new Error('Expected a font container')
    const container = { ...opened.descriptor, id: 'demo' }
    container.fonts[0].fontData[0] ^= 0x80
    for (const originalPrc of [container.originalPrc, undefined]) {
      const bytes = saveContainerFile('prc', { ...container, originalPrc })
      expect(new DataView(bytes.buffer).getUint16(76)).toBe(2)
      const saved = describeOpenedFile('Demo.PRC', bytes.buffer as ArrayBuffer)
      if (saved.kind !== 'container') throw new Error('Expected a font container')
      expect(saved.descriptor.fonts).toEqual(container.fonts)
    }
  })

  it('writes only the selected style and density with a big-endian directory and a native header', () => {
    for (const f of loadPrcFonts(fixture())) {
      const data = writeFonts4OS5(f)
      const v = new DataView(data.buffer)
      expect(String.fromCharCode(...data.slice(60, 68))).toBe('FontFOS5')
      expect(v.getUint16(76)).toBe(1)
      expect(String.fromCharCode(...data.slice(78, 82))).toBe('afnx')
      expect(v.getUint16(82)).toBe(Number(f.meta?.properties.PALM_RESOURCE_ID))
      expect(v.getUint32(84)).toBe(90)
      expect(v.getUint16(90, true)).toBe(0x9200)
      expect(v.getUint16(122, true)).toBe(f.meta?.xDpi)
      expect(describeOpenedFile('saved.prc', data.buffer as ArrayBuffer)).toEqual({
        kind: 'font', descriptor: { name: 'saved.prc', result: f },
      })
    }
  })

  it('keeps new ink past the old span, blank advances, missing slots and non-byte-aligned cells', () => {
    const data = writeFonts4OS5({
      fontName: 'Wide', meta: null, glyphWidth: 11, glyphHeight: 1, baseline: 0, glyphCount: 4, startChar: 32,
      fontData: new Uint8Array([0, 0, 0, 0, 0x80, 0x20, 0x81, 0x60]),
      glyphMeta: [{ dwidth: [3, 0], bbx: [0, 1, 0, 0] }, null, { dwidth: [7, 0], bbx: [1, 1, -1, 0] }, null],
    })
    const f = loadFontFile('wide.prc', data.buffer as ArrayBuffer)
    expect([...f.fontData]).toEqual([0, 0, 0, 0, 0x80, 0x20, 0x81, 0x60])
    expect(f.glyphMeta?.map(g => g?.dwidth?.[0])).toEqual([3, undefined, 7, 11])
    expect(f.glyphMeta?.[2]?.bbx).toEqual([11, 1, -1, 0])
    expect(f.populated).toEqual(new Set([2, 3]))
  })

  it('rejects non-font PRCs, corrupt offsets and truncated rasters', () => {
    for (const [pos, value] of [[60, 0], [104, 255], [110 + 16, 0], [110 + 50, 20], [110 + 36, 68]]) {
      const buf = fixture()
      new Uint8Array(buf)[pos] = value
      expect(describeOpenedFile('broken.prc', buf).kind).toBe('error')
    }
    expect(() => loadPrcFonts(fixture().slice(0, 85))).toThrow(/directory/)
  })

  it('rejects unrepresentable output instead of truncating codes or rounding advances', () => {
    const f = loadFontFile('demo.prc', fixture(), { prcFont: 2 })
    expect(() => writeFonts4OS5({ ...f, startChar: 255 })).toThrow(/character codes/)
    expect(() => writeFonts4OS5({ ...f, glyphMeta: [{ dwidth: [3, 0] }, null] })).toThrow(/even/)
  })
})
