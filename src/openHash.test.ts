import { describe, it, expect } from 'vitest'
import { parseOpenHash, summarizeLinkOffer } from './openHash'
import { describeOpenedFile } from './openFile'

const bytes = (r: { buffer: ArrayBuffer }) => Array.from(new Uint8Array(r.buffer))

describe('parseOpenHash', () => {
  it('returns null for an empty or unrelated hash', () => {
    expect(parseOpenHash('')).toBeNull()
    expect(parseOpenHash('#')).toBeNull()
    expect(parseOpenHash('#foo=bar')).toBeNull()
  })

  it('decodes base64 data with its name', () => {
    const r = parseOpenHash('#name=My%20Font.ch8&data=AP8Q')
    expect(r?.kind).toBe('data')
    if (r?.kind !== 'data') return
    expect(r.name).toBe('My Font.ch8')
    expect(bytes(r)).toEqual([0x00, 0xff, 0x10])
  })

  it('accepts base64url without padding', () => {
    const r = parseOpenHash('#name=a.ch8&data=-_8')
    expect(r?.kind === 'data' && bytes(r)).toEqual([0xfb, 0xff])
  })

  it('defaults the name when it is missing', () => {
    const r = parseOpenHash('#data=AA')
    expect(r?.kind === 'data' && r.name).toBe('font.ch8')
  })

  it('rejects data that is not base64', () => {
    expect(parseOpenHash('#name=a.ch8&data=!!!')).toBeNull()
  })

  it('returns an http(s) url to fetch', () => {
    expect(parseOpenHash('#url=https%3A%2F%2Fexample.com%2Fa.ch8')).toEqual({ kind: 'url', url: 'https://example.com/a.ch8' })
  })

  it('ignores non-http urls', () => {
    expect(parseOpenHash('#url=javascript:alert(1)')).toBeNull()
    expect(parseOpenHash('#url=file:///etc/passwd')).toBeNull()
  })
})

describe('summarizeLinkOffer', () => {
  const ch8 = new Uint8Array(768).fill(0x18).buffer

  it('summarises a single .ch8 font for the preview', () => {
    const s = summarizeLinkOffer(describeOpenedFile('Test.ch8', ch8))
    expect(s?.heading).toBe('1 font')
    expect(s?.fonts).toHaveLength(1)
    expect(s?.fonts[0]).toMatchObject({ glyphWidth: 8, glyphHeight: 8, glyphCount: 96, startChar: 32 })
    expect(s?.fonts[0].fontData.length).toBe(768)
  })

  it('has nothing to confirm for errors or raw imports', () => {
    expect(summarizeLinkOffer({ kind: 'error', title: 't', message: 'm' })).toBeNull()
    expect(summarizeLinkOffer({ kind: 'raw', name: 'a.bin', buffer: new ArrayBuffer(8) })).toBeNull()
  })

  it('lists every font in a container', () => {
    const font = { label: 'A', codepage: 437, deviceName: '', deviceType: 1, startChar: 0, width: 8, height: 16, numChars: 256, fontData: new Uint8Array(4096) }
    const s = summarizeLinkOffer({ kind: 'container', descriptor: { fileName: 'x.cpi', format: 'CPI (FONT)', meta: null, fonts: [font, { ...font, label: 'B' }] } })
    expect(s?.heading).toBe('CPI (FONT) container with 2 fonts')
    expect(s?.fonts.map(f => f.label)).toEqual(['A', 'B'])
  })
})
