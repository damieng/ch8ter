import { TransformButtons } from '../components/TransformButtons'
import { Button, Choice, ControlDivider, ControlGroup } from '../components/Controls'
import { PaintColors, holdsEraser, holdsEyedropper, pickPaint, picking } from '../components/PaintColors'
import { useId, useRef, useEffect, useState } from 'preact/hooks'
import type { ComponentType } from 'preact'
import { createPortal } from 'preact/compat'
import { Pencil, PaintBucket } from 'lucide-preact'
import { EllipseToolIcon, type IconProps, LineToolIcon, PropertiesIcon, RectangleToolIcon } from '../components/icons'
import { type FontInstance, buttonPaint, pixelColor, setPixel, glyphAdvance, setGlyphAdvance, completeGlyphDoubleClick } from '../store'
import { beginAdvanceDrag, beginPaintStroke, commitAdvanceDrag, commitPaintStroke, execTransformGlyph } from '../undoHistory'
import { getCharMetrics, Metric } from '../charMetrics'
import { CHECKER_CSS } from '../checkerboard'
import { entryStyle } from '../fontColor'
import { execUsePaint, noteColorUse } from '../palette'
import { mouseButton } from '../shortcuts'
import { linePixels, rectPixels, ellipsePixels, floodFill } from '../glyphShapes'
import { GlyphPropertiesDialog } from '../dialogs/GlyphPropertiesDialog'

type Tool = 'pencil' | 'line' | 'rect' | 'ellipse' | 'fill'

const TOOLS: { id: Tool; icon: ComponentType<IconProps>; label: string }[] = [
  { id: 'pencil', icon: Pencil, label: 'Pencil' },
  { id: 'line', icon: LineToolIcon, label: 'Line' },
  { id: 'rect', icon: RectangleToolIcon, label: 'Rectangle (Shift = filled)' },
  { id: 'ellipse', icon: EllipseToolIcon, label: 'Ellipse (Shift = filled)' },
  { id: 'fill', icon: PaintBucket, label: 'Fill' },
]
/** The mouse buttons that draw, by their number in mouse events. */
const PAINT_BUTTONS = { 0: 'left', 2: 'right' } as const

function shapePixels(tool: Tool, x0: number, y0: number, x1: number, y1: number, filled: boolean): Set<string> {
  if (tool === 'line') return linePixels(x0, y0, x1, y1)
  if (tool === 'rect') return rectPixels(x0, y0, x1, y1, filled)
  return ellipsePixels(x0, y0, x1, y1, filled)
}

/** `glyph` pins the editor to one glyph; omitted, it tracks the font's last-clicked glyph. */
export function GlyphEditor({ font, glyph }: { font: FontInstance; glyph?: number }) {
  const toolGroup = useId()
  // Palette index being painted, 0 to erase, while the button is down
  const painting = useRef<number | null>(null)
  // The mouse button of the stroke, and whether its color was new to the palette
  const stroke = useRef({ button: 0, added: false })
  // Dragging off the grid with the right button would open the browser's menu there
  const blockMenu = useRef(false)
  const draggingGuide = useRef(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const gridRef = useRef<HTMLDivElement>(null)
  const [containerSize, setContainerSize] = useState({ w: 256, h: 256 })

  const color = font.color.value
  const [tool, setTool] = useState<Tool>('pencil')
  const toolRef = useRef(tool)
  toolRef.current = tool
  const [infoOpen, setInfoOpen] = useState(false)
  const [eyedropper, setEyedropper] = useState(false)
  // Shape drag state: start cell, current end cell, and the pixels being
  // previewed (applied to the font only on mouseup, as one undo step)
  const shapeStart = useRef<{ x: number; y: number } | null>(null)
  const shapeEnd = useRef<{ x: number; y: number } | null>(null)
  const previewPixels = useRef<Set<string>>(new Set())
  const [preview, setPreview] = useState<{ pixels: Set<string>; ink: number } | null>(null)

  const idx = glyph ?? font.lastClickedGlyph.value
  const w = font.glyphWidth.value
  const h = font.glyphHeight.value

  // Keep refs so document-level event handlers always see current values
  // without needing to re-register on every render.
  const fontRef = useRef(font)
  fontRef.current = font
  const editorState = useRef({ idx, w, cellSize: 0, gap: 1 })

  // Square cells: fit the largest square cell size into the container
  const gap = 1
  const cellSize = Math.max(1, Math.floor(Math.min(
    (containerSize.w - gap * (w + 1)) / w,
    (containerSize.h - gap * (h + 1)) / h,
  )))
  const gridW = cellSize * w + gap * (w + 1)
  const gridH = cellSize * h + gap * (h + 1)

  editorState.current = { idx, w, cellSize, gap }

  function updateShapePreview(x1: number, y1: number, shift: boolean) {
    const start = shapeStart.current
    if (!start) return
    const t = toolRef.current
    previewPixels.current = shapePixels(t, start.x, start.y, x1, y1, shift && (t === 'rect' || t === 'ellipse'))
    setPreview({ pixels: previewPixels.current, ink: painting.current ?? 0 })
  }

  /** Start a stroke and set the color it paints. Every tool begins here, so that no shortcut can interrupt it. */
  function beginStroke(x: number, y: number, e: MouseEvent): number {
    const ink = strokeColor(x, y, e)
    painting.current = ink
    beginPaintStroke(font, idx)
    return ink
  }

  /** Starting on the button's own color erases it, as do the eraser keys anywhere. */
  function strokeColor(x: number, y: number, e: MouseEvent): number {
    const button = PAINT_BUTTONS[mouseButton(e) as 0 | 2]
    stroke.current = { button: e.button, added: false }
    if (holdsEraser(e) || buttonPaint(font, button) === pixelColor(font, idx, x, y)) return 0
    const { ink, added } = execUsePaint(font, button)
    stroke.current.added = added
    return ink
  }

  function pressCell(x: number, y: number, e: MouseEvent) {
    e.preventDefault()
    // Second press of a double-click on a glyph tile that this editor now covers:
    // open the extra editor rather than painting
    if (completeGlyphDoubleClick(font, e.clientX, e.clientY)) return
    if (!(e.button in PAINT_BUTTONS) || painting.current !== null) return
    blockMenu.current = mouseButton(e) === 2
    const target = picking.value
    if (target) {
      pickPaint(target.font, target.button, font, pixelColor(font, idx, x, y))
      picking.value = null
    } else if (color && holdsEyedropper(e)) {
      pickPaint(font, PAINT_BUTTONS[mouseButton(e) as 0 | 2], font, pixelColor(font, idx, x, y))
    } else handleCell(x, y, e)
  }

  function handleCell(x: number, y: number, e: MouseEvent) {
    const t = toolRef.current
    if (t === 'pencil') {
      const ink = painting.current ?? beginStroke(x, y, e)
      setPixel(font, idx, x, y, ink > 0, ink)
      return
    }
    if (t === 'fill') {
      if (painting.current === null) floodFill(font, idx, x, y, beginStroke(x, y, e))
      return
    }
    // Shape tools: drag to preview, pixels applied on mouseup
    if (shapeStart.current === null) {
      shapeStart.current = { x, y }
      shapeEnd.current = { x, y }
      previewPixels.current = new Set([`${x},${y}`])
      setPreview({ pixels: previewPixels.current, ink: beginStroke(x, y, e) })
    } else {
      shapeEnd.current = { x, y }
      updateShapePreview(x, y, e.shiftKey)
    }
  }

  useEffect(() => {
    // A stroke keeps drawing whatever keys are pressed during it
    function trackEyedropper(e: MouseEvent | KeyboardEvent) {
      setEyedropper(painting.current === null && holdsEyedropper(e))
    }

    function onMouseMove(e: MouseEvent) {
      // The keys can change while another window has the focus
      trackEyedropper(e)
      // The release went to another window
      if (!e.buttons && (draggingGuide.current || painting.current !== null)) finish(e)
      if (!draggingGuide.current) return
      const grid = gridRef.current
      if (!grid) return
      const { idx: curIdx, w: curW, cellSize: curCell, gap: curGap } = editorState.current
      const rect = grid.getBoundingClientRect()
      const x = e.clientX - rect.left
      const col = Math.max(0, Math.min(curW, Math.round(x / (curCell + curGap))))
      setGlyphAdvance(fontRef.current, curIdx, col)
    }

    function endGuideDrag() {
      if (draggingGuide.current) commitAdvanceDrag(fontRef.current)
      draggingGuide.current = false
    }

    function endStroke() {
      if (painting.current === null) return
      const changed = commitPaintStroke(fontRef.current)
      if (changed) noteColorUse(fontRef.current, painting.current)
      // Undoing the stroke takes its new color away too
      if (changed && stroke.current.added) fontRef.current.undoHistory.join()
      painting.current = null
    }

    function onMouseUp(e: MouseEvent) {
      // The stroke goes on when it was another button that came up
      if (painting.current === null || e.button === stroke.current.button) finish(e)
      else endGuideDrag()
    }

    function finish(e: MouseEvent) {
      endGuideDrag()
      if (painting.current !== null) {
        // Shape drag: the previewed pixels are only drawn now
        const start = shapeStart.current
        if (start) {
          const end = shapeEnd.current ?? start
          const pixels = shapePixels(
            toolRef.current, start.x, start.y, end.x, end.y,
            e.shiftKey && (toolRef.current === 'rect' || toolRef.current === 'ellipse'),
          )
          const ink = painting.current
          for (const key of pixels) {
            const [px, py] = key.split(',').map(Number)
            setPixel(fontRef.current, editorState.current.idx, px, py, ink > 0, ink)
          }
        }
        endStroke()
      }
      shapeStart.current = null
      shapeEnd.current = null
      previewPixels.current = new Set()
      setPreview(null)
      trackEyedropper(e)
    }

    // Any later press is free to open the menu again
    function onMouseDown() { blockMenu.current = false }
    function onContextMenu(e: MouseEvent) {
      if (blockMenu.current) e.preventDefault()
      blockMenu.current = false
    }

    document.addEventListener('keydown', trackEyedropper)
    document.addEventListener('keyup', trackEyedropper)
    document.addEventListener('mousemove', onMouseMove)
    document.addEventListener('mouseup', onMouseUp)
    document.addEventListener('mousedown', onMouseDown, { capture: true })
    document.addEventListener('contextmenu', onContextMenu)
    return () => {
      // A window can close while the button is down
      endGuideDrag()
      endStroke()
      document.removeEventListener('keydown', trackEyedropper)
      document.removeEventListener('keyup', trackEyedropper)
      document.removeEventListener('mousedown', onMouseDown, { capture: true })
      document.removeEventListener('contextmenu', onContextMenu)
      document.removeEventListener('mousemove', onMouseMove)
      document.removeEventListener('mouseup', onMouseUp)
    }
  }, [])

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const update = () => setContainerSize({ w: el.clientWidth, h: el.clientHeight })
    const obs = new ResizeObserver(update)
    obs.observe(el)
    update()
    return () => obs.disconnect()
  }, [])

  // Subscribe to paintVersion so we re-render on each in-place pixel edit.
  // fontData signal only fires at commit time (mouseup).
  font.paintVersion.value

  const empty = color ? CHECKER_CSS : '#e2e8f0'

  // The gradient lays a translucent color over the empty cell, not the grid lines
  function inkBackground(index: number) {
    if (!color) return '#1e293b'
    const style = entryStyle(color.palette[index], '#1e293b')
    return `linear-gradient(${style}, ${style}), ${empty}`
  }

  const cells = []
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const previewPixel = preview?.pixels.has(`${x},${y}`) ?? false
      const ink = previewPixel ? preview!.ink : pixelColor(font, idx, x, y)
      cells.push(
        <div
          key={`${x}-${y}`}
          style={{ background: ink ? inkBackground(ink) : previewPixel ? '#f87171' : empty }}
          onMouseDown={(e: MouseEvent) => pressCell(x, y, e)}
          onMouseEnter={(e: MouseEvent) => {
            if (painting.current !== null || shapeStart.current !== null) handleCell(x, y, e)
          }}
        />
      )
    }
  }

  // Determine which guidelines to show based on the current character
  const charCode = font.startChar.value + idx
  const charFlags = getCharMetrics(charCode)

  // Guide sits at top edge of row: row 0 = top of grid, row h = bottom of grid
  function guideY(row: number): number {
    if (row < 0 || row > h) return -1
    if (row === 0) return 0
    if (row === h) return gridH - gap
    return gap + row * (cellSize + gap) - gap
  }

  // Build guideline list: [row, color]
  const guidelines: [number, string][] = []
  const baseline = font.baseline.value

  // Blue guidelines - convert relative-to-baseline values to absolute rows
  if (font.ascender.value >= 0 && (charFlags & Metric.Ascender))
    guidelines.push([baseline - font.ascender.value, '#3b82f6'])
  if (font.capHeight.value >= 0 && (charFlags & Metric.CapHeight))
    guidelines.push([baseline - font.capHeight.value, '#3b82f6'])
  if (font.numericHeight.value >= 0 && (charFlags & Metric.NumHeight))
    guidelines.push([baseline - font.numericHeight.value, '#3b82f6'])
  if (font.xHeight.value >= 0 && (charFlags & Metric.XHeight))
    guidelines.push([baseline - font.xHeight.value, '#3b82f6'])
  // Baseline always shown (red)
  if (baseline >= 0 && baseline <= h)
    guidelines.push([baseline, '#ef4444'])
  // Descender: pixels below baseline
  if (font.descender.value >= 0 && (charFlags & Metric.Descender))
    guidelines.push([baseline + font.descender.value, '#3b82f6'])

  // In proportional spacing mode, show a vertical guide for this glyph's advance width.
  const spacingMode = font.spacing.value
  const advance = spacingMode === 'proportional' ? glyphAdvance(font, idx) : null

  function guideX(col: number): number {
    if (col <= 0) return 0
    if (col >= w) return gridW - gap
    return col * (cellSize + gap)
  }

  return (
    <div class="w-full h-full flex flex-col p-2 gap-2">
      <div class="shrink-0">
        <ControlGroup surface="glyph-tools" label="Drawing tools">
          {TOOLS.map(t => (
            <Choice key={t.id} name={toolGroup} checked={tool === t.id} label={t.label} onChange={() => setTool(t.id)}>
              <t.icon aria-hidden="true" />
            </Choice>
          ))}
          <ControlGroup label="Colors and properties" end>
            {color && <PaintColors font={font} />}
            <ControlDivider />
            <Button label="Glyph properties" icon={<PropertiesIcon />} onClick={() => setInfoOpen(true)} />
          </ControlGroup>
        </ControlGroup>
      </div>
      {infoOpen && createPortal(
        <GlyphPropertiesDialog font={font} glyphIdx={idx} onClose={() => setInfoOpen(false)} />,
        document.body,
      )}
      <div ref={containerRef} class="flex-1 w-full flex items-center justify-center" onContextMenu={e => e.preventDefault()}
        style={{ minHeight: Math.max(64, h * (gap + 1) + gap), minWidth: w * (gap + 1) + gap }}>
        <div
          ref={gridRef}
          class={`relative grid select-none ${picking.value || color && eyedropper ? 'cursor-eyedropper' : 'cursor-crosshair'}`}
          style={{
            width: `${gridW}px`,
            height: `${gridH}px`,
            gridTemplateColumns: `repeat(${w}, ${cellSize}px)`,
            gridTemplateRows: `repeat(${h}, ${cellSize}px)`,
            gap: `${gap}px`,
            backgroundColor: color ? '#7c8798' : '#94a3b8',
            padding: `${gap}px`,
          }}
        >
        {cells}
        {guidelines.map(([row, color], i) => {
          const y = guideY(row)
          if (y < 0) return null
          return (
            <div
              key={i}
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                top: `${y}px`,
                height: `${gap}px`,
                backgroundColor: color,
                boxShadow: `0 0 1px 1px ${color}`,
                pointerEvents: 'none',
              }}
            />
          )
        })}
        {advance != null && (
          <div
            style={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              left: `${guideX(advance)}px`,
              width: `${gap + 4}px`,
              marginLeft: `-2px`,
              backgroundColor: 'transparent',
              cursor: 'ew-resize',
              zIndex: 10,
            }}
            onMouseDown={(e: MouseEvent) => {
              e.stopPropagation()
              e.preventDefault()
              draggingGuide.current = true
              beginAdvanceDrag(font, idx)
            }}
          >
            <div
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: '2px',
                width: `${gap}px`,
                backgroundColor: '#22c55e',
                boxShadow: '0 0 1px 1px #22c55e',
                pointerEvents: 'none',
              }}
            />
          </div>
        )}
        </div>
      </div>
      <TransformButtons apply={(transform, label) =>
        execTransformGlyph(font, glyph ?? font.lastClickedGlyph.value, transform, label)
      } />
    </div>
  )
}
