import { useEffect, useRef } from 'preact/hooks'
import { bpr } from '../bitUtils'
import { drawGlyphToCtx } from '../drawGlyph'
import type { LinkFontPreview } from '../openHash'

const COLUMNS = 16
const MAX_WIDTH = 512
const MAX_HEIGHT = 320

/** Every glyph of a font not yet added to the workspace, scaled to fit a dialog. */
export function GlyphSheet({ font }: { font: LinkFontPreview }) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const { fontData, glyphWidth: w, glyphHeight: h } = font
    const rowBytes = bpr(w)
    const bytesPerGlyph = rowBytes * h
    const count = Math.min(font.glyphCount, Math.floor(fontData.length / bytesPerGlyph))
    const cols = Math.min(COLUMNS, Math.max(1, count))
    const rows = Math.ceil(count / cols)
    const scale = Math.max(1, Math.min(
      3,
      Math.floor(MAX_WIDTH / (cols * (w + 1))),
      Math.floor(MAX_HEIGHT / (Math.max(1, rows) * (h + 1))),
    ))
    canvas.width = cols * (w + 1) * scale
    canvas.height = Math.max(1, rows) * (h + 1) * scale
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = getComputedStyle(canvas).color
    for (let i = 0; i < count; i++) {
      const x = (i % cols) * (w + 1) * scale
      const y = Math.floor(i / cols) * (h + 1) * scale
      drawGlyphToCtx(ctx, fontData, i * bytesPerGlyph, w, h, rowBytes, x, y, scale, scale)
    }
  }, [font])

  return <canvas ref={ref} class="block max-w-full" style={{ imageRendering: 'pixelated' }} />
}
