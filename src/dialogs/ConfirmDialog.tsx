import { AlertTitle, DialogActions } from '../components/DialogHeader'
import { Button } from '../components/Controls'
import { useRef, useEffect, useMemo } from 'preact/hooks'
import { type FontInstance, bytesPerGlyph } from '../store'
import { checkerPattern } from '../checkerboard'
import { drawGlyphToCtx } from '../drawGlyph'
import { bpr, glyphByteSize } from '../bitUtils'
import { DialogOverlay } from '../components/DialogOverlay'

interface Props {
  font: FontInstance
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDialog({ font, onConfirm, onCancel }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  const changedCount = useMemo(() => {
    const data = font.fontData.value
    const saved = font.savedSnapshot.value
    const bpg = bytesPerGlyph(font)
    if (bpg === 0) return 0
    const gc = Math.floor(data.length / bpg)
    const colors = font.color.value?.pixels
    const savedColors = font.savedColor.value?.pixels
    const size = font.glyphWidth.value * font.glyphHeight.value
    let count = 0
    for (let g = 0; g < gc; g++) {
      const inkChanged = data.subarray(g * bpg, (g + 1) * bpg).some((b, i) => b !== saved[g * bpg + i])
      if (inkChanged || colors?.subarray(g * size, (g + 1) * size).some((c, i) => c !== (savedColors?.[g * size + i] ?? 0))) count++
    }
    return count
  }, [font.fontData.value, font.savedSnapshot.value, font.color.value, font.savedColor.value])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')!
    const data = font.fontData.value
    const gw = font.glyphWidth.value
    const gh = font.glyphHeight.value
    const start = font.startChar.value
    const rowBytes = bpr(gw)
    const bpg = glyphByteSize(gw, gh)
    const gc = bpg > 0 ? Math.floor(data.length / bpg) : 0

    const text = 'AaBbCc123'
    const scale = 2
    canvas.width = text.length * gw * scale
    canvas.height = gh * scale

    ctx.clearRect(0, 0, canvas.width, canvas.height)
    if (font.color.value) {
      ctx.fillStyle = checkerPattern(ctx, 4)
      ctx.fillRect(0, 0, canvas.width, canvas.height)
    }
    ctx.fillStyle = '#000000'

    for (let i = 0; i < text.length; i++) {
      const gi = text.charCodeAt(i) - start
      if (gi < 0 || gi >= gc) continue
      drawGlyphToCtx(ctx, data, gi * bpg, gw, gh, rowBytes, i * gw * scale, 0, scale, scale, font.color.value)
    }
  }, [font])

  return (
    <DialogOverlay onClose={onCancel} label="Discard changes">
      <div class="bg-white rounded-lg shadow-2xl border border-gray-300 p-5 flex flex-col gap-4 min-w-[300px] max-w-[400px]">
        <AlertTitle>Discard changes to {font.fileName.value}?</AlertTitle>
        <div class="flex justify-center p-2 bg-gray-100 rounded border border-gray-200">
          <canvas ref={canvasRef} style={{ imageRendering: 'pixelated' }} />
        </div>
        <p class="text-sm text-gray-700">
          {changedCount} {changedCount === 1 ? 'glyph has' : 'glyphs have'} been modified since last save.
        </p>
        <DialogActions plain>
          <Button onClick={onCancel}>Cancel</Button>
          <Button intent="danger" onClick={onConfirm}>Close without saving</Button>
        </DialogActions>
      </div>
    </DialogOverlay>
  )
}
