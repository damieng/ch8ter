import { describe, it, expect } from 'vitest'
import { createFont } from './fontModel'
import { fontToConversionData, resizeFont } from './fontOps'
import { loadFontFile } from './fontLoad'
import { saveFontFile } from './fontSave'
import { undo } from './undoHistory'

// An 8×8 cell with the baseline at 6. The line is one row taller above and two below on purpose
const BDF = `STARTFONT 2.1
FONT -misc-Line-medium-r-normal--8-80-75-75-c-80-iso10646-1
SIZE 8 75 75
FONTBOUNDINGBOX 8 8 0 -2
STARTPROPERTIES 3
FAMILY_NAME "Line"
FONT_ASCENT 7
FONT_DESCENT 4
ENDPROPERTIES
CHARS 1
STARTCHAR A
ENCODING 65
SWIDTH 500 0
DWIDTH 8 0
BBX 8 8 0 -2
BITMAP
${'FF\n'.repeat(8)}ENDCHAR
ENDFONT
`

function open() {
  const { fontData, startChar, glyphWidth, glyphHeight, meta, baseline } =
    loadFontFile('line.bdf', new TextEncoder().encode(BDF).buffer as ArrayBuffer)
  return createFont(fontData, 'line.bdf', startChar, glyphWidth, glyphHeight, { meta: meta!, baseline })
}

function lineHeight(font: ReturnType<typeof open>) {
  const text = saveFontFile('.bdf', fontToConversionData(font)) as string
  return ['FONT_ASCENT', 'FONT_DESCENT'].map(key => Number(new RegExp(`^${key} (-?\\d+)$`, 'm').exec(text)?.[1]))
}

describe('the line height of a saved BDF', () => {
  it('stays as it was in a font that has not moved', () => {
    expect(lineHeight(open())).toEqual([7, 4])
  })

  it('follows the baseline', () => {
    const font = open()
    font.baseline.value = 5
    expect(lineHeight(font)).toEqual([6, 5])
  })

  it('follows a new cell height, and its undo', () => {
    const font = open()
    resizeFont(font, 8, 11, 'left', 'bottom')
    expect(font.baseline.value).toBe(9)
    expect(lineHeight(font)).toEqual([10, 4])
    undo(font)
    expect(lineHeight(font)).toEqual([7, 4])
  })

  it('carries over to a copy with another cell, as Create Variant makes', () => {
    const source = open()
    const copy = createFont(new Uint8Array(10), 'copy.ch8', 65, 8, 10, { meta: structuredClone(source.meta.value)!, baseline: 7 })
    expect(lineHeight(copy)).toEqual([8, 5])
  })

  it('leaves out what the file did not record', () => {
    const font = createFont(new Uint8Array(8).fill(1), 'plain.ch8', 65, 8, 8, { meta: { properties: {} }, baseline: 7 })
    font.baseline.value = 5
    expect(fontToConversionData(font).meta!.properties).toEqual({})
    expect(lineHeight(font)).toEqual([5, 3])
  })
})
