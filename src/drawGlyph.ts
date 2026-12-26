import { getBit } from './bitUtils'
import { type FontColor, inkIndex, paletteStyles } from './fontColor'

/** Set a canvas to draw one palette entry. `text` is the text color in any form a canvas takes. */
export function setInk(ctx: CanvasRenderingContext2D, color: FontColor, index: number,
  text: CanvasRenderingContext2D['fillStyle'], opacity = 1) {
  const style = paletteStyles(color)[index]
  ctx.fillStyle = style ?? text
  ctx.globalAlpha = style === null ? opacity * (color.palette[index].rgba & 255) / 255 : opacity
}

/**
 * Draw a single glyph bitmap to a canvas context.
 * Assumes ctx.fillStyle is already set to the desired foreground color. With
 * `color` (whose pixels must belong to `data`), only ink that follows the text
 * color is drawn in the foreground color.
 */
export function drawGlyphToCtx(
  ctx: CanvasRenderingContext2D,
  data: Uint8Array,
  offset: number,
  width: number,
  height: number,
  bytesPerRow: number,
  x: number,
  y: number,
  scaleX: number,
  scaleY: number,
  color: FontColor | null = null,
): void {
  const foreground = ctx.fillStyle
  const opacity = ctx.globalAlpha
  const firstPixel = color ? offset / (height * bytesPerRow) * width * height : 0
  let current = 0
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      if (getBit(data, offset + row * bytesPerRow, col)) {
        if (color) {
          const index = inkIndex(color, firstPixel + row * width + col)
          if (index !== current) setInk(ctx, color, current = index, foreground, opacity)
        }
        ctx.fillRect(x + col * scaleX, y + row * scaleY, scaleX, scaleY)
      }
    }
  }
  if (current) {
    ctx.fillStyle = foreground
    ctx.globalAlpha = opacity
  }
}
