import { NumberField, CheckboxField, ColorField, submitFields } from '../components/Fields'
import { Button, ControlGroup, MenuSeparator } from '../components/Controls'
import { useState, useRef, useEffect, useCallback } from 'preact/hooks'
import { Download } from 'lucide-preact'
import { type FontInstance, bytesPerRow, glyphCount } from '../store'
import { drawGlyphToCtx } from '../drawGlyph'
import { ZoomControl } from '../components/ZoomControl'
import { PngPresets } from '../components/PngPresets'
import { applyExportPreset, exportPreset } from '../pngPresets'
import { DialogOverlay } from '../components/DialogOverlay'
import { DialogHeader, DialogActions } from '../components/DialogHeader'
import { SizeField } from '../components/SizeField'
import { Dropdown } from '../components/Dropdown'
import { ColorIcon } from '../components/ColorSwatch'
import {
  exportLayout, exportGlyphPosition, loadExportSettings, saveExportSettings,
  type ExportSettings,
} from '../pngExportLayout'

interface Props {
  font: FontInstance
  onClose: () => void
}

function checkerPattern(size: number): string {
  const c = document.createElement('canvas')
  c.width = size * 2; c.height = size * 2
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, size * 2, size * 2)
  ctx.fillStyle = '#ccc'; ctx.fillRect(0, 0, size, size); ctx.fillRect(size, size, size, size)
  return `url(${c.toDataURL()})`
}

function FgBgControl({ fg, bg, bgTransparent, divisionColor, borderColor, onFg, onBg, onTransparent, onDivision, onBorder }: {
  fg: string; bg: string; bgTransparent: boolean; divisionColor: string; borderColor: string
  onFg: (v: string) => void; onBg: (v: string) => void; onTransparent: (v: boolean) => void
  onDivision: (v: string) => void; onBorder: (v: string) => void
}) {
  return (
    <Dropdown label="Colors" title="Foreground / Background colors"
      icon={<ColorIcon fg={fg} bg={bgTransparent ? checkerPattern(3) : bg} />}>
      {() => (
        <div class="px-1 flex flex-col gap-1">
          <ColorField label="Foreground" value={fg} onChange={onFg} />
          <ColorField label="Background" value={bg} disabled={bgTransparent} onChange={onBg} />
          <CheckboxField label="Transparent background" checked={bgTransparent} onChange={onTransparent} />
          <MenuSeparator />
          <ColorField label="Gap / divisions" value={divisionColor} onChange={onDivision} />
          <ColorField label="Border" value={borderColor} onChange={onBorder} />
        </div>
      )}
    </Dropdown>
  )
}

function renderExport(
  font: FontInstance,
  settings: ExportSettings,
): { canvas: HTMLCanvasElement; cols: number; rows: number } {
  const data = font.fontData.value
  const gw = font.glyphWidth.value
  const gh = font.glyphHeight.value
  const bpr = bytesPerRow(font)
  const count = glyphCount(font)
  const { scale, gapX, gapY, borderX, borderY, fg, bg, bgTransparent, divisionColor, borderColor } = settings

  const { cols, rows, cellW, cellH, imgW, imgH } = exportLayout(count, gw, gh, settings)

  const canvas = document.createElement('canvas')
  canvas.width = imgW
  canvas.height = imgH
  const ctx = canvas.getContext('2d')!

  // Background
  if (!bgTransparent) {
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, imgW, imgH)
  }

  // Border fill (if border > 0 and border color differs from bg)
  if ((borderX > 0 || borderY > 0) && borderColor !== bg) {
    ctx.fillStyle = borderColor
    if (borderY > 0) {
      ctx.fillRect(0, 0, imgW, borderY)
      ctx.fillRect(0, imgH - borderY, imgW, borderY)
    }
    if (borderX > 0) {
      ctx.fillRect(0, 0, borderX, imgH)
      ctx.fillRect(imgW - borderX, 0, borderX, imgH)
    }
  }

  // Gap/division fills
  if ((gapX > 0 || gapY > 0) && divisionColor !== bg) {
    ctx.fillStyle = divisionColor
    if (gapX > 0) {
      for (let col = 0; col < cols - 1; col++) {
        const x = borderX + (col + 1) * (gw * scale) + col * gapX
        ctx.fillRect(x, borderY, gapX, rows * cellH - gapY)
      }
    }
    if (gapY > 0) {
      for (let row = 0; row < rows - 1; row++) {
        const y = borderY + (row + 1) * (gh * scale) + row * gapY
        ctx.fillRect(borderX, y, cols * cellW - gapX, gapY)
      }
    }
  }

  // Draw glyphs
  ctx.fillStyle = fg
  const bpg = gh * bpr
  for (let g = 0; g < count; g++) {
    const { x: ox, y: oy } = exportGlyphPosition({ cols, rows, cellW, cellH, imgW, imgH }, g, settings)
    drawGlyphToCtx(ctx, data, g * bpg, gw, gh, bpr, ox, oy, scale, scale)
  }

  return { canvas, cols, rows }
}

export function PngExportDialog({ font, onClose }: Props) {
  const previewRef = useRef<HTMLCanvasElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState(2)
  const [settings, setSettings] = useState<ExportSettings>(() => loadExportSettings(32))

  const update = useCallback((patch: Partial<ExportSettings>) => {
    setSettings(s => {
      const next = { ...s, ...patch }
      saveExportSettings(next)
      return next
    })
  }, [])

  const count = glyphCount(font)
  const gw = font.glyphWidth.value
  const gh = font.glyphHeight.value

  // Render preview
  useEffect(() => {
    const preview = previewRef.current
    if (!preview) return

    const { canvas, cols, rows } = renderExport(font, settings)
    const cw = canvas.width * zoom
    const ch = canvas.height * zoom
    preview.width = cw
    preview.height = ch
    const ctx = preview.getContext('2d')!
    ctx.imageSmoothingEnabled = false

    // Checkerboard for transparent bg
    if (settings.bgTransparent) {
      const checkSize = 8
      for (let y = 0; y < ch; y += checkSize) {
        for (let x = 0; x < cw; x += checkSize) {
          ctx.fillStyle = ((x / checkSize + y / checkSize) & 1) ? '#e0e0e0' : '#ffffff'
          ctx.fillRect(x, y, checkSize, checkSize)
        }
      }
    }

    ctx.drawImage(canvas, 0, 0, cw, ch)

    // Grid overlay at high zoom
    if (zoom >= 3) {
      const cellW = (gw * settings.scale + settings.gapX) * zoom
      const cellH = (gh * settings.scale + settings.gapY) * zoom
      const ox = settings.borderX * zoom
      const oy = settings.borderY * zoom

      ctx.strokeStyle = 'rgba(0, 120, 255, 0.4)'
      ctx.lineWidth = 1
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          ctx.strokeRect(
            ox + col * cellW + 0.5,
            oy + row * cellH + 0.5,
            gw * settings.scale * zoom,
            gh * settings.scale * zoom,
          )
        }
      }
    }
  }, [font, font.fontData.value, settings, zoom])

  function handleDownload() {
    const { canvas } = renderExport(font, settings)
    canvas.toBlob((blob) => {
      if (!blob) return
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = font.fileName.value.replace(/\.[a-zA-Z0-9]+$/i, '') + '.png'
      a.click()
      URL.revokeObjectURL(url)
    })
  }

  const effectiveCols = Math.min(settings.cols, count)
  const effectiveRows = Math.ceil(count / effectiveCols)
  const imgW = settings.borderX * 2 + effectiveCols * (gw * settings.scale + settings.gapX) - settings.gapX
  const imgH = settings.borderY * 2 + effectiveRows * (gh * settings.scale + settings.gapY) - settings.gapY

  const title = `Download as PNG - ${font.fileName.value}`
  return (
    <DialogOverlay onClose={onClose} label={title}>
      <form noValidate onSubmit={submitFields(handleDownload)} class="bg-white rounded-lg shadow-2xl border border-gray-300 flex flex-col gap-2 max-h-[90vh]" style={{ width: 900 }}>
        <DialogHeader title={title} onClose={onClose} />
        <div class="px-4 flex flex-col gap-2 flex-1 min-h-0">
        {/* Settings */}
        <ControlGroup surface="row" layout="settings" label="PNG export settings">
          <NumberField label="Scale" value={settings.scale} onChange={v => update({ scale: v })} min={1} max={16} />
          <FgBgControl
            fg={settings.fg} bg={settings.bg} bgTransparent={settings.bgTransparent}
            divisionColor={settings.divisionColor} borderColor={settings.borderColor}
            onFg={v => update({ fg: v })} onBg={v => update({ bg: v })}
            onTransparent={v => update({ bgTransparent: v })}
            onDivision={v => update({ divisionColor: v })} onBorder={v => update({ borderColor: v })}
          />
          <NumberField label="Cols" value={effectiveCols} onChange={v => update({ cols: v })} min={1} max={count} />
          <SizeField label="Gap" w={settings.gapX} h={settings.gapY} onW={v => update({ gapX: v })} onH={v => update({ gapY: v })} />
          <SizeField label="Border" w={settings.borderX} h={settings.borderY} onW={v => update({ borderX: v })} onH={v => update({ borderY: v })} />
          <div class="ml-auto flex gap-1">
            <PngPresets settings={exportPreset(settings, gw, gh, font.charset.value)}
              onApply={preset => update(applyExportPreset(settings, preset))} />
            <ZoomControl value={zoom} onChange={setZoom} />
          </div>
        </ControlGroup>

        {/* Preview */}
        <div
          ref={scrollRef}
          class="overflow-auto border border-gray-200 rounded bg-gray-100 flex-1 min-h-0"
          style={{ minHeight: 200 }}
        >
          <canvas
            ref={previewRef}
            class="block"
            style={{ imageRendering: 'pixelated' }}
          />
        </div>
        </div>
        <DialogActions>
          <span class="text-xs text-gray-500">{effectiveCols}&times;{effectiveRows} grid, {imgW}&times;{imgH}px output, {count} glyphs</span>
          <div class="ml-auto" />
          <Button intent="primary" icon={<Download />} type="submit">Download PNG</Button>
        </DialogActions>
      </form>
    </DialogOverlay>
  )
}
