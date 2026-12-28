import { RangeField } from '../components/Fields'
import { Button } from '../components/Controls'
import { useState, useRef, useEffect } from 'preact/hooks'
import { type FontInstance } from '../store'
import { createObliqueVariant } from '../createVariants'
import { mapIndices, mapInk, shearMap } from '../glyphTransforms'
import { checkerPattern } from '../checkerboard'
import { drawGlyphToCtx } from '../drawGlyph'
import { DialogOverlay } from '../components/DialogOverlay'
import { DialogHeader, DialogActions } from '../components/DialogHeader'
import { bpr, glyphByteSize } from '../bitUtils'

const PREVIEW_GLYPHS = [
  // Show a mix: uppercase, lowercase, digits, symbols
  33, 35, 48, 50, 52, 65, 66, 67, 68, 69, 72, 75, 77, 82, 97, 98, 100, 103, 104, 107, 112, 113
]

function PreviewGrid({ font, angle }: { font: FontInstance; angle: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const start = font.startChar.value
  const gw = font.glyphWidth.value
  const gh = font.glyphHeight.value
  const rowBytes = bpr(gw)
  const bpg = glyphByteSize(gw, gh)
  const count = bpg > 0 ? Math.floor(font.fontData.value.length / bpg) : 0

  const indices = PREVIEW_GLYPHS
    .map(c => c - start)
    .filter(i => i >= 0 && i < count)
    .slice(0, 16)

  // Guard against an empty selection (font range excludes all preview
  // glyphs): Math.ceil(0/0) would otherwise produce NaN canvas dimensions.
  if (indices.length === 0) {
    return (
      <div class="flex items-center justify-center h-24 text-gray-400 text-sm">
        No preview glyphs in this font's range
      </div>
    )
  }

  const cols = Math.min(indices.length, 8)
  const rows = Math.ceil(indices.length / cols)
  const scale = 4
  const cellW = gw * scale
  const cellH = gh * scale
  const gap = 2
  const w = cols * (cellW + gap) - gap
  const h = rows * (cellH + gap) - gap

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#e2e8f0'
    ctx.fillRect(0, 0, w, h)

    indices.forEach((glyphIdx, i) => {
      const col = i % cols
      const row = Math.floor(i / cols)
      const ox = col * (cellW + gap)
      const oy = row * (cellH + gap)
      const offset = glyphIdx * bpg
      const bytes = font.fontData.value.slice(offset, offset + bpg)
      const map = shearMap(bytes, angle, gw, gh)
      const color = font.color.value
      const size = gw * gh
      const sheared = color && {
        ...color, pixels: mapIndices(map, color.pixels.subarray(glyphIdx * size, (glyphIdx + 1) * size)),
      }

      ctx.fillStyle = color ? checkerPattern(ctx, 4) : '#e2e8f0'
      ctx.fillRect(ox, oy, cellW, cellH)

      ctx.fillStyle = '#1e293b'
      drawGlyphToCtx(ctx, mapInk(map, bytes, gw), 0, gw, gh, rowBytes, ox, oy, scale, scale, sheared)
    })
  }, [font.fontData.value, font.color.value, angle])

  return (
    <canvas
      ref={canvasRef}
      width={w}
      height={h}
      class="block"
      style={{ imageRendering: 'pixelated' }}
    />
  )
}

interface Props {
  font: FontInstance
  onClose: () => void
}

export function ObliqueDialog({ font, onClose }: Props) {
  const [angle, setAngle] = useState(20)

  function handleCreate() {
    createObliqueVariant(font, angle)
    onClose()
  }

  return (
    <DialogOverlay onClose={onClose} label="Create Oblique Variant">
      <div class="bg-white rounded-lg shadow-2xl border border-gray-300 flex flex-col min-w-[340px]">
        <DialogHeader title="Create Oblique Variant" />
        <div class="p-5 flex flex-col gap-4">
        <RangeField label="Angle" min={-30} max={30} value={angle} formatted={`${angle}°`} onChange={setAngle} />

        <div class="border border-gray-200 rounded p-3 bg-gray-50 flex justify-center">
          <PreviewGrid font={font} angle={angle} />
        </div>
        </div>
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button intent="primary" onClick={handleCreate}>Create</Button>
        </DialogActions>
      </div>
    </DialogOverlay>
  )
}
