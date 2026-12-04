import { useState, useRef, useEffect, useCallback, useMemo } from 'preact/hooks'
import { autoDetect, calcGridSize, extractGlyphs, imageToData, type PngImportSettings } from '../fileFormats/pngImport'
import { cellAt, cellTarget } from '../fileFormats/pngCellInfo'
import { openFont } from '../store'
import { ZoomControl } from '../components/ZoomControl'
import { SizeField } from '../components/SizeField'
import { DialogOverlay } from '../components/DialogOverlay'
import { DialogHeader } from '../components/DialogHeader'
import { NumField } from '../components/NumField'
import { CharsetSelect } from '../components/CharsetSelect'
import { type Charset } from '../store'

interface Props {
  file: File
  onClose: () => void
}

const CHECKER_SIZE = 8 // canvas px per square, independent of zoom

/** Two mid-greys, so both white and black glyphs stay readable on top. */
function checkerPattern(ctx: CanvasRenderingContext2D): CanvasPattern | string {
  const tile = document.createElement('canvas')
  tile.width = tile.height = CHECKER_SIZE * 2
  const t = tile.getContext('2d')
  if (!t) return '#7a8190'
  t.fillStyle = '#707788'
  t.fillRect(0, 0, tile.width, tile.height)
  t.fillStyle = '#868d9c'
  t.fillRect(CHECKER_SIZE, 0, CHECKER_SIZE, CHECKER_SIZE)
  t.fillRect(0, CHECKER_SIZE, CHECKER_SIZE, CHECKER_SIZE)
  return ctx.createPattern(tile, 'repeat') ?? '#7a8190'
}

export function PngImportDialog({ file, onClose }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  const [imgData, setImgData] = useState<ImageData | null>(null)
  const [settings, setSettings] = useState<PngImportSettings>({
    scale: 1, glyphWidth: 8, glyphHeight: 8, gapX: 0, gapY: 0, borderX: 0, borderY: 0,
  })
  const [detected, setDetected] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [codepage, setCodepage] = useState<Charset>('iso8859_1')
  const [mappingText, setMappingText] = useState('')
  const [loadError, setLoadError] = useState<string | null>(null)
  const [hover, setHover] = useState<{ cell: number; x: number; y: number } | null>(null)

  // Load image
  useEffect(() => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      setImg(image)
      const data = imageToData(image)
      setImgData(data)
      const auto = autoDetect(data)
      setSettings(auto)
      setDetected(true)
      setZoom(4)
    }
    image.onerror = () => {
      setLoadError(`Could not read image: ${file.name}`)
    }
    image.src = url
    return () => URL.revokeObjectURL(url)
  }, [file])

  const update = useCallback((patch: Partial<PngImportSettings>) => {
    setSettings(s => ({ ...s, ...patch }))
  }, [])

  const grid = img ? calcGridSize(img.naturalWidth, img.naturalHeight, settings) : { cols: 0, rows: 0, total: 0 }

  // Draw image + grid overlay
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !img) return

    const cw = Math.ceil(img.naturalWidth * zoom)
    const ch = Math.ceil(img.naturalHeight * zoom)
    canvas.width = cw
    canvas.height = ch

    const ctx = canvas.getContext('2d')!
    ctx.imageSmoothingEnabled = false
    // Mid-grey checkerboard so transparent PNGs read as transparent and show
    // both white and black glyphs (white-on-transparent sheets would otherwise
    // vanish into the pale panel). Opaque images cover it entirely.
    ctx.fillStyle = checkerPattern(ctx)
    ctx.fillRect(0, 0, cw, ch)
    ctx.drawImage(img, 0, 0, cw, ch)

    const { scale, glyphWidth, glyphHeight, gapX, gapY, borderX, borderY } = settings
    const cellW = (glyphWidth + gapX) * scale * zoom
    const cellH = (glyphHeight + gapY) * scale * zoom
    const ox = borderX * scale * zoom
    const oy = borderY * scale * zoom
    const glyphW = glyphWidth * scale * zoom
    const glyphH = glyphHeight * scale * zoom

    if (gapX > 0 && grid.cols > 1) {
      ctx.fillStyle = 'rgba(255, 200, 0, 0.25)'
      for (let row = 0; row < grid.rows; row++) {
        for (let col = 0; col < grid.cols - 1; col++) {
          ctx.fillRect(ox + col * cellW + glyphW, oy + row * cellH, gapX * scale * zoom, glyphH)
        }
      }
    }
    if (gapY > 0 && grid.rows > 1) {
      ctx.fillStyle = 'rgba(255, 200, 0, 0.25)'
      for (let row = 0; row < grid.rows - 1; row++) {
        for (let col = 0; col < grid.cols; col++) {
          ctx.fillRect(ox + col * cellW, oy + row * cellH + glyphH, glyphW, gapY * scale * zoom)
        }
      }
    }

    // Pixel grid lines (grey)
    if (zoom >= 3) {
      ctx.strokeStyle = 'rgba(128, 128, 128, 0.3)'
      ctx.lineWidth = 1
      const pxW = scale * zoom
      const pxH = scale * zoom
      for (let row = 0; row < grid.rows; row++) {
        for (let col = 0; col < grid.cols; col++) {
          const gx = ox + col * cellW
          const gy = oy + row * cellH
          for (let px = 1; px < glyphWidth; px++) {
            const lx = Math.round(gx + px * pxW) + 0.5
            ctx.beginPath()
            ctx.moveTo(lx, gy)
            ctx.lineTo(lx, gy + glyphH)
            ctx.stroke()
          }
          for (let py = 1; py < glyphHeight; py++) {
            const ly = Math.round(gy + py * pxH) + 0.5
            ctx.beginPath()
            ctx.moveTo(gx, ly)
            ctx.lineTo(gx + glyphW, ly)
            ctx.stroke()
          }
        }
      }
    }

    // Glyph cell outlines (blue)
    ctx.strokeStyle = 'rgba(0, 120, 255, 0.6)'
    ctx.lineWidth = 1
    for (let row = 0; row < grid.rows; row++) {
      for (let col = 0; col < grid.cols; col++) {
        ctx.strokeRect(ox + col * cellW, oy + row * cellH, glyphW, glyphH)
      }
    }

    if (borderX > 0 || borderY > 0) {
      ctx.strokeStyle = 'rgba(255, 100, 0, 0.5)'
      ctx.lineWidth = 2
      ctx.strokeRect(ox, oy,
        grid.cols * cellW - gapX * scale * zoom,
        grid.rows * cellH - gapY * scale * zoom)
    }
  }, [img, settings, grid, zoom])

  // The start character depends on which cells are blank, so read the sheet the
  // same way the import will
  const sheet = useMemo(() => (imgData ? extractGlyphs(imgData, settings) : null), [imgData, settings])

  function handleHover(e: MouseEvent) {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const cell = cellAt((e.clientX - rect.left) / zoom, (e.clientY - rect.top) / zoom, settings, grid)
    setHover(cell === null ? null : { cell, x: e.clientX, y: e.clientY })
  }

  /** Outline of the hovered cell, and a card saying what it will become. */
  function hoverInfo() {
    if (!hover || !sheet || hover.cell >= grid.total) return null
    const { scale, glyphWidth, glyphHeight, gapX, gapY, borderX, borderY } = settings
    const col = hover.cell % grid.cols
    const row = Math.floor(hover.cell / grid.cols)
    const px = scale * zoom
    const target = cellTarget(hover.cell, sheet.startChar, codepage, mappingText.trim() || undefined)
    // Keep the card on screen by flipping it to the other side of the pointer
    const flipX = hover.x > window.innerWidth - 260
    const flipY = hover.y > window.innerHeight - 130
    return (
      <>
        <div
          class="absolute pointer-events-none border-2 border-orange-500"
          style={{
            left: (borderX + col * (glyphWidth + gapX)) * px,
            top: (borderY + row * (glyphHeight + gapY)) * px,
            width: glyphWidth * px,
            height: glyphHeight * px,
          }}
        />
        <div
          role="tooltip"
          class="fixed pointer-events-none bg-white border border-gray-400 shadow-lg px-3 py-2 text-xs text-gray-700 flex items-center gap-3 max-w-[240px]"
          style={{
            left: hover.x + (flipX ? -14 : 14),
            top: hover.y + (flipY ? -14 : 14),
            transform: `translate(${flipX ? '-100%' : '0'}, ${flipY ? '-100%' : '0'})`,
          }}
        >
          {target ? (
            <>
              {target.printable && <span class="text-2xl leading-none text-gray-900">{target.char}</span>}
              <span class="flex flex-col">
                <span class="font-mono font-semibold">{target.codePoints}</span>
                {target.name && <span>{target.name}</span>}
                <span class="text-gray-400">
                  cell {hover.cell}{sheet.populated.has(hover.cell) ? '' : ', blank'}
                </span>
              </span>
            </>
          ) : (
            <span>Not imported: past the end of the mapping text</span>
          )}
        </div>
      </>
    )
  }

  function handleImport() {
    if (!imgData) return
    const mapping = mappingText.trim()
    const result = extractGlyphs(imgData, settings, mapping || undefined)
    openFont(
      result.fontData, file.name.replace(/\.png$/i, '.ch8'), result.startChar, result.glyphWidth, result.glyphHeight,
      { charset: mapping ? 'iso8859_1' : codepage, populated: result.populated },
    )
    onClose()
  }

  return (
    <DialogOverlay onClose={onClose} label="Import PNG">
      <div class="bg-white rounded-lg shadow-2xl border border-gray-300 flex flex-col gap-2 max-h-[90vh]" style={{ width: 900 }}>
        <DialogHeader title="Import PNG" />
        <div class="px-4 pb-4 flex flex-col gap-2 flex-1 min-h-0">
        <div class="flex items-center gap-2">
          <span class="text-xs text-gray-500">{file.name}{img ? ` (${img.naturalWidth}\u00d7${img.naturalHeight})` : ''}</span>
          <div class="ml-auto">
            <ZoomControl value={zoom} onChange={setZoom} />
          </div>
        </div>

        {/* Settings bar */}
        <div class="flex items-center gap-3 flex-wrap text-xs">
          <NumField label="Scale" value={settings.scale} onChange={v => update({ scale: v })} min={1} max={16} />
          <SizeField label="Glyph" w={settings.glyphWidth} h={settings.glyphHeight} onW={v => update({ glyphWidth: v })} onH={v => update({ glyphHeight: v })} min={1} max={64} />
          <CharsetSelect value={codepage} onChange={setCodepage} />
          <SizeField label="Gap" w={settings.gapX} h={settings.gapY} onW={v => update({ gapX: v })} onH={v => update({ gapY: v })} />
          <SizeField label="Border" w={settings.borderX} h={settings.borderY} onW={v => update({ borderX: v })} onH={v => update({ borderY: v })} />
        </div>
        <div class="flex items-center gap-2 text-xs flex-wrap">
          <label class="flex items-center gap-1.5">
            <span class="text-gray-600">Map to text</span>
            <input
              class="px-2 py-1 border border-gray-300 rounded font-mono text-xs w-56"
              value={mappingText}
              placeholder="e.g. ABCdef123 (cells in reading order)"
              onInput={(e) => setMappingText((e.target as HTMLInputElement).value)}
            />
          </label>
          {mappingText.trim() ? (
            <span class="text-gray-500">
              {[...mappingText.trim()].length} char{[...mappingText.trim()].length === 1 ? '' : 's'} for the first cells; extra cells ignored; overrides codepage
            </span>
          ) : (
            <span class="text-gray-400">Optional: type the characters shown in the grid, in reading order, to map cells to them</span>
          )}
        </div>

        {/* Canvas preview */}
        <div
          ref={scrollRef}
          class="overflow-auto border border-gray-200 rounded bg-gray-100 flex-1 min-h-0"
          onScroll={() => setHover(null)}
        >
          {img ? (
            <div class="relative w-max">
              <canvas
                ref={canvasRef}
                class="block"
                style={{ imageRendering: 'pixelated' }}
                onMouseMove={handleHover}
                onMouseLeave={() => setHover(null)}
              />
              {hoverInfo()}
            </div>
          ) : loadError ? (
            <div class="flex items-center justify-center h-full px-4 text-center">
              <span class="text-red-500 text-sm">{loadError}</span>
            </div>
          ) : (
            <div class="flex items-center justify-center h-full">
              <span class="text-gray-400">Loading...</span>
            </div>
          )}
        </div>

        <div class="flex items-center gap-2">
          <span class="text-xs text-gray-500">{grid.cols}&times;{grid.rows}</span>
          {detected && <span class="text-xs text-green-700">Auto-detected</span>}
          <div class="ml-auto" />
          <button
            class="px-3 py-1 rounded border border-gray-300 text-gray-600 hover:bg-gray-100 text-sm"
            onClick={onClose}
          >Cancel</button>
          <button
            class="px-3 py-1 rounded bg-blue-500 text-white hover:bg-blue-600 disabled:opacity-50 text-sm"
            onClick={handleImport}
            disabled={!imgData || grid.total === 0}
          >Import {grid.total > 0 ? `${grid.total} glyphs` : ''}</button>
        </div>
        </div>
      </div>
    </DialogOverlay>
  )
}
