// Write CPI (Code Page Information) font files.
//
// Classic FONT variant with one entry per device and code page.
// CPI screen fonts are indexed from character code 0, so a font that starts
// higher is padded with blank glyphs and each glyph lands on its character code.

import type { FontWriteData } from '../fontSave'
import { bpr } from '../bitUtils'

export function writeCpi(font: FontWriteData): Uint8Array {
  const cp = /^cp(\d{3,4})$/.exec(font.detectedCharset ?? '')
  return writeCpiCollection([{ ...font, codepage: cp ? Number(cp[1]) : 437, deviceName: 'EGA' }])
}

function screenFont({ fontData, glyphWidth, glyphHeight, startChar, glyphCount }: FontWriteData) {
  if (glyphCount < 1 || glyphCount > 256) {
    throw new Error(`CPI fonts hold 1..256 characters (got ${glyphCount})`)
  }
  if (glyphHeight < 1 || glyphHeight > 255 || glyphWidth < 1 || glyphWidth > 255) {
    throw new Error(`CPI cell dimensions must fit in a byte (got ${glyphWidth}x${glyphHeight})`)
  }

  const lastCode = startChar + glyphCount - 1
  if (startChar < 0 || lastCode > 255) {
    throw new Error(`CPI fonts hold character codes 0..255 (got ${startChar}..${lastCode})`)
  }
  const numChars = lastCode + 1 // codes 0..lastCode, the ones below startChar left blank

  const bytesPerRow = bpr(glyphWidth)
  const bytesPerGlyph = glyphHeight * bytesPerRow
  const bitmapSize = numChars * bytesPerGlyph

  if (bitmapSize + 6 > 65535) throw new Error('CPI screen font exceeds 64K')
  const bytes = new Uint8Array(bitmapSize + 6)
  bytes[0] = glyphHeight
  bytes[1] = glyphWidth
  new DataView(bytes.buffer).setUint16(4, numChars, true)
  bytes.set(fontData.subarray(0, glyphCount * bytesPerGlyph), 6 + startChar * bytesPerGlyph)
  return bytes
}

type CpiFont = FontWriteData & { codepage: number; deviceName: string }
type Page = { codepage: number; device: string; strikes: Uint8Array[]; size: number }

export function writeCpiCollection(fonts: CpiFont[], notice = 'Created with Ch8ter'): Uint8Array {
  const pages = new Map<string, Page>()
  for (const font of fonts) {
    const codepage = font.codepage || 437
    const device = (font.deviceName || 'EGA').slice(0, 8).padEnd(8)
    const key = codepage + ':' + device
    const page: Page = pages.get(key) ?? { codepage, device, strikes: [], size: 0 }
    const strike = screenFont(font)
    page.strikes.push(strike)
    page.size += strike.length
    if (page.size > 65535) throw new Error('CPI code page ' + codepage + ' exceeds 64K')
    pages.set(key, page)
  }
  if (!pages.size || pages.size > 65535) throw new Error('Invalid CPI code page count')
  const encoder = new TextEncoder()
  const copyright = encoder.encode('\r\n' + notice + '\x1A')
  const end = [...pages.values()].reduce((n, page) => n + 28 + 6 + page.size, 25)
  const out = new Uint8Array(end + copyright.length)
  const view = new DataView(out.buffer)
  out[0] = 0xff
  out.set(encoder.encode('FONT   '), 1)
  view.setUint16(16, 1, true)
  out[18] = 1
  view.setUint32(19, 23, true)
  view.setUint16(23, pages.size, true)
  let p = 25
  for (const page of pages.values()) {
    // CodePageEntryHeader with absolute offsets to the next page and its font data.
    const next = p + 28 + 6 + page.size
    view.setUint16(p, 28, true)
    if (next < end) view.setUint32(p + 2, next, true)
    view.setUint16(p + 6, 1, true) // screen
    out.set(encoder.encode(page.device.replace(/[^ -~]/g, '?')), p + 8)
    view.setUint16(p + 16, page.codepage, true)
    view.setUint32(p + 24, p + 28, true)
    p += 28
    view.setUint16(p, 1, true)
    view.setUint16(p + 2, page.strikes.length, true)
    view.setUint16(p + 4, page.size, true)
    p += 6
    for (const strike of page.strikes) {
      out.set(strike, p)
      p += strike.length
    }
  }
  out.set(copyright, p)
  return out
}
