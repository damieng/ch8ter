// Draws the glyph sheet for PNG export as palette indices, so that color fonts
// keep their exact colors and palette order.

import { bpr, getBit } from './bitUtils'
import type { FontConversionData } from './fontLoad'
import { inkIndex, rgbaFromHex } from './fontColor'
import type { IndexedImage } from './pngEncode'
import { type ExportSettings, exportGlyphPosition, exportLayout } from './pngExportLayout'

type SheetFont = Pick<FontConversionData, 'fontData' | 'color' | 'glyphWidth' | 'glyphHeight' | 'glyphCount'>

/** `top` drawn over an opaque background. */
function over(top: number, background: number): number {
  const a = top & 255
  const mix = (shift: number) => Math.round((((top >>> shift) & 255) * a + ((background >>> shift) & 255) * (255 - a)) / 255)
  return (mix(24) * 0x1000000 + (mix(16) << 16 | mix(8) << 8 | 255)) >>> 0
}

/**
 * The background is entry 0 and the font's palette follows in order. A mono
 * font, and ink that follows the text color, is drawn in the foreground color.
 */
export function renderSheet(font: SheetFont, settings: ExportSettings): IndexedImage {
  const { fontData, color, glyphWidth: gw, glyphHeight: gh, glyphCount } = font
  const { scale, gapX, gapY, borderX, borderY, bg, bgTransparent, divisionColor, borderColor } = settings
  const layout = exportLayout(glyphCount, gw, gh, settings)
  const { cols, rows, cellW, cellH, imgW, imgH } = layout

  const foreground = rgbaFromHex(settings.fg)
  const background = bgTransparent ? 0 : rgbaFromHex(bg)
  const inks = color
    ? color.palette.slice(1).map((c, i) => i + 1 === color.textColor ? foreground : c.rgba)
    : [foreground]
  const palette = [background, ...inks.map(rgba => bgTransparent ? rgba : over(rgba, background))]
  const pixels = new Uint16Array(imgW * imgH)

  function fill(x: number, y: number, w: number, h: number, index: number) {
    for (let row = Math.max(0, y); row < Math.min(imgH, y + h); row++)
      pixels.fill(index, row * imgW + Math.max(0, x), row * imgW + Math.min(imgW, x + w))
  }

  if ((borderX > 0 || borderY > 0) && borderColor !== bg) {
    const index = palette.push(rgbaFromHex(borderColor)) - 1
    fill(0, 0, imgW, borderY, index)
    fill(0, imgH - borderY, imgW, borderY, index)
    fill(0, 0, borderX, imgH, index)
    fill(imgW - borderX, 0, borderX, imgH, index)
  }
  if ((gapX > 0 || gapY > 0) && divisionColor !== bg) {
    const index = palette.push(rgbaFromHex(divisionColor)) - 1
    for (let col = 1; col < cols; col++) fill(borderX + col * cellW - gapX, borderY, gapX, rows * cellH - gapY, index)
    for (let row = 1; row < rows; row++) fill(borderX, borderY + row * cellH - gapY, cols * cellW - gapX, gapY, index)
  }

  const stride = bpr(gw)
  for (let g = 0; g < glyphCount; g++) {
    const { x: ox, y: oy } = exportGlyphPosition(layout, g, settings)
    for (let y = 0; y < gh; y++) {
      for (let x = 0; x < gw; x++) {
        if (!getBit(fontData, (g * gh + y) * stride, x)) continue
        fill(ox + x * scale, oy + y * scale, scale, scale, color ? inkIndex(color, (g * gh + y) * gw + x) : 1)
      }
    }
  }
  return { width: imgW, height: imgH, pixels, palette }
}
