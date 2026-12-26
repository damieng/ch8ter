import { NumberField, TextField, submitFields } from '../components/Fields'
import { Button, ControlGroup, MenuHeading, MenuItem, MenuSeparator } from '../components/Controls'
import { Dropdown } from '../components/Dropdown'
import { Pipette } from 'lucide-preact'
import { useState, useRef, useEffect, useCallback, useMemo } from 'preact/hooks'
import {
  TRANSPARENT_BACKGROUND, arrangeColors, autoDetect, calcGridSize, extractColors, extractGlyphs, hasPngColor, hasSeveralColors,
  imageToData, isSmoothedInk, pngCellSize, pngColorAt, pngPalette, type PngImportSettings,
} from '../fileFormats/pngImport'
import { readAseprite } from '../fileFormats/aseprite'
import { bpr } from '../bitUtils'
import { checkerPattern } from '../checkerboard'
import { drawGlyphToCtx } from '../drawGlyph'
import { MAX_COLORS, type PaletteColor } from '../fontColor'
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

/** Files this dialog reads. */
export const SHEET_FILE = /\.(png|ase|aseprite)$/i

interface Sheet {
  image: CanvasImageSource
  data: ImageData
  /** What an Aseprite sprite says about itself. */
  sprite?: { palette: PaletteColor[]; frames: number; grid: { width: number; height: number } | null }
}

async function loadSheet(file: File): Promise<Sheet> {
  if (!/\.png$/i.test(file.name)) {
    const { data, width, height, ...sprite } = await readAseprite(new Uint8Array(await file.arrayBuffer()))
    const image = document.createElement('canvas')
    image.width = width
    image.height = height
    const pixels = new ImageData(data, width, height)
    image.getContext('2d')!.putImageData(pixels, 0, 0)
    return { image, data: pixels, sprite }
  }
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    return { image, data: imageToData(image) }
  } catch {
    throw new Error(`Could not read image: ${file.name}`)
  } finally {
    URL.revokeObjectURL(url)
  }
}

const CHECKER_SIZE = 8 // canvas px per square, independent of zoom

function hex(color: number) {
  return '#' + color.toString(16).padStart(6, '0').toUpperCase()
}

function swatch(color: number) {
  return <span class="inline-block size-3.5 rounded-sm border border-gray-400" style={{ backgroundColor: hex(color) }} />
}

interface ColorItemsProps {
  colors: number[]
  selected: number | null
  onSelect: (color: number | null) => void
  onPick: () => void
}

function ColorItems({ colors, selected, onSelect, onPick, close }: ColorItemsProps & { close: () => void }) {
  const options = selected !== null && selected >= 0 && !colors.includes(selected) ? [selected, ...colors] : colors
  return (
    <>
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
    </>
  )
}

function PngColorMenu({ keepColors, onKeepColors, ...items }: ColorItemsProps & {
  keepColors: boolean
  onKeepColors: () => void
}) {
  const { selected, onSelect } = items
  const single = !keepColors && selected !== null
  return (
    <Dropdown label={keepColors ? 'Color: All' : single ? 'Color' : 'Color: Auto'}
      title={single ? `Color ${hex(selected)}` : 'Color'} icon={single ? swatch(selected) : undefined}>
      {close => <>
        <MenuItem pressed={keepColors} onSelect={() => { close(); onKeepColors() }}>All Colors</MenuItem>
        <MenuHeading>One Color</MenuHeading>
        <MenuItem pressed={!keepColors && selected === null} onSelect={() => { close(); onSelect(null) }}>Auto</MenuItem>
        <ColorItems {...items} selected={keepColors ? null : selected} close={close} />
      </>}
    </Dropdown>
  )
}

/** `used` is the background in effect, which Auto detects from the sheet. */
function PngBackgroundMenu({ used, ...items }: ColorItemsProps & { used: number }) {
  const { selected, onSelect } = items
  const transparent = used === TRANSPARENT_BACKGROUND
  return (
    <Dropdown label="Background" title={`Background: ${transparent ? 'Transparent' : hex(used)}`}
      icon={transparent ? undefined : swatch(used)}>
      {close => <>
        <MenuItem pressed={selected === null} onSelect={() => { close(); onSelect(null) }}>Auto</MenuItem>
        <MenuItem pressed={selected === TRANSPARENT_BACKGROUND}
          onSelect={() => { close(); onSelect(TRANSPARENT_BACKGROUND) }}>Transparent</MenuItem>
        <ColorItems {...items} close={close} />
      </>}
    </Dropdown>
  )
}

export function PngImportDialog({ file, onClose }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const [source, setSource] = useState<Sheet | null>(null)
  const img = source?.image
  const imgData = source?.data
  const sprite = source?.sprite
  const [settings, setSettings] = useState<PngImportSettings>({
    scale: 1, glyphWidth: 8, glyphHeight: 8, gapX: 0, gapY: 0, borderX: 0, borderY: 0,
  })
  const [detected, setDetected] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [codepage, setCodepage] = useState<Charset>('iso8859_1')
  const [mappingText, setMappingText] = useState('')
  const [inkColor, setInkColor] = useState<number | null>(null)
  const [keepColors, setKeepColors] = useState(false)
  const [background, setBackground] = useState<number | null>(null)
  const [picking, setPicking] = useState<'ink' | 'background' | null>(null)
  const [sample, setSample] = useState<number | null>(null)
  const colors = useMemo(() => imgData ? pngPalette(imgData) : [], [imgData])
  const severalColors = useMemo(() => !!imgData && hasSeveralColors(imgData), [imgData])
  const [loadError, setLoadError] = useState<string | null>(null)
  const [hover, setHover] = useState<{ cell: number; x: number; y: number } | null>(null)

  // Load image
  useEffect(() => {
    let closed = false
    loadSheet(file).then(loaded => {
      if (closed) return
      setSource(loaded)
      const { data, sprite } = loaded
      selectInk(null)
      setBackground(null)
      const auto = sprite?.grid && sprite.grid.width <= 64 && sprite.grid.height <= 64
        ? { scale: 1, glyphWidth: sprite.grid.width, glyphHeight: sprite.grid.height, gapX: 0, gapY: 0, borderX: 0, borderY: 0 }
        : autoDetect(data)
      // Smoothed edges are shades of one ink, not a color font
      setKeepColors(hasSeveralColors(data) && !isSmoothedInk(extractColors(data, auto)))
      setSettings(auto)
      setDetected(true)
      setZoom(4)
    }).catch(e => {
      if (!closed) setLoadError((e as Error).message)
    })
    return () => { closed = true }
  }, [file])

  const update = useCallback((patch: Partial<PngImportSettings>) => {
    setSettings(s => ({ ...s, ...patch }))
    setDetected(false)
  }, [])

  const grid = useMemo(() => imgData ? calcGridSize(imgData.width, imgData.height, settings)
    : { cols: 0, rows: 0, total: 0 }, [imgData, settings])
  const sheetColors = useMemo(() => {
    if (!imgData || !keepColors) return undefined
    const found = extractColors(imgData, settings, background)
    return sprite ? arrangeColors(found, sprite.palette) : found
  }, [imgData, sprite, settings, keepColors, background])
  const sheet = useMemo(() => imgData ? extractGlyphs(imgData, settings, undefined, inkColor, sheetColors) : null,
    [imgData, settings, inkColor, sheetColors])

  function stopPicking() {
    setPicking(null)
    setSample(null)
    setHover(null)
  }

  function startPicking(what: 'ink' | 'background') {
    setHover(null)
    setPicking(what)
  }

  function selectInk(color: number | null) {
    setInkColor(color)
    setKeepColors(false)
    stopPicking()
  }

  function selectBackground(color: number | null) {
    setBackground(color)
    stopPicking()
  }

  // Draw image + grid overlay
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !img || !imgData) return

    const cw = Math.ceil(imgData.width * zoom)
    const ch = Math.ceil(imgData.height * zoom)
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

    if (picking || !sheet || (inkColor === null && !keepColors)) {
      ctx.fillStyle = checkerPattern(ctx, CHECKER_SIZE)
      ctx.fillRect(0, 0, cw, ch)
      ctx.drawImage(img, 0, 0, cw, ch)
      if (picking) return
    } else {
      // Show the exact extraction, including blank cells and scaled sampling.
      ctx.fillStyle = keepColors ? checkerPattern(ctx, CHECKER_SIZE) : '#fff'
      ctx.fillRect(0, 0, cw, ch)
      ctx.fillStyle = '#000'
      const stride = bpr(glyphWidth)
      const pixel = scale * zoom
      for (const i of sheet.populated) {
        drawGlyphToCtx(ctx, sheet.fontData, i * glyphHeight * stride, glyphWidth, glyphHeight, stride,
          ox + (i % grid.cols) * cellW, oy + Math.floor(i / grid.cols) * cellH, pixel, pixel, sheet.color)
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
  }, [img, imgData, settings, grid, zoom, picking, inkColor, keepColors, sheet])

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
    const result = mapping ? extractGlyphs(imgData, settings, mapping, inkColor, sheetColors) : sheet
    openFont(
      result.fontData, file.name.replace(SHEET_FILE, '.ch8'), result.startChar, result.glyphWidth, result.glyphHeight,
      { charset: mapping ? 'iso8859_1' : codepage, populated: result.populated, color: result.color },
    )
    onClose()
  }

  const title = `Import ${/\.png$/i.test(file.name) ? 'PNG' : 'Aseprite'} - ${file.name}`
  return (
    <DialogOverlay onClose={onClose} label={title}>
      <form noValidate onSubmit={submitFields(handleImport)} class="bg-white rounded-lg shadow-2xl border border-gray-300 flex flex-col gap-2 max-w-[95vw] max-h-[90vh]" style={{ width: 1040 }}
        onKeyDown={e => {
          if (picking && e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            stopPicking()
          }
        }}>
        <DialogHeader title={title} onClose={onClose} />
        <div class="px-4 flex flex-col gap-2 flex-1 min-h-0">
        {/* Settings bar */}
        <ControlGroup surface="row" layout="settings" label="Import settings">
          <NumberField label="Scale" value={settings.scale} onChange={v => update({ scale: v })} min={1} max={16} />
          <SizeField label="Glyph" w={settings.glyphWidth} h={settings.glyphHeight} onW={v => update({ glyphWidth: v })} onH={v => update({ glyphHeight: v })} min={1} max={64} />
          <SizeField label="Gap" w={settings.gapX} h={settings.gapY} onW={v => update({ gapX: v })} onH={v => update({ gapY: v })} />
          <SizeField label="Border" w={settings.borderX} h={settings.borderY} onW={v => update({ borderX: v })} onH={v => update({ borderY: v })} />
          {severalColors && <PngColorMenu colors={colors} selected={inkColor} onSelect={selectInk}
            onPick={() => startPicking('ink')}
            keepColors={keepColors} onKeepColors={() => { setKeepColors(true); stopPicking() }} />}
          {sheetColors && <PngBackgroundMenu colors={colors} selected={background} used={sheetColors.background}
            onSelect={selectBackground} onPick={() => startPicking('background')} />}
          <div class="ml-auto flex gap-1">
            {img && <PngPresets settings={{
              layout: settings, cols: grid.cols, codepage, mappingText, inkColor,
              keepColors: severalColors ? keepColors : undefined, background: keepColors ? background : undefined,
            }}
              onApply={preset => {
                update(preset.layout)
                setCodepage(preset.codepage)
                setMappingText(preset.mappingText ?? '')
                const inSheet = (color: number | null | undefined) =>
                  color != null && color >= 0 && severalColors && !!imgData && hasPngColor(imgData, color)
                const { inkColor: ink = null, background: bg = null } = preset
                selectInk(inSheet(ink) ? ink : null)
                // A preset without a color choice leaves this sheet's as it is
                setKeepColors(severalColors && (preset.keepColors ?? (ink === null && keepColors)))
                setBackground(bg === TRANSPARENT_BACKGROUND || inSheet(bg) ? bg : null)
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
                  if (color === null) return
                  if (picking === 'background') selectBackground(color)
                  else selectInk(color)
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
              <Pipette size={16} /> Pick {picking === 'background' ? 'the background' : 'a color'} from the image
              {sample !== null && <>{swatch(sample)} {hex(sample)}</>}
            </span>
          ) : <>
            {imgData && <span class="text-xs text-gray-500">{grid.cols}&times;{grid.rows} grid, {imgData.width}&times;{imgData.height}px input, {grid.total} glyphs</span>}
            {sprite && sprite.frames > 1 && <span class="text-xs text-gray-500">First of {sprite.frames} frames</span>}
            {sheetColors && <span class="text-xs text-gray-500">{sheetColors.found > MAX_COLORS
              ? `${sheetColors.found.toLocaleString()} colors reduced to ${MAX_COLORS}`
              : `${sheetColors.found} ${sheetColors.found === 1 ? 'color' : 'colors'}`}</span>}
            {detected && <span class="text-xs text-green-700">Auto-detected</span>}
          </>}
          <div class="ml-auto" />
          {picking && <Button onClick={stopPicking}>Cancel Pick</Button>}
          <Button intent="primary" type="submit"
            disabled={!imgData || grid.total === 0 || !!picking}
          >Import</Button>
        </DialogActions>
      </form>
    </DialogOverlay>
  )
}
