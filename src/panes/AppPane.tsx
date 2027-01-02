import { pickFile } from "../components/Fields"
import { download } from "../download"
import { useEffect, useRef, useState } from "preact/hooks"
import { signal } from "@preact/signals"
import { createPortal } from "preact/compat"
import { FolderOpen, CircleHelp } from "lucide-preact"
import { NewFontIcon, WorkspaceIcon } from "../components/icons"
import { IS_MAC, shortcutKeys } from "../shortcuts"
import { theme, toggleTheme } from "../theme"
import {
  openFont,
  addContainer,
  createContainerId,
  defaultCharset,
  isCharset,
  sortedCharsets,
  removeAllFontsAndContainers,
  removeUnmodified,
  exportWorkspace,
  importWorkspace,
  fonts,
  arrangeWindows,
  addArchive,
  type ContainerFont,
} from "../store"
import { detectArchive, openArchive, type ArchiveFormat } from "../containers/archive"
import { findFonts } from "../containers/archiveFonts"
import { ISO_HEAD } from "../containers/iso"
import { unpackFile } from "../containers/singleFile"
import { OPEN_ACCEPT } from "../fileTypes"
import { registerFileOpener } from "../fileOpener"
import { autosaveWarning, clearCh8terStorage, parseWorkspaceFile, restoreWarning } from "../persistence"
import { loadFontFile, type FontConversionData } from "../fontLoad"
import { describeOpenedFile, type FontDescriptor, type OpenOutcome } from "../openFile"
import { DialogHeader, DialogActions } from "../components/DialogHeader"
import { DialogOverlay } from "../components/DialogOverlay"
import { parseOpenHash, summarizeLinkOffer, type OpenHashRequest, type LinkOfferSummary } from "../openHash"
import { OpenLinkDialog } from "../dialogs/OpenLinkDialog"
import { readBmFont, buildFontFromPage, isBmFont, isBmFontPage, type PixelSource } from "../fileFormats/bmFontParser"
import { parseTga } from "../fileFormats/tgaParser"
import { imageToData } from "../fileFormats/pngImport"
import { Button, ControlGroup, MenuItem, MenuSeparator, Tabs } from "../components/Controls"
import { NewFontDialog } from "../dialogs/NewFontDialog"
import { PngImportDialog } from "../dialogs/PngImportDialog"
import { RawImportDialog } from "../dialogs/RawImportDialog"
import { FormatChoiceDialog } from "../dialogs/FormatChoiceDialog"
import { ErrorDialog } from "../dialogs/ErrorDialog"
import { ConfirmActionDialog } from "../dialogs/ConfirmActionDialog"
import CHANGELOG from "../change-log.json"
import { Dropdown } from "../components/Dropdown"
import { SubMenu } from "../components/SubMenu"
import { About } from "../components/About"
import { OpenUrlDialog } from "../dialogs/OpenUrlDialog"
import { BackgroundMenu } from "../components/BackgroundMenu"
import { notePress, wasDragged } from "../clickUnlessDragged"
import { decodePng } from "../pngDecode"
import { glyphByteSize } from '../bitUtils'

const APP_VERSION = __APP_VERSION__


async function decompressGz(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const ds = new DecompressionStream("gzip")
  const reader = new Blob([buf]).stream().pipeThrough(ds).getReader()
  const chunks: Uint8Array[] = []
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
  }
  const total = chunks.reduce((s, c) => s + c.length, 0)
  const out = new Uint8Array(total)
  let off = 0
  for (const c of chunks) {
    out.set(c, off)
    off += c.length
  }
  return out.buffer
}

/** File name from the last path segment of a URL, for format detection. */
function urlFileName(url: string): string {
  try {
    const parsed = new URL(url)
    return decodeURIComponent(parsed.pathname.split('/').filter(Boolean).pop() ?? '') || 'download'
  } catch {
    return 'download'
  }
}

const showHelp = signal(false)
const HELP_TABS = [
  { value: 'about', label: 'About' },
  { value: 'shortcuts', label: 'Shortcuts' },
  { value: 'formats', label: 'Formats' },
  { value: 'codepages', label: 'Codepages' },
  { value: 'changelog', label: 'Changelog' },
] as const
/** Fits all the shortcuts. */
const HELP_HEIGHT = 280
const helpTab = signal<typeof HELP_TABS[number]['value']>('about')

const FORMATS: { exts: string; name: string }[] = [
  { exts: '.draw',         name: 'Acorn Draw' },
  { exts: '.bas .dsk',     name: 'Amstrad CPC' },
  { exts: '.com',          name: 'Amstrad CP/M Plus' },
  { exts: '.ase .aseprite', name: 'Aseprite tile sheet' },
  { exts: '.fnt',          name: 'Atari 8-bit' },
  { exts: '.fnt',          name: 'Atari ST GDOS' },
  { exts: '.bbc .ssd',     name: 'BBC Micro' },
  { exts: '.64c',          name: 'Commodore 64' },
  { exts: '.bin .rom',     name: 'C64 Character ROM' },
  { exts: '.fnt .msx .alf', name: 'MSX International' },
  { exts: '',              name: 'Commodore Amiga' },
  { exts: '.2bpp .gb .gbc', name: 'Game Boy tiles' },
  { exts: '.psf',          name: 'Linux console' },
  { exts: '.chr .nes',     name: 'NES tiles' },
  { exts: '.fon',          name: 'OS/2' },
  { exts: '.pdb',          name: 'PalmOS' },
  { exts: '.prc',          name: 'Palm OS Fonts4OS5' },
  { exts: '.com .cpi .cpx .fnt', name: 'PC DOS' },
  { exts: '.png',          name: 'PNG tile sheet' },
  { exts: '.bin .raw',     name: 'RAW binary' },
  { exts: '.ttf .otf',     name: 'TTF/OTF embedded bitmap' },
  { exts: '.fnt .fon',     name: 'Windows FNT' },
  { exts: '.fnt .png',     name: 'BMFont (drop both)' },
  { exts: '.bdf .pcf',     name: 'X11' },
  { exts: '.yaff',         name: 'YAFF' },
  { exts: '.ch8 .fzx .tap .dsk .mgt', name: 'ZX Spectrum' },
  { exts: '.fok',          name: 'ZX Spectrum Next' },
  { exts: '.cvt',          name: 'C64 GEOS' },
  { exts: '.lha .lzh .zip .rar .iso', name: 'Archives (pick fonts to open)' },
]

/** Alternatives are separated by a comma. `Mod` is Command on a Mac and Ctrl elsewhere. */
const HOTKEYS: { key: string; desc: string }[] = [
  { key: 'Mod+Z', desc: 'Undo' },
  { key: IS_MAC ? 'Mod+Shift+Z' : 'Mod+Y, Mod+Shift+Z', desc: 'Redo' },
  { key: 'Mod+A', desc: 'Select all glyphs' },
  { key: 'Mod+C', desc: 'Copy glyph' },
  { key: 'Mod+X', desc: 'Cut glyph' },
  { key: 'Mod+V', desc: 'Paste glyph' },
  { key: 'Delete', desc: 'Delete selected glyphs' },
  { key: '↑ ↓ ← →', desc: 'Shift glyph pixels' },
  { key: 'Mod+↑ ↓ ← →', desc: 'Navigate glyph grid' },
  { key: IS_MAC ? 'Alt+Click' : 'Mod+Click, Alt+Click', desc: 'Pick a color for that mouse button in the pixel editor' },
  { key: 'Mod+Shift+Drag', desc: 'Erase in the pixel editor' },
  { key: 'A-Z, 0-9', desc: 'Jump to that glyph' },
]

/** The version opens the help area at the changelog, and the "?" at the other tabs. */
export function AppTitleActions() {
  const inChangelog = helpTab.value === 'changelog'

  function toggle(e: MouseEvent, tab: typeof helpTab.value, showing: boolean) {
    e.stopPropagation()
    // Dragging the window by a button isn't a click on it
    if (e.detail && wasDragged(e)) return
    if (!showing) helpTab.value = tab
    showHelp.value = !showing
  }

  const changelog = showHelp.value && inChangelog
  const help = showHelp.value && !inChangelog
  return (
    <>
      <span class="flex-1" />
      <Button intent="quiet" expanded={changelog} controls="app-help" title="Changelog"
        onMouseDown={notePress} onClick={e => toggle(e, 'changelog', changelog)}>
        v{APP_VERSION}
      </Button>
      <Button intent="quiet" expanded={help} controls="app-help" label="Help" icon={<CircleHelp />}
        onMouseDown={notePress} onClick={e => toggle(e, 'about', help)} />
    </>
  )
}

export function AppPane() {
  const [showNewDialog, setShowNewDialog] = useState(false)
  const [showUrlDialog, setShowUrlDialog] = useState(false)

  // Warn before leaving with unsaved fonts
  useEffect(() => {
    function onBeforeUnload(e: BeforeUnloadEvent) {
      if (fonts.value.some(f => f.dirty.value)) {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [])
  // Files that need settings from the user, who can drop several and gets one dialog at a time
  const [pendingImports, setPendingImports] = useState<{ id: number; kind: 'raw' | 'sheet'; file: File }[]>([])
  const [pendingFnt, setPendingFnt] = useState<FontDescriptor[]>([])
  // A batch can hold several ambiguous files, so they are asked about in turn
  const [pendingChoices, setPendingChoices] = useState<(Extract<OpenOutcome, { kind: 'choice' }> & { id: number })[]>([])
  const nextPendingId = useRef(0)
  const [error, setError] = useState<{ title: string; message: string } | null>(null)
  const [linkOffer, setLinkOffer] = useState<{
    fileName: string
    source: string
    outcome: OpenOutcome
    summary: LinkOfferSummary
  } | null>(null)
  const [confirmAction, setConfirmAction] = useState<{
    title: string
    message: string
    confirmLabel: string
    alternative?: { label: string; onSelect: () => void }
    onConfirm: () => void
  } | null>(null)

  function applyLoadResult(name: string, result: FontConversionData) {
    const charsetKey = result.detectedCharset
    const options = isCharset(charsetKey) ? charsetKey : undefined
    // Only this font's codepage is set; other open fonts keep theirs
    if (options) defaultCharset.value = options
    openFont(
      result.fontData, name, result.startChar,
      result.glyphWidth, result.glyphHeight,
      {
        meta: result.meta ?? undefined,
        encodings: result.encodings ?? undefined,
        color: result.color,
        baseline: result.baseline,
        glyphMeta: result.glyphMeta ?? undefined,
        spacing: result.spacingMode,
        tracking: result.tracking,
        charset: options,
        populated: result.populated,
        useCalcMissing: result.useCalcMissing,
        // GDOS files record their own vertical metrics; detection must not win
        ascender: result.source === 'gdos' ? result.ascender : undefined,
        descender: result.source === 'gdos' ? result.descender : undefined,
      },
    )
  }

  /**
   * Open a file's bytes as fonts. Deciding what the file contains is done by
   * describeOpenedFile, which is pure; this only applies the outcome.
   */
  function openFontBuffer(name: string, buf: ArrayBuffer) {
    applyOutcome(describeOpenedFile(name, buf))
  }

  /**
   * Open a file's bytes: archives (LHA/ZIP/RAR/ISO/PACK2) get a window listing their
   * fonts to pick from; anything else goes to the font pipeline.
   */
  async function openBuffer(fileName: string, buf: ArrayBuffer) {
    const { name, data } = await unpackFile(fileName, new Uint8Array(buf))
    const format = detectArchive(name, data)
    if (!format) {
      openFontBuffer(name, data.byteLength === data.buffer.byteLength ? data.buffer as ArrayBuffer : data.slice().buffer)
      return
    }
    await openAsArchive(name, format, data)
  }

  async function openAsArchive(name: string, format: ArchiveFormat, source: Uint8Array | Blob) {
    try {
      addArchive(name, format, findFonts(await openArchive(format, source)))
    } catch (e) {
      setError({ title: `Failed to open ${format} archive`, message: (e as Error).message })
    }
  }

  function chooseFnt(format?: 'dos' | 'msx') {
    const { name, result } = pendingFnt[0]
    setPendingFnt(queue => queue.slice(1))
    if (format === 'dos') applyLoadResult(name, result)
    if (format === 'msx') applyLoadResult(name, loadFontFile(name, Uint8Array.from(result.fontData).buffer, { inputFormat: 'msx' }))
  }

  function applyOutcome(outcome: OpenOutcome) {
    switch (outcome.kind) {
      case 'error':
        setError({ title: outcome.title, message: outcome.message })
        return
      case 'choice': {
        const pending = { ...outcome, id: nextPendingId.current++ }
        setPendingChoices(queue => [...queue, pending])
        return
      }
      case 'raw':
      case 'sheet': {
        const pending = { id: nextPendingId.current++, kind: outcome.kind, file: new File([outcome.buffer], outcome.name) }
        setPendingImports(queue => [...queue, pending])
        return
      }
      case 'container': {
        addContainer({ ...outcome.descriptor, id: createContainerId() })
        return
      }
      case 'fonts':
        // Several fonts in one file, all sharing a codepage
        if (isCharset(outcome.charsetKey)) defaultCharset.value = outcome.charsetKey
        for (const d of outcome.descriptors) applyLoadResult(d.name, d.result)
        return
      case 'font':
        if (outcome.descriptor.result.source === 'dos' && outcome.descriptor.result.glyphHeight === 8) {
          setPendingFnt(queue => [...queue, outcome.descriptor])
          return
        }
        applyLoadResult(outcome.descriptor.name, outcome.descriptor.result)
        return
    }
  }

  /** Load the pixels of a texture page. The browser only decodes what we can't. */
  async function loadPageImage(file: File): Promise<PixelSource> {
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (file.name.toLowerCase().endsWith('.tga')) return parseTga(bytes)
    const exact = await decodePng(bytes).catch(() => null)
    if (exact) return exact
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file)
      const image = new Image()
      image.onload = () => {
        URL.revokeObjectURL(url)
        resolve(imageToData(image))
      }
      image.onerror = () => {
        URL.revokeObjectURL(url)
        reject(new Error(`Could not read image: ${file.name}`))
      }
      image.src = url
    })
  }

  /** Open an AngelCode BMFont descriptor together with its texture page files. */
  async function openBmFont(name: string, buf: ArrayBuffer, pageFiles: File[]) {
    try {
      const desc = readBmFont(buf)

      // Resolve each page to a dropped image by file name (case-insensitive)
      const byName = new Map(pageFiles.map(f => [f.name.toLowerCase(), f]))
      const missing: string[] = []
      const loaded = new Map<number, PixelSource>()
      for (const page of desc.pages) {
        const base = page.file.replace(/^.*[\\/]/, '').toLowerCase()
        const file = byName.get(base)
        if (!file) { missing.push(page.file); continue }
        loaded.set(page.id, await loadPageImage(file))
      }
      if (missing.length > 0) {
        setError({ title: 'Missing BMFont pages', message: `${name} references pages that were not found in the drop:\n\n${missing.join('\n')}\n\nDrop the descriptor together with its page files.` })
        return
      }

      const build = (pageId: number) => {
        const imageData = loaded.get(pageId)!
        return buildFontFromPage(desc, pageId, imageData)
      }

      if (desc.pages.length === 1) {
        const built = build(desc.pages[0].id)
        const bpg = glyphByteSize(built.glyphWidth, built.glyphHeight)
        applyLoadResult(name, {
          fontData: built.fontData,
          color: built.color,
          glyphWidth: built.glyphWidth,
          glyphHeight: built.glyphHeight,
          startChar: built.startChar,
          glyphCount: bpg > 0 ? Math.floor(built.fontData.length / bpg) : 0,
          baseline: built.baseline,
          meta: { format: 'BMFont', properties: {}, family: built.fontName || undefined },
          encodings: null,
          glyphMeta: built.glyphMeta,
          populated: built.populated,
          fontName: built.fontName || name,
          spacingMode: built.spacingMode,
          detectedCharset: 'win1252',
          useCalcMissing: false,
        })
      } else {
        const fonts: ContainerFont[] = desc.pages.map(page => {
          const built = build(page.id)
          return {
            label: page.file.replace(/^.*[\\/]/, ''),
            codepage: 1252,
            deviceName: '',
            deviceType: 1,
            startChar: built.startChar,
            width: built.glyphWidth,
            height: built.glyphHeight,
            numChars: built.populated.size,
            fontData: built.fontData,
            color: built.color,
            baseline: built.baseline,
            meta: { properties: {}, family: built.fontName || undefined },
            glyphMeta: built.glyphMeta,
            populated: built.populated,
            spacingMode: built.spacingMode,
            charsetKey: 'win1252',
          }
        })
        addContainer({
          id: createContainerId(),
          fileName: name,
          format: 'AngelCode BMFont',
          meta: null,
          fonts,
        })
      }
    } catch (e) {
      setError({ title: 'Failed to open BMFont', message: (e as Error).message })
    }
  }

  async function openFontFile(file: File) {
    if (file.name.toLowerCase().endsWith(".gz")) {
      const innerName = file.name.slice(0, -3)
      try {
        const buf = await file.arrayBuffer()
        const decompressed = await decompressGz(buf)
        await openBuffer(innerName, decompressed)
      } catch (e) {
        setError({ title: 'Failed to decompress', message: (e as Error).message })
      }
      return
    }

    try {
      // A disc can be larger than memory, so it stays on disk and is read as needed
      const head = new Uint8Array(await file.slice(0, ISO_HEAD).arrayBuffer())
      if (detectArchive(file.name, head) === 'ISO') {
        await openAsArchive(file.name, 'ISO', file)
        return
      }
      const buf = await file.arrayBuffer()
      await openBuffer(file.name, buf)
    } catch (e) {
      setError({ title: 'Failed to open font', message: (e as Error).message })
    }
  }

  async function openFontUrl(url: string) {
    const trimmed = url.trim()
    if (!/^https?:\/\//i.test(trimmed)) return

    const name = urlFileName(trimmed)

    try {
      const response = await fetch(trimmed)
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`)
      }
      const buf = await response.arrayBuffer()
      const lower = name.toLowerCase()

      if (lower.endsWith(".raw")) {
        applyOutcome({ kind: 'raw', name, buffer: buf })
        return
      }

      if (lower.endsWith(".gz")) {
        const innerName = name.slice(0, -3)
        const decompressed = await decompressGz(buf)
        await openBuffer(innerName, decompressed)
        return
      }

      await openBuffer(name, buf)
    } catch (e) {
      setError({ title: 'Failed to fetch font', message: (e as Error).message })
    }
  }

  function extractDropUrls(dt: DataTransfer): string[] {
    const urls: string[] = []
    const uriList = dt.getData('text/uri-list')
    if (uriList) {
      for (const line of uriList.split(/\r?\n/)) {
        const trimmed = line.trim()
        if (!trimmed || trimmed.startsWith('#')) continue
        urls.push(trimmed)
      }
    } else {
      const text = dt.getData('text/plain')
      const trimmed = text.trim()
      if (/^https?:\/\//i.test(trimmed)) urls.push(trimmed)
    }
    return urls
  }

  /** Open several files as one batch, as dropped together or picked from an archive. */
  async function openFiles(files: File[]) {
    // BMFont descriptors consume their texture pages from the same batch
    const used = new Set<File>()
    for (const file of files) {
      if (!file.name.toLowerCase().endsWith('.fnt')) continue
      const buf = await file.arrayBuffer()
      if (!isBmFont(buf)) continue
      used.add(file)
      const pages = files.filter(f => !used.has(f) && isBmFontPage(f.name))
      await openBmFont(file.name, buf, pages)
      for (const p of pages) used.add(p)
    }

    for (const file of files) {
      if (!used.has(file)) await openFontFile(file)
    }
  }

  // Archive windows open the files the user picks through this pane
  useEffect(() => registerFileOpener({
    openFiles,
    showError: (title, message) => setError({ title, message }),
  }), [])

  useEffect(() => {
    const handleDragOver = (event: DragEvent) => {
      event.preventDefault()
    }

    const handleDrop = async (event: DragEvent) => {
      event.preventDefault()
      const dt = event.dataTransfer
      if (!dt) return

      const files = Array.from(dt.files ?? [])
      const urls = extractDropUrls(dt)

      await openFiles(files)
      for (const url of urls) {
        await openFontUrl(url)
      }
    }

    window.addEventListener('dragover', handleDragOver)
    window.addEventListener('drop', handleDrop)

    return () => {
      window.removeEventListener('dragover', handleDragOver)
      window.removeEventListener('drop', handleDrop)
    }
  }, [])

  /** Describe a font handed over in the URL hash and ask before adding it. */
  async function offerFromLink(request: OpenHashRequest) {
    let fileName: string
    let buf: ArrayBuffer
    let source: string
    if (request.kind === 'data') {
      fileName = request.name
      buf = request.buffer
      source = 'Font data carried in the link'
    } else {
      fileName = urlFileName(request.url)
      // A .bin may be a C64 ROM, so let the file dispatcher check it first.
      if (/\.raw$/i.test(fileName)) return openFontUrl(request.url)
      source = request.url
      try {
        const response = await fetch(request.url)
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        buf = await response.arrayBuffer()
        if (/\.gz$/i.test(fileName)) {
          fileName = fileName.slice(0, -3)
          buf = await decompressGz(buf)
        }
      } catch (e) {
        setError({ title: 'Failed to fetch font', message: (e as Error).message })
        return
      }
    }
    // An archive only lists its files; nothing is added until the user picks one
    if (detectArchive(fileName, new Uint8Array(buf))) return openBuffer(fileName, buf)
    const outcome = describeOpenedFile(fileName, buf)
    const summary = summarizeLinkOffer(outcome)
    // Raw data, images, a choice of formats and failures each have a dialog of their own, so the user is asked anyway.
    if (!summary) return applyOutcome(outcome)
    setLinkOffer({ fileName, source, outcome, summary })
  }

  // Other pages (e.g. a font preview) can hand a font over in the URL hash.
  // hashchange covers a ch8ter tab that is reused by name for the next font.
  useEffect(() => {
    const openFromHash = () => {
      const request = parseOpenHash(window.location.hash)
      if (!request) return
      history.replaceState(null, '', window.location.pathname + window.location.search)
      offerFromLink(request)
    }
    openFromHash()
    window.addEventListener('hashchange', openFromHash)
    return () => window.removeEventListener('hashchange', openFromHash)
  }, [])

  function handleOpen() {
    pickFile(OPEN_ACCEPT, openFontFile)
  }

  function handleCloseAllFonts() {
    if (confirmAction) return
    // Only worth offering when it would close some fonts and keep others
    const isMixed = fonts.value.some(f => f.dirty.value) && fonts.value.some(f => !f.dirty.value)
    setConfirmAction({
      title: 'Close all fonts?',
      message: 'This will close all open fonts, including any unsaved changes.',
      confirmLabel: 'Close all fonts',
      alternative: isMixed ? {
        label: 'Close unmodified fonts',
        onSelect: () => {
          removeUnmodified()
          setConfirmAction(null)
        },
      } : undefined,
      onConfirm: () => {
        removeAllFontsAndContainers()
        setConfirmAction(null)
      },
    })
  }

  function handleResetLocalStorage() {
    if (confirmAction) return
    setConfirmAction({
      title: 'Reset local storage?',
      message: 'This will remove all Ch8ter fonts, containers, recipes, presets and settings saved in this browser. This cannot be undone.',
      confirmLabel: 'Reset local storage',
      onConfirm: () => {
        clearCh8terStorage()
        // Record the closures so other tabs cannot bring the old work back.
        removeAllFontsAndContainers()
        window.location.reload()
      },
    })
  }

  function handleExportWorkspace() {
    try {
      const json = exportWorkspace()
      const date = new Date().toISOString().slice(0, 10).replace(/-/g, '')
      download(new Blob([json], { type: 'application/json' }), `ch8ter-workspace-${date}.json`)
    } catch (e) {
      setError({ title: 'Failed to export workspace', message: (e as Error).message })
    }
  }

  async function handleImportWorkspace(file: File) {
    if (confirmAction) return
    let json: string
    let file_: ReturnType<typeof parseWorkspaceFile>
    try {
      json = await file.text()
      file_ = parseWorkspaceFile(json)
    } catch (e) {
      setError({ title: 'Failed to read workspace', message: (e as Error).message })
      return
    }
    const exported = file_.exported ? `Exported ${file_.exported.slice(0, 10)}.` : ''
    setConfirmAction({
      title: 'Import workspace?',
      message: `This will replace all open fonts, containers, and window layout with the workspace in ${file.name}. ${exported}\n\nUnsaved changes in the current fonts will be lost.${file_.recipes.length ? ' Your recipes are kept, and those in the file are added.' : ''}`,
      confirmLabel: 'Import workspace',
      onConfirm: () => {
        try {
          if (!importWorkspace(json)) {
            setError({ title: 'Failed to import recipes', message: 'The workspace is open, but there is no room in browser storage for its recipes.' })
          }
        } catch (e) {
          setError({ title: 'Failed to import workspace', message: (e as Error).message })
        }
        setConfirmAction(null)
      },
    })
  }

  const nextImport = pendingImports.at(0)
  const closeImport = () => setPendingImports(queue => queue.slice(1))

  function menuItem(label: string, fn: () => void, close: () => void) {
    return <MenuItem onSelect={() => { fn(); close() }}>{label}</MenuItem>
  }

  return (
    <div>
      <ControlGroup surface="workspace" label="Workspace commands">
        <Button onClick={() => setShowNewDialog(true)} icon={<NewFontIcon />}>New</Button>
        {showNewDialog && (
          <NewFontDialog onClose={() => setShowNewDialog(false)} />
        )}
        {nextImport?.kind === 'sheet' && createPortal(
          <PngImportDialog key={nextImport.id} file={nextImport.file} onClose={closeImport} />,
          document.body,
        )}
        {nextImport?.kind === 'raw' && createPortal(
          <RawImportDialog key={nextImport.id} file={nextImport.file} onClose={closeImport} />,
          document.body,
        )}
        {pendingFnt.length > 0 && createPortal(
          <DialogOverlay onClose={() => chooseFnt()} label="Choose Font Format">
            <div class="bg-white rounded-lg shadow-2xl border border-gray-300 flex flex-col w-[440px]">
              <DialogHeader title="Choose Font Format" />
              <p class="p-5 text-sm break-words">
                {pendingFnt[0].name} contains 256 8×8 glyphs without a header. Which character set should they use?
              </p>
              <DialogActions>
                <Button onClick={() => chooseFnt()}>Cancel</Button>
                <Button onClick={() => chooseFnt('msx')}>MSX International</Button>
                <Button intent="primary" onClick={() => chooseFnt('dos')}>DOS (CP437)</Button>
              </DialogActions>
            </div>
          </DialogOverlay>,
          document.body,
        )}
        {pendingChoices.length > 0 && createPortal(
          <FormatChoiceDialog
            key={pendingChoices[0].id}
            fileName={pendingChoices[0].name}
            choices={pendingChoices[0].choices}
            onChoose={choice => {
              setPendingChoices(queue => queue.slice(1))
              applyOutcome(choice.outcome)
            }}
            onCancel={() => setPendingChoices(queue => queue.slice(1))}
          />,
          document.body,
        )}
        {linkOffer && createPortal(
          <OpenLinkDialog
            fileName={linkOffer.fileName}
            source={linkOffer.source}
            summary={linkOffer.summary}
            onConfirm={() => {
              const { outcome } = linkOffer
              setLinkOffer(null)
              applyOutcome(outcome)
            }}
            onCancel={() => setLinkOffer(null)}
          />,
          document.body,
        )}
        {error && createPortal(
          <ErrorDialog title={error.title} message={error.message} onClose={() => setError(null)} />,
          document.body,
        )}
        {autosaveWarning.value && createPortal(
          <ErrorDialog
            title="Autosave is not working"
            message={"This browser's storage is full or unavailable, so your latest changes are not being autosaved. If you reload, you will go back to the last autosave.\n\nYou can keep working. To keep your changes, save your fonts or choose Export Workspace… from the Workspace menu. Autosave starts again when everything fits, for example after you close a large font."}
            onClose={() => { autosaveWarning.value = false }}
          />,
          document.body,
        )}
        {restoreWarning.value.length > 0 && createPortal(
          <ErrorDialog
            title="Some saved work could not be opened"
            message={`These items were damaged in this browser's storage and have been left out:\n\n${restoreWarning.value.join('\n')}\n\nEverything else was restored. The damaged data has been set aside in this browser's storage rather than deleted.`}
            onClose={() => { restoreWarning.value = [] }}
          />,
          document.body,
        )}
        {confirmAction && (
          <ConfirmActionDialog
            title={confirmAction.title}
            message={confirmAction.message}
            confirmLabel={confirmAction.confirmLabel}
            alternative={confirmAction.alternative}
            onConfirm={confirmAction.onConfirm}
            onCancel={() => setConfirmAction(null)}
          />
        )}
        {showUrlDialog && createPortal(
          <OpenUrlDialog onOpen={openFontUrl} onClose={() => setShowUrlDialog(false)} />,
          document.body,
        )}
        <Dropdown label="Open" icon={<FolderOpen />}>
          {close => (
            <>
              {menuItem('This Computer…', handleOpen, close)}
              {menuItem('Web Address…', () => setShowUrlDialog(true), close)}
            </>
          )}
        </Dropdown>
        <Dropdown label="Workspace" icon={<WorkspaceIcon />}>
          {(close) => (
            <>
              {menuItem('Export Workspace…', handleExportWorkspace, close)}
              {menuItem('Import Workspace…', () => pickFile('.json,application/json', handleImportWorkspace), close)}
              <MenuSeparator />
              {menuItem(theme.value === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode', toggleTheme, close)}
              <SubMenu label="Arrange Windows">
                {menuItem('Cascade', () => arrangeWindows('cascade'), close)}
                {menuItem('Tile Grid', () => arrangeWindows('tile'), close)}
                {menuItem('Tile Horizontally', () => arrangeWindows('tile-horizontal'), close)}
                {menuItem('Tile Vertically', () => arrangeWindows('tile-vertical'), close)}
              </SubMenu>
              <BackgroundMenu close={close} />
              <MenuSeparator />
              {menuItem('Close All Fonts', handleCloseAllFonts, close)}
              {menuItem('Reset Local Storage', handleResetLocalStorage, close)}
            </>
          )}
        </Dropdown>
      </ControlGroup>
      {showHelp.value && (
        <div id="app-help" data-surface="row" class="px-3 pb-3 border-t border-gray-200 mt-1 pt-2">
          <Tabs id="help" label="Help" height={HELP_HEIGHT} tabs={HELP_TABS} value={helpTab.value} onChange={tab => { helpTab.value = tab }}>
            {helpTab.value === 'about' && <About version={APP_VERSION} />}
            {helpTab.value === 'shortcuts' && (
              <table class="text-xs w-full">
                {HOTKEYS.map((h, i) => (
                  <tr key={i}>
                    <td class="pr-3 py-0.5 whitespace-nowrap">
                      {h.key.split(', ').map((combo, ci) => (
                        <span key={ci}>
                          {ci > 0 && <span class="text-gray-400 mx-1">/</span>}
                          {shortcutKeys(combo).map((k, j) => (
                            <span key={j}>
                              {j > 0 && <span class="text-gray-400 mx-0.5">{IS_MAC ? '' : '+'}</span>}
                              <kbd class="px-1.5 py-0.5 bg-gray-100 border border-gray-300 rounded text-gray-600 font-mono text-[10px] shadow-sm">{k}</kbd>
                            </span>
                          ))}
                        </span>
                      ))}
                    </td>
                    <td class="py-0.5 text-gray-600">{h.desc}</td>
                  </tr>
                ))}
              </table>
            )}
            {helpTab.value === 'formats' && (
              <table class="text-xs w-full">
                {FORMATS.map((f, i) => (
                  <tr key={i}>
                    <td class="py-0.5 text-gray-600">{f.name}</td>
                    <td class="py-0.5 text-gray-500 font-mono text-right">{f.exts || '(none)'}</td>
                  </tr>
                ))}
              </table>
            )}
            {helpTab.value === 'codepages' && (
              <table class="text-xs w-full">
                {sortedCharsets().map(([key, def]) => (
                  <tr key={key}>
                    <td class="py-0.5 text-gray-600">{def.label}</td>
                    <td class="py-0.5 text-gray-500 font-mono text-right">{key}</td>
                  </tr>
                ))}
              </table>
            )}
            {helpTab.value === 'changelog' && CHANGELOG.map(release => (
              <div key={release.version} class="mb-2 last:mb-0">
                <div class="text-xs font-bold text-gray-600">
                  v{release.version} - {release.date}
                </div>
                <ul class="text-xs text-gray-500 ml-4 list-disc">
                  {release.changes.map((c, i) => (
                    <li key={i}>{c}</li>
                  ))}
                </ul>
              </div>
            ))}
          </Tabs>
        </div>
      )}
    </div>
  )
}
