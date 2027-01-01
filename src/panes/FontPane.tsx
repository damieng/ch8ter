import { Button, ControlGroup } from '../components/Controls'
import { useState, useRef, useEffect } from 'preact/hooks'
import { createPortal } from 'preact/compat'
import { MetricsIcon, PreviewIcon } from '../components/icons'
import { type FontInstance, glyphCount, bytesPerGlyph, activeFontId, openPreview, openGlyphEditor, recordGlyphClick, completeGlyphDoubleClick, fontHasVisibleWindow, charCodeFromKey, glyphToText, CHARSETS, charsetGlyphFilter } from '../store'
import { selectGlyph, selectAll } from '../selection'
import { shiftUp, shiftDown, shiftLeft, shiftRight } from '../glyphTransforms'
import { visibleGlyphIndices } from '../glyphVisibility'
import { execClearGlyph, execDeleteSelection, execPasteGlyph, execTransformGlyph, isEditing, undo, redo } from '../undoHistory'
import { COLOR_SYSTEMS } from '../colorSystems'
import { GlyphTile } from '../components/GlyphTile'
import { historyKey, isDeleteKey, modKey } from '../shortcuts'
import { isDialogOpen } from '../components/DialogOverlay'
import { SaveBar } from '../components/Toolbar'
import { ToolsDropdown } from '../components/ToolsDropdown'
import { SelectDropdown } from '../components/SelectDropdown'
import { FilterDropdown } from '../components/FilterDropdown'
import { PaletteDropdown } from '../components/PaletteDropdown'
import { ZoomControl } from '../components/ZoomControl'
import { MetricsDialog } from '../dialogs/MetricsDialog'

function ZoomDropdown({ font }: { font: FontInstance }) {
  return <ZoomControl value={font.gridZoom.value} onChange={(v) => { font.gridZoom.value = v }} />
}

function SizeButton({ font }: { font: FontInstance }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button icon={<MetricsIcon />} title="Glyph metrics" onClick={() => setOpen(true)}>
        {font.glyphWidth.value}×{font.glyphHeight.value}
      </Button>
      {open && createPortal(
        <MetricsDialog font={font} onClose={() => setOpen(false)} />,
        document.body,
      )}
    </>
  )
}

function PreviewButton({ font }: { font: FontInstance }) {
  function handleClick() {
    const cs = CHARSETS[font.charset.value]
    const sysIdx = cs?.colorSystem
      ? COLOR_SYSTEMS.findIndex(s => s.name === cs.colorSystem)
      : -1
    openPreview(font.id, sysIdx >= 0 ? sysIdx : undefined)
  }

  return (
    <Button icon={<PreviewIcon />} onClick={handleClick}>Preview</Button>
  )
}

interface Props {
  font: FontInstance
}

export function FontPane({ font }: Props) {
  const hideEmpty = font.hideEmpty.value
  const hideOutOfRange = font.hideOutOfRange.value
  const count = glyphCount(font)
  const zoomLevel = font.gridZoom.value
  const tileSize = Math.max(font.glyphWidth.value, font.glyphHeight.value) * zoomLevel

  // Tile dimensions: canvas + border-2 (2px each side) + p-0.5 (1px each side)
  const gw = font.glyphWidth.value
  const gh = font.glyphHeight.value
  const maxDim = Math.max(gw, gh)
  const canvasW = Math.round(tileSize * gw / maxDim)
  const canvasH = Math.round(tileSize * gh / maxDim)
  const border = 4 // border-2 = 2px * 2 sides
  const pad = 2    // p-0.5 = 1px * 2 sides
  const labelHeight = 20 // text-sm leading-tight + mt-0.5
  const gap = 2
  const tileOuterW = canvasW + border + pad + gap
  const tileOuterH = canvasH + border + pad + labelHeight + gap

  const gridNavRef = useRef({ cols: 0, visibleIndices: [] as number[], visibleCount: 0 })
  const scrollRef = useRef<HTMLDivElement>(null)
  const [scrollTop, setScrollTop] = useState(0)
  const [viewHeight, setViewHeight] = useState(400)
  const [viewWidth, setViewWidth] = useState(600)
  const rafRef = useRef(0)

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const update = () => {
      const w = el.clientWidth
      const h = el.clientHeight
      setViewWidth(prev => prev !== w ? w : prev)
      setViewHeight(prev => prev !== h ? h : prev)
    }
    const throttledUpdate = () => {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = requestAnimationFrame(update)
    }
    const onScroll = () => setScrollTop(el.scrollTop)
    el.addEventListener('scroll', onScroll, { passive: true })
    const obs = new ResizeObserver(throttledUpdate)
    obs.observe(el)
    update()
    return () => { el.removeEventListener('scroll', onScroll); obs.disconnect(); cancelAnimationFrame(rafRef.current) }
  }, [])

  // Reset scroll position when font changes so tiles are visible immediately
  useEffect(() => {
    const el = scrollRef.current
    if (el) {
      el.scrollTop = 0
      setScrollTop(0)
    }
  }, [font.id])

  // Build index of visible glyph indices (hide empty only — charset filter used for muting labels)
  const data = font.fontData.value
  const bpg = bytesPerGlyph(font)
  const csFilter = charsetGlyphFilter(font)
  const visibleIndices = visibleGlyphIndices({
    fontData: data,
    bytesPerGlyph: bpg,
    count,
    startChar: font.startChar.value,
    hideEmpty,
    hideOutOfRange,
    inCharset: csFilter,
    populated: font.populatedGlyphs.value,
    glyphMeta: font.glyphMeta.value,
  })
  const visibleCount = visibleIndices.length

  const cols = tileOuterW > 0 ? Math.max(1, Math.floor((viewWidth - gap) / tileOuterW)) : 1
  const rows = Math.ceil(visibleCount / cols)
  const totalHeight = rows * tileOuterH + gap
  gridNavRef.current = { cols, visibleIndices, visibleCount }

  // Visible row range
  const startRow = Math.max(0, Math.floor(scrollTop / tileOuterH) - 1)
  const endRow = Math.min(rows, Math.ceil((scrollTop + viewHeight) / tileOuterH) + 1)

  // Build visible tiles
  const selectedSet = font.selectedGlyphs.value
  const activeIdx = font.lastClickedGlyph.value
  const visibleTiles = []
  for (let row = startRow; row < endRow; row++) {
    for (let col = 0; col < cols; col++) {
      const slot = row * cols + col
      if (slot >= visibleCount) break
      const i = visibleIndices[slot]
      visibleTiles.push(
        <div
          key={i}
          style={{
            position: 'absolute',
            left: `${gap + col * tileOuterW}px`,
            top: `${gap + row * tileOuterH}px`,
          }}
        >
          <GlyphTile
            font={font}
            index={i}
            size={tileSize}
            selected={selectedSet.has(i)}
            active={i === activeIdx}
            muted={csFilter != null && !csFilter(i)}
            onClick={(e: MouseEvent) => {
              const plain = !e.shiftKey && !modKey(e)
              // First click of a (double-)click: remember what the tracking
              // editor was showing, so a double-click can leave it pinned there.
              if (e.detail <= 1) {
                recordGlyphClick(font, e.clientX, e.clientY, font.lastClickedGlyph.value, font.editorOpen.value)
              }
              selectGlyph(font, i, e.shiftKey, modKey(e))
              activeFontId.value = font.id
              if (plain && e.detail === 2) {
                if (!completeGlyphDoubleClick(font, e.clientX, e.clientY)) openGlyphEditor(font)
              } else if (plain) {
                openGlyphEditor(font)
              }
            }}
          />
        </div>
      )
    }
  }

  // Jump to glyph when typing a character (document-level, only when this font is active)
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (activeFontId.value !== font.id) return
      // Don't edit a font the user can't see: all its windows are minimized
      if (!fontHasVisibleWindow(font)) return
      // Nor one behind a dialog, or while the mouse is still changing it
      if (isDialogOpen() || isEditing(font)) return
      const target = e.target as HTMLElement
      if (e.defaultPrevented || target.closest('[role="dialog"], [role="combobox"], [data-surface="popup"], [data-surface="desktop"], [data-surface="variant"]')) return
      const tag = target.tagName
      if (tag === 'BUTTON' && (e.key === ' ' || e.key === 'Enter')) return
      const mod = modKey(e)
      // Choosing a tool or color leaves its radio button focused, which has no use for shortcuts
      const radio = target instanceof HTMLInputElement && target.type === 'radio'
      if ((tag === 'INPUT' && !(radio && mod)) || tag === 'SELECT' || tag === 'TEXTAREA') return

      const active = font.lastClickedGlyph.value
      // toLowerCase so shortcuts work with CapsLock or Shift held (key becomes 'Z')
      const key = e.key.toLowerCase()

      const direction = historyKey(e)
      if (direction) {
        if (direction === 'undo') undo(font)
        else redo(font)
        e.preventDefault()
        return
      }

      if (mod && key === 'a') {
        selectAll(font)
        e.preventDefault()
        return
      }

      if (mod && key === 'c') {
        const text = glyphToText(font, active)
        // Clipboard API is unavailable in non-secure contexts and can reject
        // on denied permission; don't crash the handler or leak rejections.
        try {
          navigator.clipboard?.writeText(text).catch(() => {})
        } catch { /* clipboard unavailable */ }
        e.preventDefault()
        return
      }

      if (mod && key === 'x') {
        const text = glyphToText(font, active)
        try {
          navigator.clipboard?.writeText(text).catch(() => {})
        } catch { /* clipboard unavailable */ }
        execClearGlyph(font, active)
        e.preventDefault()
        return
      }

      if (mod && key === 'v') {
        try {
          navigator.clipboard?.readText().then(text => {
            execPasteGlyph(font, active, text)
          }).catch(() => {})
        } catch { /* clipboard unavailable */ }
        e.preventDefault()
        return
      }

      if (isDeleteKey(e)) {
        execDeleteSelection(font)
        e.preventDefault()
        return
      }

      // Ctrl or Command with an arrow: navigate glyphs in the grid
      if (mod && e.key.startsWith('Arrow')) {
        // Even with nowhere to go, as browsers on a Mac leave the page for Command+Left
        e.preventDefault()
        const nav = gridNavRef.current
        const slot = nav.visibleIndices.indexOf(active)
        if (slot < 0) return
        let newSlot = slot
        if (e.key === 'ArrowRight') newSlot = slot + 1
        else if (e.key === 'ArrowLeft') newSlot = slot - 1
        else if (e.key === 'ArrowDown') newSlot = slot + nav.cols
        else if (e.key === 'ArrowUp') newSlot = slot - nav.cols
        if (newSlot >= 0 && newSlot < nav.visibleCount) {
          selectGlyph(font, nav.visibleIndices[newSlot], false, false)
        }
        return
      }

      // Plain Arrow: shift glyph pixels
      const shiftMap: Record<string, typeof shiftUp> = {
        ArrowUp: shiftUp, ArrowDown: shiftDown,
        ArrowLeft: shiftLeft, ArrowRight: shiftRight,
      }
      if (shiftMap[e.key] && !e.ctrlKey && !e.metaKey) {
        execTransformGlyph(font, active, shiftMap[e.key], 'Shift')
        e.preventDefault()
        return
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return

      const charCode = charCodeFromKey(e.key, font.charset.value)
      if (charCode === null) return

      const idx = charCode - font.startChar.value
      if (idx >= 0 && idx < count) {
        selectGlyph(font, idx, false, false)
        e.preventDefault()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [font, count])

  // Keep a single keyboard stop in the virtualized grid when navigation
  // moves the selection to a different tile.
  useEffect(() => {
    const grid = scrollRef.current
    if (grid?.contains(document.activeElement)) {
      grid.querySelector<HTMLButtonElement>('button[aria-current="true"]')?.focus({ preventScroll: true })
    }
  }, [activeIdx, startRow])

  // Scroll to active glyph when it changes (or when the grid layout changes,
  // e.g. toggling Hide empty re-indexes the grid)
  useEffect(() => {
    const active = font.lastClickedGlyph.value
    if (active < 0 || active >= count || !scrollRef.current) return
    // Read the current visibility state from the ref so the effect does not
    // depend on the per-render visibleIndices array identity
    const nav = gridNavRef.current
    const slot = nav.visibleIndices.indexOf(active)
    if (slot < 0) return
    const row = Math.floor(slot / cols)
    const tileTop = gap + row * tileOuterH
    const tileBottom = tileTop + tileOuterH
    const el = scrollRef.current
    if (tileTop < el.scrollTop) {
      el.scrollTop = tileTop - gap
    } else if (tileBottom > el.scrollTop + el.clientHeight) {
      el.scrollTop = tileBottom - el.clientHeight + gap
    }
  }, [font.lastClickedGlyph.value, cols, hideEmpty, hideOutOfRange])

  return (
    <div class="flex flex-col h-full">
      <div class="mb-3 shrink-0">
        <ControlGroup surface="font" label="Font commands">
          <SaveBar font={font} />
          <ControlGroup label="Selections and tools">
            <SelectDropdown font={font} />
            <ToolsDropdown font={font} />
          </ControlGroup>
          <ControlGroup label="View">
            <SizeButton font={font} />
            <PreviewButton font={font} />
            <FilterDropdown font={font} visibleCount={visibleCount} />
            {font.color.value && <PaletteDropdown font={font} color={font.color.value} />}
          </ControlGroup>
          <div class="ml-auto">
            <ZoomDropdown font={font} />
          </div>
        </ControlGroup>
      </div>
      <div
        ref={scrollRef}
        data-surface="glyph-grid"
        class="flex-1 overflow-auto min-h-16"
      >
        <div style={{ position: 'relative', height: `${totalHeight}px`, width: '100%' }}>
          {visibleTiles}
        </div>
      </div>
    </div>
  )
}
