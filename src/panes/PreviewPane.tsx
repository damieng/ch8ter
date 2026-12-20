import { Button, Select } from '../components/Controls'
import { useState, useRef, useEffect, useLayoutEffect, useMemo, useCallback } from 'preact/hooks'
import { Download } from 'lucide-preact'
import { fonts, storedPreviews, updatePreviewSettings, glyphAdvance } from '../store'
import { isFixedWidth } from '../unicodeRanges'
import { glyphCodeForChar } from '../charsets'
import { sampleTexts } from '../sampleTexts'
import { COLOR_SYSTEMS } from '../colorSystems'
import { wrapText, wrapTextProportional, cursorPosition, selectedCells, offsetAtPoint, wordBounds as wordBoundsIn } from '../textLayout'
import { renderText } from '../previewRenderer'
import { bpr } from '../bitUtils'
import { ColorSwatch } from '../components/ColorSwatch'
import { ZoomControl } from '../components/ZoomControl'

interface Props {
  previewId: string
  initialFontId: string
}

export function PreviewPane({ previewId, initialFontId }: Props) {
  const stored = storedPreviews.value.find(s => s.id === previewId)
  const [selectedFontId, setSelectedFontId] = useState(stored?.selectedFontId ?? initialFontId)
  const [textKey, setTextKey] = useState(stored?.textKey ?? '0-0')
  const [zoom, setZoom] = useState(stored?.zoom ?? 2)
  const rawSysIdx = stored?.systemIdx ?? COLOR_SYSTEMS.findIndex(s => s.name === 'Sinclair ZX Spectrum')
  const initSysIdx = rawSysIdx >= 0 && rawSysIdx < COLOR_SYSTEMS.length ? rawSysIdx : 0
  const [systemIdx, setSystemIdx] = useState(initSysIdx)
  const [fg, setFg] = useState(stored?.fg ?? COLOR_SYSTEMS[initSysIdx >= 0 ? initSysIdx : 0].fg)
  const [bg, setBg] = useState(stored?.bg ?? COLOR_SYSTEMS[initSysIdx >= 0 ? initSysIdx : 0].bg)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const [focused, setFocused] = useState(false)
  const [cursorVisible, setCursorVisible] = useState(true)
  /** Bumped on every caret/selection move so the canvas redraws even when
   *  the blink state doesn't change (setCursorVisible(true) is a no-op). */
  const [selectionTick, setSelectionTick] = useState(0)
  const dragging = useRef(false)
  const dragAnchor = useRef(0)
  const clickCount = useRef(0)
  const lastClickTime = useRef(0)

  const allFonts = fonts.value
  const font = allFonts.find(f => f.id === selectedFontId) ?? allFonts[0]
  const proportional = font?.spacing.value === 'proportional'
  const system = COLOR_SYSTEMS[systemIdx]

  const initialText = useMemo(() => {
    const [gi, ii] = textKey.split('-').map(Number)
    return sampleTexts[gi]?.items[ii]?.text ?? ''
  }, [textKey])

  const [text, setText] = useState(initialText)

  useEffect(() => {
    setText(initialText)
    if (textareaRef.current) {
      textareaRef.current.value = initialText
      textareaRef.current.selectionStart = 0
      textareaRef.current.selectionEnd = 0
    }
  }, [initialText])

  const gw = font?.glyphWidth.value ?? 8
  const gh = font?.glyphHeight.value ?? 8

  useEffect(() => {
    updatePreviewSettings(previewId, {
      selectedFontId, textKey, zoom, systemIdx, fg, bg, fontId: initialFontId, lineHeight: gh,
    })
  }, [selectedFontId, textKey, zoom, systemIdx, fg, bg, gh])

  const [cols, setCols] = useState(32)

  // Measure container synchronously before first paint so cols is correct
  // from the start (avoids a blank-canvas flash on initial load).
  useLayoutEffect(() => {
    if (containerRef.current) {
      const cw = containerRef.current.clientWidth - 24
      const cellSize = gw * zoom
      setCols(Math.max(10, Math.floor(cw / cellSize)))
    }
  }, [zoom, gw])

  // Track ongoing resizes asynchronously via ResizeObserver.
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const obs = new ResizeObserver(() => {
      const cw = el.clientWidth - 24
      const cellSize = gw * zoom
      setCols(Math.max(10, Math.floor(cw / cellSize)))
    })
    obs.observe(el)
    return () => obs.disconnect()
  }, [zoom, gw])

  useEffect(() => {
    if (!focused) return
    setCursorVisible(true)
    const interval = setInterval(() => setCursorVisible(v => !v), 530)
    return () => clearInterval(interval)
  }, [focused])

  const resetBlink = useCallback(() => {
    setCursorVisible(true)
    setSelectionTick(t => t + 1)
  }, [])


  const selStart = textareaRef.current?.selectionStart ?? 0
  const selEnd = textareaRef.current?.selectionEnd ?? 0

  // Preview text is Unicode, mapped to glyphs through the previewed font's
  // own codepage; subscribe so changing it re-lays-out and redraws
  const activeCharset = font?.charset.value

  const wrapResult = useMemo(() => {
    if (!proportional || !font) {
      return wrapText(text, cols)
    }
    const start = font.startChar.value
    const cs = font.charset.value
    const rowBytes = bpr(gw)
    const bpg = gh * rowBytes
    const data = font.fontData.value
    const gc = data && bpg > 0 ? Math.floor(data.length / bpg) : 0
    const maxPixelWidth = cols * gw
    return wrapTextProportional(text, maxPixelWidth, (ch) => {
      const gi = glyphCodeForChar(ch, cs) - start
      if (isFixedWidth(ch.codePointAt(0)!)) return gw
      return (gi >= 0 && gi < gc) ? glyphAdvance(font, gi) : gw
    })
  }, [text, cols, proportional, font?.fontData.value, font?.glyphMeta.value, font?.startChar.value, gw, gh, activeCharset])

  const { lines: wrappedLines, offsets, attrs } = wrapResult
  const cursorPos = focused ? cursorPosition(offsets, selStart, text.length) : null
  const selected = focused ? selectedCells(offsets, selStart, selEnd) : new Set<string>()

  const renderCanvas = useCallback(() => {
    if (!canvasRef.current || !font) return
    renderText({
      canvas: canvasRef.current,
      font,
      lines: wrappedLines,
      attrs,
      scale: zoom,
      cols,
      fg,
      bg,
      cursorPos,
      showCursor: cursorVisible,
      selected,
      proportional,
      lineHeight: gh,
    })
  }, [font, wrappedLines, attrs, zoom, cols, fg, bg, cursorPos, cursorVisible, selected, proportional, gh, selectionTick, activeCharset])

  // Normal reactive render
  useEffect(renderCanvas, [renderCanvas])

  function hitTest(clientX: number, clientY: number): number {
    if (!canvasRef.current) return 0
    const rect = canvasRef.current.getBoundingClientRect()

    // Proportional fonts advance per glyph, so measure each character there;
    // monospace uses the fixed cell width and needs no measuring function.
    let advanceOf: ((ch: string) => number) | undefined
    if (proportional) {
      const start = font?.startChar.value ?? 32
      const rowBytes = bpr(gw)
      const bpg = gh * rowBytes
      const data = font?.fontData.value
      const gc = data && bpg > 0 ? Math.floor(data.length / bpg) : 0
      const cs = font?.charset.value ?? 'zx'
      advanceOf = (ch: string) => {
        if (isFixedWidth(ch.codePointAt(0)!)) return gw
        const gi = glyphCodeForChar(ch, cs) - start
        return (font && gi >= 0 && gi < gc) ? glyphAdvance(font, gi) : gw
      }
    }

    return offsetAtPoint({
      x: clientX - rect.left,
      y: clientY - rect.top,
      lines: wrappedLines,
      offsets,
      glyphWidth: gw,
      zoom,
      lineHeight: gh,
      advanceOf,
      text,
    })
  }

  function wordBounds(offset: number): [number, number] {
    return wordBoundsIn(text, offset)
  }

  function handleCanvasMouseDown(e: MouseEvent) {
    if (!textareaRef.current) return
    e.preventDefault()
    if (e.button !== 0) {
      textareaRef.current.focus()
      return
    }
    const ta = textareaRef.current
    const now = Date.now()
    const offset = hitTest(e.clientX, e.clientY)

    if (now - lastClickTime.current < 400) {
      clickCount.current++
    } else {
      clickCount.current = 1
    }
    lastClickTime.current = now

    if (clickCount.current >= 3) {
      ta.selectionStart = 0
      ta.selectionEnd = text.length
      clickCount.current = 0
    } else if (clickCount.current === 2) {
      const [ws, we] = wordBounds(offset)
      ta.selectionStart = ws
      ta.selectionEnd = we
      dragAnchor.current = ws
    } else {
      ta.selectionStart = ta.selectionEnd = offset
      dragAnchor.current = offset
      dragging.current = true
    }

    ta.focus()
    resetBlink()
    handleSelectionChange()
  }

  // Keep a ref to the latest hitTest so drag-selection always maps clicks
  // using the current line layout even when text/cols/zoom are unchanged
  // (e.g. after glyph edits re-wrap the lines).
  const hitTestRef = useRef(hitTest)
  hitTestRef.current = hitTest

  useEffect(() => {
    function onMouseMove(e: MouseEvent) {
      if (!dragging.current || !textareaRef.current) return
      const offset = hitTestRef.current(e.clientX, e.clientY)
      const anchor = dragAnchor.current
      textareaRef.current.selectionStart = Math.min(anchor, offset)
      textareaRef.current.selectionEnd = Math.max(anchor, offset)
      handleSelectionChange()
    }
    function onMouseUp() {
      dragging.current = false
    }
    document.addEventListener('mousemove', onMouseMove)
    document.addEventListener('mouseup', onMouseUp)
    return () => {
      document.removeEventListener('mousemove', onMouseMove)
      document.removeEventListener('mouseup', onMouseUp)
    }
  }, [text, cols, zoom])

  function handleExportPreviewPng() {
    const canvas = canvasRef.current
    if (!canvas || !font) return
    // Snapshot without cursor or selection highlight
    renderText({
      canvas,
      font,
      lines: wrappedLines,
      attrs,
      scale: zoom,
      cols,
      fg,
      bg,
      cursorPos: null,
      showCursor: false,
      selected: new Set<string>(),
      proportional,
      lineHeight: gh,
    })
    canvas.toBlob(blob => {
      if (blob) {
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = font.fileName.value.replace(/\.[a-zA-Z0-9]+$/i, '') + '-preview.png'
        a.click()
        URL.revokeObjectURL(url)
      }
      renderCanvas()
    }, 'image/png')
  }

  function handleTextareaInput() {
    if (textareaRef.current) {
      setText(textareaRef.current.value)
      resetBlink()
    }
  }

  function handleSelectionChange() {
    resetBlink()
  }

  useEffect(() => {
    function onSelectionChange() {
      if (document.activeElement === textareaRef.current) {
        resetBlink()
      }
    }
    document.addEventListener('selectionchange', onSelectionChange)
    return () => document.removeEventListener('selectionchange', onSelectionChange)
  }, [])

  return (
    <div class="flex flex-col h-full">
      <div data-surface="preview" class="control-group px-3 py-2 border-b border-gray-200 bg-gray-50 shrink-0">
        <Select label="Preview font" value={selectedFontId}
          onChange={(e) => setSelectedFontId((e.target as HTMLSelectElement).value)}
        >
          {allFonts.map(f => (
            <option key={f.id} value={f.id}>{f.fileName.value}</option>
          ))}
        </Select>
        <Select label="Sample text" value={textKey}
          onChange={(e) => setTextKey((e.target as HTMLSelectElement).value)}
        >
          {sampleTexts.map((group, gi) => (
            <optgroup key={gi} label={group.group}>
              {group.items.map((item, ii) => (
                <option key={`${gi}-${ii}`} value={`${gi}-${ii}`}>{item.name}</option>
              ))}
            </optgroup>
          ))}
        </Select>
        <ColorSwatch
          fg={fg}
          bg={bg}
          palette={system.palette}
          systems={COLOR_SYSTEMS}
          systemIdx={systemIdx}
          onFgPick={(c) => setFg(c)}
          onBgPick={(c) => setBg(c)}
          onSystemChange={(idx) => {
            setSystemIdx(idx)
            setFg(COLOR_SYSTEMS[idx].fg)
            setBg(COLOR_SYSTEMS[idx].bg)
          }}
        />
        <div class="ml-auto control-group">
          <Button icon={<Download />} onClick={handleExportPreviewPng} label="Export preview as PNG" />
          <ZoomControl value={zoom} onChange={setZoom} max={8} />
        </div>
      </div>
      <div
        ref={containerRef}
        class="flex-1 overflow-auto p-3 relative"
        style={{ backgroundColor: bg }}
      >
        <canvas
          ref={canvasRef}
          class="block cursor-text"
          style={{ imageRendering: 'pixelated' }}
          onMouseDown={handleCanvasMouseDown}
        />
        <textarea
          ref={textareaRef}
          class="absolute opacity-0 pointer-events-none"
          style={{ top: 0, left: 0, width: 1, height: 1 }}
          onInput={handleTextareaInput}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
        />
      </div>
    </div>
  )
}
