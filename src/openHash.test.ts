import { describe, it, expect } from 'vitest'
import { parseOpenHash } from './openHash'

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
