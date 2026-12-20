import { NumberField, TextField, submitFields } from '../components/Fields'
import { Button, ControlGroup, MenuItem, MenuSeparator } from '../components/Controls'
import { Dropdown } from '../components/Dropdown'
import { Pipette } from 'lucide-preact'
import { useState, useRef, useEffect, useCallback, useMemo } from 'preact/hooks'
import {
  autoDetect, calcGridSize, extractGlyphs, hasPngColor, imageToData,
  pngCellSize, pngColorAt, pngPalette, type PngImportSettings,
} from '../fileFormats/pngImport'
import { bpr } from '../bitUtils'
import { drawGlyphToCtx } from '../drawGlyph'
import { cellAt, cellTarget } from '../fileFormats/pngCellInfo'
import { openFont } from '../store'
import { ZoomControl } from '../components/ZoomControl'
import { PngPresets } from '../components/PngPresets'
import { SizeField } from '../components/SizeField'
import { DialogOverlay } from '../components/DialogOverlay'
import { DialogHeader, DialogActions } from '../components/DialogHeader'
import { CharsetSelect } from '../components/CharsetSelect'
import { type Charset } from '../store'

interface Props {
  file: File
  onClose: () => void
}

const CHECKER_SIZE = 8 // canvas px per square, independent of zoom

function hex(color: number) {
  return '#' + color.toString(16).padStart(6, '0').toUpperCase()
}

function swatch(color: number) {
  return <span class="inline-block size-3.5 rounded-sm border border-gray-400" style={{ backgroundColor: hex(color) }} />
}

function PngColorMenu({ colors, selected, onSelect, onPick }: {
  colors: number[]
  selected: number | null
  onSelect: (color: number | null) => void
  onPick: () => void
}) {
  const options = selected !== null && !colors.includes(selected) ? [selected, ...colors] : colors
  return (
    <Dropdown label="Color" title={selected === null ? 'Color' : `Color ${hex(selected)}`}
      icon={selected === null ? undefined : swatch(selected)}>
      {close => <>
        <MenuItem pressed={selected === null} onSelect={() => { close(); onSelect(null) }}>Auto</MenuItem>
        <div class="max-h-56 overflow-y-auto">
          {options.map(color => (
            <MenuItem key={color} icon={swatch(color)} pressed={selected === color}
              onSelect={() => { close(); onSelect(color) }}>
              <span class="font-mono">{hex(color)}</span>
            </MenuItem>
          ))}
        </div>
        <MenuSeparator />
        <MenuItem icon={<Pipette />} onSelect={() => { close(); onPick() }}>Pick</MenuItem>
      </>}
    </Dropdown>
  )
}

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
  const [inkColor, setInkColor] = useState<number | null>(null)
  const [picking, setPicking] = useState(false)
  const [sample, setSample] = useState<number | null>(null)
  const colors = useMemo(() => imgData ? pngPalette(imgData) : [], [imgData])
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
      selectColor(null)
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
    setDetected(false)
  }, [])

  const grid = useMemo(() => img ? calcGridSize(img.naturalWidth, img.naturalHeight, settings)
    : { cols: 0, rows: 0, total: 0 }, [img, settings])
  const sheet = useMemo(() => imgData ? extractGlyphs(imgData, settings, undefined, inkColor) : null,
    [imgData, settings, inkColor])

  function selectColor(color: number | null) {
    setInkColor(color)
    setPicking(false)
    setSample(null)
    setHover(null)
  }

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
    const { scale, glyphWidth, glyphHeight, gapX, gapY, borderX, borderY } = settings
    const cell = pngCellSize(settings)
    const cellW = cell.cellW * zoom
    const cellH = cell.cellH * zoom
    const ox = borderX * zoom
    const oy = borderY * zoom
    const glyphW = cell.glyphW * zoom
    const glyphH = cell.glyphH * zoom

    if (picking || inkColor === null || !sheet) {
      ctx.fillStyle = checkerPattern(ctx)
      ctx.fillRect(0, 0, cw, ch)
      ctx.drawImage(img, 0, 0, cw, ch)
      if (picking) return
    } else {
      // Show the exact 1bpp extraction, including blank cells and scaled sampling.
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, cw, ch)
      ctx.fillStyle = '#000'
      const stride = bpr(glyphWidth)
      const pixel = scale * zoom
      for (const i of sheet.populated) {
        drawGlyphToCtx(ctx, sheet.fontData, i * glyphHeight * stride, glyphWidth, glyphHeight, stride,
          ox + (i % grid.cols) * cellW, oy + Math.floor(i / grid.cols) * cellH, pixel, pixel)
      }
    }

    if (gapX > 0 && grid.cols > 1) {
      ctx.fillStyle = 'rgba(255, 200, 0, 0.25)'
      for (let row = 0; row < grid.rows; row++) {
        for (let col = 0; col < grid.cols - 1; col++) {
          ctx.fillRect(ox + col * cellW + glyphW, oy + row * cellH, gapX * zoom, glyphH)
        }
      }
    }
    if (gapY > 0 && grid.rows > 1) {
      ctx.fillStyle = 'rgba(255, 200, 0, 0.25)'
      for (let row = 0; row < grid.rows - 1; row++) {
        for (let col = 0; col < grid.cols; col++) {
          ctx.fillRect(ox + col * cellW, oy + row * cellH + glyphH, glyphW, gapY * zoom)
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
        grid.cols * cellW - gapX * zoom,
        grid.rows * cellH - gapY * zoom)
    }
  }, [img, settings, grid, zoom, picking, inkColor, sheet])

  function sampleColor(e: MouseEvent) {
    if (!imgData) return null
    const rect = (e.currentTarget as HTMLCanvasElement).getBoundingClientRect()
    return pngColorAt(imgData, (e.clientX - rect.left) * imgData.width / rect.width,
      (e.clientY - rect.top) * imgData.height / rect.height)
  }

  function handleHover(e: MouseEvent) {
    if (picking) {
      setSample(sampleColor(e))
      return
    }
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const cell = cellAt((e.clientX - rect.left) / zoom, (e.clientY - rect.top) / zoom, settings, grid)
    setHover(cell === null ? null : { cell, x: e.clientX, y: e.clientY })
  }

  /** Outline of the hovered cell, and a card saying what it will become. */
  function hoverInfo() {
    if (!hover || !sheet || hover.cell >= grid.total) return null
    const { glyphW, glyphH, cellW, cellH } = pngCellSize(settings)
    const { borderX, borderY } = settings
    const col = hover.cell % grid.cols
    const row = Math.floor(hover.cell / grid.cols)
    const target = cellTarget(hover.cell, sheet.startChar, codepage, mappingText.trim() || undefined)
    // Keep the card on screen by flipping it to the other side of the pointer
    const flipX = hover.x > window.innerWidth - 260
    const flipY = hover.y > window.innerHeight - 130
    return (
      <>
        <div
          class="absolute pointer-events-none border-2 border-orange-500"
          style={{
            left: (borderX + col * cellW) * zoom,
            top: (borderY + row * cellH) * zoom,
            width: glyphW * zoom,
            height: glyphH * zoom,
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
    if (!imgData || !sheet || picking) return
    const mapping = mappingText.trim()
    const result = mapping ? extractGlyphs(imgData, settings, mapping, inkColor) : sheet
    openFont(
      result.fontData, file.name.replace(/\.png$/i, '.ch8'), result.startChar, result.glyphWidth, result.glyphHeight,
      { charset: mapping ? 'iso8859_1' : codepage, populated: result.populated },
    )
    onClose()
  }

  const title = `Import PNG - ${file.name}`
  return (
    <DialogOverlay onClose={onClose} label={title}>
      <form noValidate onSubmit={submitFields(handleImport)} class="bg-white rounded-lg shadow-2xl border border-gray-300 flex flex-col gap-2 max-h-[90vh]" style={{ width: 900 }}
        onKeyDown={e => {
          if (picking && e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            selectColor(inkColor)
          }
        }}>
        <DialogHeader title={title} onClose={onClose} />
        <div class="px-4 flex flex-col gap-2 flex-1 min-h-0">
        {/* Settings bar */}
        <ControlGroup surface="row" layout="settings" label="PNG import settings">
          <NumberField label="Scale" value={settings.scale} onChange={v => update({ scale: v })} min={1} max={16} />
          <SizeField label="Glyph" w={settings.glyphWidth} h={settings.glyphHeight} onW={v => update({ glyphWidth: v })} onH={v => update({ glyphHeight: v })} min={1} max={64} />
          <SizeField label="Gap" w={settings.gapX} h={settings.gapY} onW={v => update({ gapX: v })} onH={v => update({ gapY: v })} />
          <SizeField label="Border" w={settings.borderX} h={settings.borderY} onW={v => update({ borderX: v })} onH={v => update({ borderY: v })} />
          {colors.length > 0 && <PngColorMenu colors={colors} selected={inkColor} onSelect={selectColor}
            onPick={() => { setHover(null); setPicking(true) }} />}
          <div class="ml-auto flex gap-1">
            {img && <PngPresets settings={{ layout: settings, cols: grid.cols, codepage, mappingText, inkColor }}
              onApply={preset => {
                update(preset.layout)
                setCodepage(preset.codepage)
                setMappingText(preset.mappingText ?? '')
                const color = preset.inkColor
                selectColor(color != null && colors.length && imgData && hasPngColor(imgData, color) ? color : null)
              }} />}
            <ZoomControl value={zoom} onChange={setZoom} />
          </div>
        </ControlGroup>
        <ControlGroup surface="row" layout="settings" label="Character mapping">
          <CharsetSelect value={codepage} onChange={setCodepage} />
          <div class="flex-1 min-w-60">
            <TextField technical label="Map to text" value={mappingText} onChange={setMappingText}
              placeholder="e.g. ABCdef123" hintAsTooltip hint={mappingText.trim()
                ? `${[...mappingText.trim()].length} characters in reading order. Extra cells are ignored. This overrides the codepage.`
                : 'Optional. Type the characters shown in the grid in reading order.'} />
          </div>
        </ControlGroup>

        {/* Canvas preview */}
        <div
          ref={scrollRef}
          class="overflow-auto border border-gray-200 rounded bg-gray-100 flex-1 min-h-0"
          style={{ minHeight: 200 }}
          onScroll={() => { setHover(null); setSample(null) }}
        >
          {img ? (
            <div class="relative w-max">
              <canvas
                ref={canvasRef}
                class="block"
                style={{ imageRendering: 'pixelated', cursor: picking ? 'crosshair' : undefined }}
                onPointerDown={e => {
                  if (!picking || e.button !== 0) return
                  e.preventDefault()
                  const color = sampleColor(e)
                  if (color !== null) selectColor(color)
                }}
                onMouseMove={handleHover}
                onMouseLeave={() => { setHover(null); setSample(null) }}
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
        </div>
        <DialogActions>
          {picking ? (
            <span role="status" class="flex items-center gap-2 text-sm">
              <Pipette size={16} /> Pick a color from the image
              {sample !== null && <>{swatch(sample)} {hex(sample)}</>}
            </span>
          ) : <>
            {img && <span class="text-xs text-gray-500">{grid.cols}&times;{grid.rows} grid, {img.naturalWidth}&times;{img.naturalHeight}px input, {grid.total} glyphs</span>}
            {detected && <span class="text-xs text-green-700">Auto-detected</span>}
          </>}
          <div class="ml-auto" />
          {picking && <Button onClick={() => selectColor(inkColor)}>Cancel Pick</Button>}
          <Button intent="primary" type="submit"
            disabled={!imgData || grid.total === 0 || picking}
          >Import PNG</Button>
        </DialogActions>
      </form>
    </DialogOverlay>
  )
}
