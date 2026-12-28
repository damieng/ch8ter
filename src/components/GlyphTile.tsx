import { Button } from './Controls'
import { useRef, useEffect } from 'preact/hooks'
import { type FontInstance, charLabel, glyphAdvance } from '../store'
import { checkerPattern } from '../checkerboard'
import { drawGlyphToCtx } from '../drawGlyph'
import { bpr, glyphByteSize } from '../bitUtils'

interface Props {
  font: FontInstance
  index: number
  size: number
  selected?: boolean
  active?: boolean
  muted?: boolean
  onClick?: (e: MouseEvent) => void
}

export function GlyphTile({ font, index, size, selected, active, muted, onClick }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  const w = font.glyphWidth.value
  const h = font.glyphHeight.value
  const rowBytes = bpr(w)
  const bpg = glyphByteSize(w, h)
  const canvasW = Math.round(size * w / Math.max(w, h))
  const canvasH = Math.round(size * h / Math.max(w, h))

  const advance = font.spacing.value === 'proportional' ? glyphAdvance(font, index) : null

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')!
    const data = font.fontData.value
    const offset = index * bpg
    const scaleX = canvasW / w
    const scaleY = canvasH / h

    ctx.clearRect(0, 0, canvasW, canvasH)

    const color = font.color.value
    ctx.fillStyle = color ? checkerPattern(ctx, 4) : '#e2e8f0'
    ctx.fillRect(0, 0, canvasW, canvasH)

    ctx.fillStyle = '#1e293b'
    drawGlyphToCtx(ctx, data, offset, w, h, rowBytes, 0, 0, scaleX, scaleY, color)

    // Baseline indicator
    const bl = font.baseline.value
    if (bl > 0 && bl < h) {
      const lineY = Math.round(bl * scaleY)
      ctx.fillStyle = '#ef4444'
      ctx.fillRect(0, lineY, canvasW, Math.max(1, Math.round(scaleY / 4)))
    }

    // Advance width indicator, kept inside the tile when the advance reaches or passes the cell edge
    if (advance != null) {
      const lineW = Math.max(1, Math.round(scaleX / 4))
      const lineX = Math.max(0, Math.min(Math.round(advance * scaleX), canvasW - lineW))
      ctx.fillStyle = '#22c55e'
      ctx.fillRect(lineX, 0, lineW, canvasH)
    }
  }, [font.fontData.value, font.color.value, font.baseline.value, advance, index, size, w, h])

  const charCode = font.startChar.value + index
  const label = charLabel(charCode, font.charset.value)

  return (
    <Button intent="tile" pressed={selected} aria-current={active || undefined} tabIndex={active ? 0 : -1}
      onClick={onClick}
      label={`${charCode} (0x${charCode.toString(16).toUpperCase()})${label ? ' ' + label : ''}`}
    >
      <canvas ref={canvasRef} width={canvasW} height={canvasH} class="block" />
      <span
        class="leading-tight text-center overflow-hidden" data-muted={muted || undefined}
        style={{ maxWidth: canvasW + 4, fontSize: `min(0.875rem, ${canvasW + 4}px / ${label.length * 0.65})` }}
      >
        {label}
      </span>
    </Button>
  )
}
