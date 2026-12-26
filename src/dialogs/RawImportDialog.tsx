import { NumberField, RangeField, submitFields } from '../components/Fields'
import { Button, ControlGroup, ControlDivider } from '../components/Controls'
import { Contrast, ChartNoAxesColumn } from 'lucide-preact'
import { Dropdown, Select } from '../components/Dropdown'
import { useState, useRef, useEffect } from 'preact/hooks'
import { openFont } from '../store'
import { drawGlyphToCtx } from '../drawGlyph'
import type { FontColor } from '../fontColor'
import { type TileLayout, TILE_NAMES, detectTiles, glyphTileBytes, readTiles, tileStartChar } from '../fileFormats/tiles'
import { CHARSETS } from '../charsets'
import { CharsetSelect } from '../components/CharsetSelect'
import { ZoomControl } from '../components/ZoomControl'
import { DialogOverlay } from '../components/DialogOverlay'
import { DialogHeader, DialogActions } from '../components/DialogHeader'
import { type Charset } from '../store'

interface Props {
  file: File
  onClose: () => void
}

const LAYOUTS: { value: 'bits' | TileLayout; label: string }[] = [
  { value: 'bits', label: '1-Bit Bitmap' },
  { value: 'gb', label: TILE_NAMES.gb },
  { value: 'nes', label: TILE_NAMES.nes },
]
/** Tiles to show beyond the ones being imported. A whole ROM would take too long to draw. */
const TILES_SHOWN = 8192
/** Browsers stop drawing canvases much taller than this. */
const MAX_PREVIEW_HEIGHT = 32000

interface RawSettings {
  layout: 'bits' | TileLayout
  tilesWide: number
  tilesHigh: number
  headerSkip: number
  bytesPerRow: number
  glyphWidth: number
  glyphHeight: number
  numChars: number
  columnMajor: boolean
  lsbFirst: boolean
  bottomToTop: boolean
  invert: boolean
  startChar: number
}

interface RawGlyphs {
  fontData: Uint8Array
  color?: FontColor
  outBytesPerRow: number
  effectiveWidth: number
  effectiveHeight: number
  totalGlyphs: number
  srcBytesPerGlyph: number
}

function tileGrid(settings: RawSettings) {
  return { wide: settings.tilesWide, high: settings.tilesHigh, byColumn: settings.columnMajor }
}

function convertTiles(raw: Uint8Array, settings: RawSettings, layout: TileLayout): RawGlyphs {
  const grid = tileGrid(settings)
  const srcBytesPerGlyph = glyphTileBytes(grid)
  const data = raw.subarray(settings.headerSkip)
  const shown = Math.max(settings.numChars, Math.floor(TILES_SHOWN / (grid.wide * grid.high)))
  const { fontData, color, glyphWidth, glyphHeight } = readTiles(data.subarray(0, shown * srcBytesPerGlyph), layout, grid, settings.invert)
  return {
    fontData, color, outBytesPerRow: grid.wide, effectiveWidth: glyphWidth, effectiveHeight: glyphHeight,
    totalGlyphs: Math.floor(data.length / srcBytesPerGlyph), srcBytesPerGlyph,
  }
}

function reverseBits(b: number): number {
  b = ((b & 0xF0) >> 4) | ((b & 0x0F) << 4)
  b = ((b & 0xCC) >> 2) | ((b & 0x33) << 2)
  b = ((b & 0xAA) >> 1) | ((b & 0x55) << 1)
  return b
}

/** Convert entire file from byte 0 into glyphs. Skip/numChars are handled externally as a display window. */
function convertAllGlyphs(
  raw: Uint8Array,
  settings: RawSettings,
): RawGlyphs {
  if (settings.layout !== 'bits') return convertTiles(raw, settings, settings.layout)
  const { glyphHeight, headerSkip, lsbFirst, bottomToTop, invert, columnMajor } = settings
  const empty = { fontData: new Uint8Array(0), outBytesPerRow: 0, effectiveWidth: 0, effectiveHeight: glyphHeight, totalGlyphs: 0, srcBytesPerGlyph: 0 }
  if (raw.length <= 0 || glyphHeight <= 0) return empty
  const dataLen = Math.max(0, raw.length - headerSkip)
  if (dataLen <= 0) return empty

  if (!columnMajor) {
    const { bytesPerRow } = settings
    const bytesPerGlyph = bytesPerRow * glyphHeight
    if (bytesPerGlyph <= 0) return empty
    const totalGlyphs = Math.floor(dataLen / bytesPerGlyph)
    const out = new Uint8Array(totalGlyphs * bytesPerGlyph)

    for (let g = 0; g < totalGlyphs; g++) {
      for (let row = 0; row < glyphHeight; row++) {
        const srcRow = bottomToTop ? (glyphHeight - 1 - row) : row
        for (let b = 0; b < bytesPerRow; b++) {
          let byte = raw[headerSkip + g * bytesPerGlyph + srcRow * bytesPerRow + b]
          if (lsbFirst) byte = reverseBits(byte)
          if (invert) byte ^= 0xFF
          out[g * bytesPerGlyph + row * bytesPerRow + b] = byte
        }
      }
    }

    return { fontData: out, outBytesPerRow: bytesPerRow, effectiveWidth: bytesPerRow * 8, effectiveHeight: glyphHeight, totalGlyphs, srcBytesPerGlyph: bytesPerGlyph }
  }

  // Column-major: each byte is 8 vertical pixels, columns left-to-right
  const { glyphWidth } = settings
  if (glyphWidth <= 0) return empty
  const bytesPerCol = Math.ceil(glyphHeight / 8)
  const srcBytesPerGlyph = glyphWidth * bytesPerCol
  const outBpr = Math.ceil(glyphWidth / 8)
  const outBytesPerGlyph = outBpr * glyphHeight
  const totalGlyphs = Math.floor(dataLen / srcBytesPerGlyph)
  const out = new Uint8Array(totalGlyphs * outBytesPerGlyph)

  for (let g = 0; g < totalGlyphs; g++) {
    const srcBase = headerSkip + g * srcBytesPerGlyph
    const dstBase = g * outBytesPerGlyph
    for (let col = 0; col < glyphWidth; col++) {
      const srcCol = bottomToTop ? (glyphWidth - 1 - col) : col
      for (let byteIdx = 0; byteIdx < bytesPerCol; byteIdx++) {
        let byte = raw[srcBase + srcCol * bytesPerCol + byteIdx]
        if (lsbFirst) byte = reverseBits(byte)
        if (invert) byte ^= 0xFF
        for (let bit = 0; bit < 8; bit++) {
          const row = byteIdx * 8 + bit
          if (row >= glyphHeight) break
          if (byte & (0x80 >> bit)) {
            out[dstBase + row * outBpr + (col >> 3)] |= 0x80 >> (col & 7)
          }
        }
      }
    }
  }

  return { fontData: out, outBytesPerRow: outBpr, effectiveWidth: glyphWidth, effectiveHeight: glyphHeight, totalGlyphs, srcBytesPerGlyph }
}

function drawPreview(
  canvas: HTMLCanvasElement,
  fontData: Uint8Array,
  color: FontColor | undefined,
  glyphWidth: number,
  glyphHeight: number,
  activeStart: number,
  activeEnd: number,
  bytesPerRow: number,
  zoom: number,
  availableWidth: number,
) {
  const cellW = (glyphWidth + 1) * zoom
  const cellH = (glyphHeight + 1) * zoom
  const cols = Math.max(1, Math.floor((availableWidth - zoom) / cellW))
  const rows = Math.min(Math.ceil(fontData.length / (bytesPerRow * glyphHeight) / cols), Math.floor(MAX_PREVIEW_HEIGHT / cellH))
  const totalGlyphs = Math.min(Math.floor(fontData.length / (bytesPerRow * glyphHeight)), rows * cols)
  const cw = cols * cellW + zoom
  const ch = rows * cellH + zoom

  canvas.width = cw
  canvas.height = ch
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#f3f4f6'
  ctx.fillRect(0, 0, cw, ch)

  const bytesPerGlyph = bytesPerRow * glyphHeight

  for (let g = 0; g < totalGlyphs; g++) {
    const col = g % cols
    const row = Math.floor(g / cols)
    const ox = col * cellW + zoom
    const oy = row * cellH + zoom
    const active = g >= activeStart && g < activeEnd

    // Background
    ctx.fillStyle = active ? '#fff' : '#f3f4f6'
    ctx.fillRect(ox, oy, glyphWidth * zoom, glyphHeight * zoom)

    // Pixels
    ctx.fillStyle = active ? '#000' : '#c0c0c0'
    drawGlyphToCtx(ctx, fontData, g * bytesPerGlyph, glyphWidth, glyphHeight, bytesPerRow, ox, oy, zoom, zoom, color)
  }
}

export function copyGlyphWindow(fontData: Uint8Array, startGlyph: number, glyphCount: number, bytesPerGlyph: number): Uint8Array {
  const out = new Uint8Array(glyphCount * bytesPerGlyph)
  const startByte = startGlyph * bytesPerGlyph
  const availableBytes = Math.max(0, Math.min(fontData.length, startByte + out.length) - startByte)
  out.set(fontData.subarray(startByte, startByte + availableBytes))
  return out
}

export function activeGlyphCount(totalGlyphs: number, requested: number): number {
  return requested > 0 ? Math.min(requested, totalGlyphs) : totalGlyphs
}

export function RawImportDialog({ file, onClose }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const [raw, setRaw] = useState<Uint8Array | null>(null)
  const [settings, setSettings] = useState<RawSettings>({
    layout: 'bits',
    tilesWide: 1,
    tilesHigh: 1,
    headerSkip: 0,
    bytesPerRow: 1,
    glyphWidth: 8,
    glyphHeight: 8,
    numChars: 96,
    columnMajor: false,
    lsbFirst: false,
    bottomToTop: false,
    invert: false,
    startChar: 32,
  })
  const [zoom, setZoom] = useState(2)
  const [codepage, setCodepage] = useState<Charset>('iso8859_1')
  const [loadError, setLoadError] = useState<string | null>(null)

  function setTiles(change: Partial<Pick<RawSettings, 'tilesWide' | 'tilesHigh'>>) {
    setSettings(s => {
      const next = { ...s, ...change }
      const start = (of: RawSettings) => tileStartChar(activeGlyphCount(
        Math.floor(((raw?.length ?? 0) - of.headerSkip) / glyphTileBytes(tileGrid(of))), of.numChars))
      // Follow the number of glyphs until the user picks a start
      return s.startChar === start(s) ? { ...next, startChar: start(next) } : next
    })
  }

  function handleCodepageChange(cs: Charset) {
    setCodepage(cs)
    const range = CHARSETS[cs].range
    if (range) {
      setSettings(s => ({ ...s, startChar: range[0], numChars: range[1] - range[0] + 1 }))
    }
  }

  useEffect(() => {
    setLoadError(null)
    file.arrayBuffer()
      .then(buf => {
        const bytes = new Uint8Array(buf)
        const found = detectTiles(file.name, bytes)
        if (found) setSettings(s => ({ ...s, layout: found.layout, headerSkip: found.skip, numChars: found.tiles, startChar: tileStartChar(found.tiles) }))
        setRaw(bytes)
      })
      .catch(() => setLoadError(`Could not read file: ${file.name}`))
  }, [file])

  const tiled = settings.layout !== 'bits'
  const result: RawGlyphs = raw ? convertAllGlyphs(raw, settings)
    : { fontData: new Uint8Array(0), outBytesPerRow: 0, effectiveWidth: 0, effectiveHeight: settings.glyphHeight, totalGlyphs: 0, srcBytesPerGlyph: 0 }
  const glyphHeight = result.effectiveHeight
  const glyphWidth = result.effectiveWidth || (settings.columnMajor ? settings.glyphWidth : settings.bytesPerRow * 8)
  const bytesPerRow = result.outBytesPerRow || Math.ceil(glyphWidth / 8)
  const outBytesPerGlyph = bytesPerRow * glyphHeight

  // Active window: numChars determines how many leading glyphs are imported (the rest are faded)
  const activeCount = activeGlyphCount(result.totalGlyphs, settings.numChars)
  const availableAfterSkip = result.totalGlyphs
  const activeStart = 0
  const activeEnd = activeCount
  const maxSkip = Math.max(0, (raw?.length ?? 0) - 1)

  // Draw preview
  useEffect(() => {
    const canvas = canvasRef.current
    const scroll = scrollRef.current
    if (!canvas || !scroll || result.totalGlyphs === 0) return
    const availableWidth = scroll.clientWidth
    drawPreview(canvas, result.fontData, result.color, glyphWidth, glyphHeight, activeStart, activeEnd, bytesPerRow, zoom, availableWidth)
  }, [raw, settings, zoom, result.totalGlyphs, activeStart, activeEnd])

  function handleImport() {
    if (!raw || activeCount === 0) return
    if (settings.layout !== 'bits') {
      // Read the chosen tiles alone, so shades elsewhere in the file don't matter
      const end = settings.headerSkip + activeCount * result.srcBytesPerGlyph
      const font = readTiles(raw.subarray(settings.headerSkip, end), settings.layout, tileGrid(settings), settings.invert)
      openFont(font.fontData, file.name, settings.startChar, glyphWidth, glyphHeight, {
        charset: codepage, color: font.color, meta: { format: TILE_NAMES[settings.layout], properties: {} },
      })
      onClose()
      return
    }
    const activeData = copyGlyphWindow(result.fontData, activeStart, activeCount, outBytesPerGlyph)
    openFont(
      activeData,
      file.name,
      settings.startChar,
      glyphWidth,
      glyphHeight,
      { charset: codepage },
    )
    onClose()
  }

  return (
    <DialogOverlay onClose={onClose} label="Import RAW Binary">
      <form noValidate onSubmit={submitFields(handleImport)} class="bg-white rounded-lg shadow-2xl border border-gray-300 flex flex-col gap-2 max-h-[90vh]" style={{ width: 900 }}>
        <DialogHeader title="Import RAW Binary" />
        <div class="px-4 flex flex-col gap-2 flex-1 min-h-0">
        <div class="flex items-center gap-2">
          <span class="text-xs text-gray-500">{file.name}{raw ? ` (${raw.length} bytes)` : ''}</span>
          <div class="ml-auto">
            <ZoomControl value={zoom} onChange={setZoom} />
          </div>
        </div>

        {/* Settings */}
        <ControlGroup surface="row" layout="settings" label="RAW import settings">
          <Select label="Pixel format" value={settings.layout} options={LAYOUTS}
            onChange={layout => setSettings(s => ({ ...s, layout }))} />
          <div class="relative flex items-start gap-1">
            <NumberField label="Skip" unit="bytes" value={settings.headerSkip} onChange={v => setSettings(s => ({ ...s, headerSkip: v }))} min={0} max={maxSkip} />
            <Dropdown label="Scrub skip offset" icon={<ChartNoAxesColumn />} iconOnly>
              {close => (
                <div class="px-3 py-2 w-72">
                  <RangeField label="Skip offset" min={0} max={maxSkip} value={settings.headerSkip}
                    formatted={`${settings.headerSkip} bytes`} onPointerUp={close}
                    onChange={v => setSettings(s => ({ ...s, headerSkip: v }))} />
                </div>
              )}
            </Dropdown>
          </div>
          {tiled ? <>
            <NumberField key="wide" label="Tiles wide" value={settings.tilesWide} onChange={tilesWide => setTiles({ tilesWide })} min={1} max={8} />
            <NumberField key="high" label="Tiles high" value={settings.tilesHigh} onChange={tilesHigh => setTiles({ tilesHigh })} min={1} max={8} />
          </> : settings.columnMajor
            ? <NumberField key="pixels" label="Width" unit="px" value={settings.glyphWidth} onChange={v => setSettings(s => ({ ...s, glyphWidth: v }))} min={1} max={64} />
            : <NumberField key="bytes" label="Bytes/row" value={settings.bytesPerRow} onChange={v => setSettings(s => ({ ...s, bytesPerRow: v }))} min={1} max={8} />
          }
          {!tiled && <NumberField label="Height" unit="px" value={settings.glyphHeight} onChange={v => setSettings(s => ({ ...s, glyphHeight: v }))} min={1} max={64} />}
          <NumberField label="Start char" value={settings.startChar} onChange={v => setSettings(s => ({ ...s, startChar: v }))} min={0} max={255} />
          <NumberField label="Chars" value={Math.min(settings.numChars, availableAfterSkip)} onChange={v => setSettings(s => ({ ...s, numChars: v }))} min={0} max={availableAfterSkip} />
          <ControlDivider />
          <ControlGroup label="Pixel and byte order">
            <Button icon={<Contrast />} label="Invert pixels" pressed={settings.invert}
              onClick={() => setSettings(s => ({ ...s, invert: !s.invert }))} />
            {tiled ? (settings.tilesWide > 1 && settings.tilesHigh > 1 &&
              <Button title={settings.columnMajor ? 'Tiles run down each column (click for along each row)' : 'Tiles run along each row (click for down each column)'}
                onClick={() => setSettings(s => ({ ...s, columnMajor: !s.columnMajor }))}
              >{settings.columnMajor ? 'VERT' : 'HORZ'}</Button>
            ) : <>
            <Button title={settings.lsbFirst ? "LSB first (click for MSB)" : "MSB first (click for LSB)"}
              onClick={() => setSettings(s => ({ ...s, lsbFirst: !s.lsbFirst }))}
            >{settings.lsbFirst ? 'LSB' : 'MSB'}</Button>
            <Button title={settings.columnMajor ? "Column-major / vertical (click for horizontal)" : "Row-major / horizontal (click for vertical)"}
              onClick={() => setSettings(s => ({ ...s, columnMajor: !s.columnMajor }))}
            >{settings.columnMajor ? 'VERT' : 'HORZ'}</Button>
            <Button title={settings.columnMajor
                ? (settings.bottomToTop ? "Right to left (click for left to right)" : "Left to right (click for right to left)")
                : (settings.bottomToTop ? "Bottom to top (click for top to bottom)" : "Top to bottom (click for bottom to top)")}
              onClick={() => setSettings(s => ({ ...s, bottomToTop: !s.bottomToTop }))}
            >{settings.columnMajor ? (settings.bottomToTop ? 'RTL' : 'LTR') : (settings.bottomToTop ? 'BTT' : 'TTB')}</Button>
            </>}
          </ControlGroup>
          <ControlDivider />
          <CharsetSelect value={codepage} onChange={handleCodepageChange} />
        </ControlGroup>

        {/* Preview */}
        <div ref={scrollRef} class="overflow-auto border border-gray-200 rounded bg-gray-100 flex-1 min-h-0">
          {raw ? (
            result.totalGlyphs > 0 ? (
              <canvas
                ref={canvasRef}
                class="block"
                style={{ imageRendering: 'pixelated' }}
              />
            ) : (
              <div class="flex items-center justify-center h-32">
                <span class="text-gray-400">No glyphs (file too small or settings incorrect)</span>
              </div>
            )
          ) : loadError ? (
            <div class="flex items-center justify-center h-32 px-4 text-center">
              <span class="text-red-500 text-sm">{loadError}</span>
            </div>
          ) : (
            <div class="flex items-center justify-center h-32">
              <span class="text-gray-400">Loading...</span>
            </div>
          )}
        </div>
        </div>
        <DialogActions>
          <span class="text-xs text-gray-500">
            {activeCount} of {result.totalGlyphs} glyphs &middot; {glyphWidth}&times;{glyphHeight}px
            {raw && result.srcBytesPerGlyph > 0 && <> &middot; {raw.length - result.totalGlyphs * result.srcBytesPerGlyph} bytes unused</>}
          </span>
          <div class="ml-auto" />
          <Button onClick={onClose}>Cancel</Button>
          <Button intent="primary" type="submit"
            disabled={activeCount === 0}
          >Import {activeCount > 0 ? `${activeCount} glyphs` : ''}</Button>
        </DialogActions>
      </form>
    </DialogOverlay>
  )
}
