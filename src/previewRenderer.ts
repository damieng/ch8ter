// Canvas rendering for the bitmap font text preview.

import type { FontInstance } from './store'
import { glyphAdvance } from './store'
import { isFixedWidth } from './unicodeRanges'
import { glyphCodeForChar } from './charsets'
import { drawGlyphToCtx } from './drawGlyph'
import { bpr, glyphByteSize } from './bitUtils'

export interface RenderOptions {
  canvas: HTMLCanvasElement
  font: FontInstance
  lines: string[]
  attrs: number[][]
  scale: number
  cols: number
  fg: string
  bg: string
  cursorPos: { row: number; col: number } | null
  showCursor: boolean
  selected: Set<string>
  proportional: boolean
  lineHeight: number
}

/** How far a character of the (Unicode) preview text advances, in font pixels. */
export function charAdvance(font: FontInstance): (ch: string) => number {
  const gw = font.glyphWidth.value
  const bpg = glyphByteSize(gw, font.glyphHeight.value)
  const gc = bpg > 0 ? Math.floor(font.fontData.value.length / bpg) : 0
  const startChar = font.startChar.value
  const cs = font.charset.value
  return ch => {
    const gi = glyphCodeForChar(ch, cs) - startChar
    if (gi < 0 || gi >= gc) return gw
    const advance = glyphAdvance(font, gi)
    return advance > 0 && isFixedWidth(ch.codePointAt(0)!) ? gw : advance
  }
}

export function renderText({
  canvas, font, lines: rawLines, attrs, scale, cols, fg, bg,
  cursorPos, showCursor, selected, proportional, lineHeight,
}: RenderOptions) {
  const ctx = canvas.getContext('2d')!
  // One cell per code point, so an astral character (two UTF-16 units) is one cell
  const lines = rawLines.map(l => Array.from(l))
  const data = font.fontData.value
  const color = font.color.value
  const startChar = font.startChar.value
  const cs = font.charset.value
  const gw = font.glyphWidth.value
  const gh = font.glyphHeight.value
  const rowBytes = bpr(gw)
  const bpg = glyphByteSize(gw, gh)
  const gc = bpg > 0 ? Math.floor(data.length / bpg) : 0
  const cellW = gw * scale
  const rowH = lineHeight * scale
  const glyphYOff = Math.floor((lineHeight - gh) / 2) * scale

  const rowCount = Math.max(1, lines.length)

  function drawGlyph(glyphIdx: number, gx: number, rowY: number) {
    drawGlyphToCtx(ctx, data, glyphIdx * bpg, gw, gh, rowBytes, gx, rowY + glyphYOff, scale, scale, color)
  }


  if (!proportional) {
    const newW = cols * cellW
    const newH = rowCount * rowH
    if (canvas.width !== newW) canvas.width = newW
    if (canvas.height !== newH) canvas.height = newH

    ctx.fillStyle = bg
    ctx.fillRect(0, 0, canvas.width, canvas.height)

    for (let row = 0; row < lines.length; row++) {
      const line = lines[row]
      const rowAttrs = attrs[row] || []
      const oy = row * rowH
      for (let col = 0; col < line.length; col++) {
        const isSel = selected.has(`${row},${col}`)
        const inv = rowAttrs[col] === 1
        const cFg = inv ? bg : fg
        const cBg = inv ? fg : bg
        const ox = col * cellW

        if (inv) {
          ctx.fillStyle = cBg
          ctx.fillRect(ox, oy, cellW, rowH)
        }

        if (isSel) {
          ctx.fillStyle = cFg
          ctx.fillRect(ox, oy, cellW, rowH)
          ctx.fillStyle = cBg
        } else {
          ctx.fillStyle = cFg
        }

        const glyphIdx = glyphCodeForChar(line[col], cs) - startChar
        if (glyphIdx < 0 || glyphIdx >= gc) continue
        drawGlyph(glyphIdx, ox, oy)
      }
    }

    if (cursorPos && showCursor && selected.size === 0) {
      ctx.fillStyle = fg
      ctx.fillRect(cursorPos.col * cellW, cursorPos.row * rowH, scale, rowH)
    }
  } else {
    const advance = charAdvance(font)
    const charAdv = (ch: string) => advance(ch) * scale

    let maxLineWidth = 0
    for (const line of lines) {
      let w = 0
      for (let i = 0; i < line.length; i++) w += charAdv(line[i])
      if (w > maxLineWidth) maxLineWidth = w
    }

    const newW = Math.max(maxLineWidth, cols * cellW)
    const newH = rowCount * rowH
    if (canvas.width !== newW) canvas.width = newW
    if (canvas.height !== newH) canvas.height = newH

    ctx.fillStyle = bg
    ctx.fillRect(0, 0, canvas.width, canvas.height)

    for (let row = 0; row < lines.length; row++) {
      let xPos = 0
      const rowAttrs = attrs[row] || []
      const oy = row * rowH
      for (let col = 0; col < lines[row].length; col++) {
        const ch = lines[row][col]
        const glyphIdx = glyphCodeForChar(ch, cs) - startChar
        const isSel = selected.has(`${row},${col}`)
        const inv = rowAttrs[col] === 1
        const cFg = inv ? bg : fg
        const cBg = inv ? fg : bg
        const advance = charAdv(ch)

        if (inv) {
          ctx.fillStyle = cBg
          ctx.fillRect(xPos, oy, advance, rowH)
        }

        if (isSel) {
          ctx.fillStyle = cFg
          ctx.fillRect(xPos, oy, advance, rowH)
          ctx.fillStyle = cBg
        } else {
          ctx.fillStyle = cFg
        }

        if (glyphIdx >= 0 && glyphIdx < gc) {
          drawGlyph(glyphIdx, xPos, oy)
        }
        xPos += advance
      }

      if (cursorPos && showCursor && selected.size === 0 && cursorPos.row === row && cursorPos.col === lines[row].length) {
        ctx.fillStyle = fg
        ctx.fillRect(xPos, oy, scale, rowH)
      }
    }

    if (cursorPos && showCursor && selected.size === 0) {
      const row = cursorPos.row
      if (row < lines.length && cursorPos.col < lines[row].length) {
        let xPos = 0
        for (let col = 0; col < cursorPos.col; col++) {
          xPos += charAdv(lines[row][col])
        }
        ctx.fillStyle = fg
        ctx.fillRect(xPos, row * rowH, scale, rowH)
      }
    }
  }
}
