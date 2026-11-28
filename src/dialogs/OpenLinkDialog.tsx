import { useEffect, useRef } from 'preact/hooks'
import { DialogOverlay } from '../components/DialogOverlay'
import { DialogHeader } from '../components/DialogHeader'
import { bpr } from '../bitUtils'
import { drawGlyphToCtx } from '../drawGlyph'
import type { LinkFontPreview, LinkOfferSummary } from '../openHash'

/** Show at most this many fonts from a multi-font file; the rest are counted. */
const MAX_FONTS = 4
const COLUMNS = 16
const MAX_WIDTH = 512
const MAX_HEIGHT = 320

function GlyphSheet({ font }: { font: LinkFontPreview }) {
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

interface Props {
  /** File name the font arrived as. */
  fileName: string
  /** Where the bytes came from: the URL fetched, or a note that they were in the link. */
  source: string
  summary: LinkOfferSummary
  onConfirm: () => void
  onCancel: () => void
}

/** Confirm before a link adds fonts to the workspace, showing what they look like. */
export function OpenLinkDialog({ fileName, source, summary, onConfirm, onCancel }: Props) {
  const shown = summary.fonts.slice(0, MAX_FONTS)
  const hidden = summary.fonts.length - shown.length

  return (
    <DialogOverlay onClose={onCancel} label="Add Font From Link">
      <div class="bg-white rounded-lg shadow-2xl border border-gray-300 flex flex-col min-w-[320px] max-w-[min(600px,94vw)] max-h-[90vh]">
        <DialogHeader title="Add Font From Link" onClose={onCancel} />
        <div class="px-5 py-4 flex flex-col gap-3 overflow-auto">
          <p class="text-sm text-gray-700">
            A link wants to add <strong>{fileName}</strong> ({summary.heading}) to your workspace. Your open fonts are kept.
          </p>
          <p class="text-xs text-gray-500 break-all">From: {source}</p>
          {shown.map((font, i) => (
            <div key={i} class="flex flex-col gap-1">
              <div class="text-xs text-gray-600">
                <span class="font-semibold text-gray-800">{font.label}</span>
                {' '}· {font.glyphWidth}×{font.glyphHeight} · {font.glyphCount} glyphs from {font.startChar}
              </div>
              <div class="border border-gray-200 rounded p-2 bg-white text-black">
                <GlyphSheet font={font} />
              </div>
            </div>
          ))}
          {hidden > 0 && <p class="text-xs text-gray-500">…and {hidden} more</p>}
        </div>
        <div class="flex justify-end gap-2 px-5 py-2 bg-gray-100 border-t border-gray-300 rounded-b-lg">
          <button class="px-4 py-1.5 rounded border border-gray-300 text-sm hover:bg-gray-200" onClick={onCancel}>
            Cancel
          </button>
          <button class="px-4 py-1.5 rounded bg-blue-600 text-white text-sm hover:bg-blue-700" onClick={onConfirm}>
            Add to Workspace
          </button>
        </div>
      </div>
    </DialogOverlay>
  )
}
