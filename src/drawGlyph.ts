import { getBit } from './bitUtils'
import { type FontColor, inkIndex, paletteStyles } from './fontColor'

/**
 * Draw a single glyph bitmap to a canvas context.
 * Assumes ctx.fillStyle is already set to the desired foreground color. With
 * `color` (whose pixels must belong to `data`), only ink in the palette's text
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
  const styles = color && paletteStyles(color)
  const firstPixel = color ? offset / (height * bytesPerRow) * width * height : 0
  let current: string | null = null
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      if (getBit(data, offset + row * bytesPerRow, col)) {
        if (color && styles) {
          const style = styles[inkIndex(color, firstPixel + row * width + col)]
          if (style !== current) {
            ctx.fillStyle = style ?? foreground
            current = style
          }
        }
        ctx.fillRect(x + col * scaleX, y + row * scaleY, scaleX, scaleY)
      }
    }
  }
  if (current !== null) ctx.fillStyle = foreground
}
