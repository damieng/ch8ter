import { useState } from 'preact/hooks'
import { Save, TypeOutline } from 'lucide-preact'
import { MenuItem } from './Controls'
import {
  type FontInstance,
  saveFont, fontToConversionData
} from '../store'
import { exportTtf } from '../fileFormats/ttfExport'
import { exportVarTtf } from '../fileFormats/ttfVarExport'
import { ttfToWoff } from '../fileFormats/woffExport'
import { SourceExportDialog } from '../dialogs/SourceExportDialog'
import { PngExportDialog } from '../dialogs/PngExportDialog'
import { ErrorDialog } from '../dialogs/ErrorDialog'
import { Dropdown } from './Dropdown'
import { baseName } from '../fontLoad'
import { saveFontFile, TEXT_FORMATS } from '../fontSave'
import { packBmFontAtlas, renderAtlasRgba, bmFontDescriptorText } from '../fileFormats/bmFontWriter'

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export function SaveBar({ font }: { font: FontInstance }) {
  const [error, setError] = useState<string | null>(null)
  const is8x8 = font.glyphWidth.value <= 8 && font.glyphHeight.value <= 8

  function saveAs(formatKey: string, fileExt: string): boolean {
    const data = fontToConversionData(font)
    try {
      const result = saveFontFile(formatKey, data)
      const blobOpts = TEXT_FORMATS.has(formatKey) ? { type: 'text/plain' } : undefined
      const blobData = typeof result === 'string' ? result : result.buffer as ArrayBuffer
      download(new Blob([blobData], blobOpts), baseName(font.fileName.value) + fileExt)
      saveFont(font)
      return true
    } catch (e) {
      setError((e as Error).message)
      return false
    }
  }

  const btn = (label: string, formatKey: string, fileExt: string, close: () => void) => (
    <MenuItem onSelect={() => { saveAs(formatKey, fileExt); close() }}>{label}</MenuItem>
  )

  return (
    <>
      <Dropdown icon={<Save />} label="Save" iconOnly>
        {(close) => (
          <>
            {is8x8 && btn('Save as .ch8', 'ch8', '.ch8', close)}
            {btn('Save as .bdf', 'bdf', '.bdf', close)}
            {btn('Save as .psf', 'psf', '.psf', close)}
            {btn('Save as .psf1', 'psf1', '.psf', close)}
            {btn('Save as .yaff', 'yaff', '.yaff', close)}
            {btn('Save as .draw', 'draw', '.draw', close)}
            {btn('Save as .fzx', 'fzx', '.fzx', close)}
           {btn('Save as Atari ST .fnt', 'fnt', '.fnt', close)}
           {btn('Save as Windows .fnt', 'windows', '.fnt', close)}
            {btn('Save as X11 .pcf', 'pcf', '.pcf', close)}
            {btn('Save as Palm .pdb', 'pdb', '.pdb', close)}
            {btn('Save as Atari 8-bit .fnt', 'atari8', '.fnt', close)}
            {btn('Save as Amiga Font (.lha)', 'amiga', '.lha', close)}
            {btn('Save as EGA/VGA .com', 'ega', '.com', close)}
            {btn('Save as BBC Micro .bbc', 'bbc', '.bbc', close)}
            {btn('Save as CP/M Plus .com', 'com', '.com', close)}
            {btn('Save as DOS .cpi', 'cpi', '.cpi', close)}
            {btn('Save as Windows .fon', 'fon', '.fon', close)}
            {btn('Save as C64 GEOS .cvt', 'geos', '.cvt', close)}
            {btn('Save as C64 .64c', '64c', '.64c', close)}
            {btn('Save as ZX Spectrum .tap', 'tap', '.tap', close)}
          </>
        )}
      </Dropdown>
      {error !== null && <ErrorDialog title="Failed to save font" message={error} onClose={() => setError(null)} />}
    </>
  )
}

export function ExportBar({ font }: { font: FontInstance }) {
  const [sourceOpen, setSourceOpen] = useState(false)
  const [pngOpen, setPngOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function exportTtfFile() {
    saveFont(font)
    const buf = exportTtf(font)
    download(new Blob([buf]), baseName(font.fileName.value) + '.ttf')
  }

  async function exportBmFont() {
    try {
      saveFont(font)
      const conv = fontToConversionData(font)
      const atlas = packBmFontAtlas(conv)
      const base = baseName(font.fileName.value)
      const pageFile = `${base}_0.png`
      const rgba = renderAtlasRgba(conv, atlas)
      const canvas = document.createElement('canvas')
      canvas.width = atlas.scaleW
      canvas.height = atlas.scaleH
      const ctx = canvas.getContext('2d')!
      const imageData = ctx.createImageData(atlas.scaleW, atlas.scaleH)
      imageData.data.set(rgba)
      ctx.putImageData(imageData, 0, 0)
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
      if (!blob) throw new Error('Could not encode atlas PNG')
      download(blob, pageFile)
      download(new Blob([bmFontDescriptorText(conv, atlas, pageFile)], { type: 'text/plain' }), base + '.fnt')
    } catch (e) {
      setError((e as Error).message)
    }
  }

  async function exportWoff() {
    saveFont(font)
    const ttf = exportTtf(font)
    const woff = await ttfToWoff(ttf)
    download(new Blob([woff]), baseName(font.fileName.value) + '.woff')
  }

  function exportVarTtfFile() {
    saveFont(font)
    const buf = exportVarTtf(font)
    download(new Blob([buf]), baseName(font.fileName.value) + '-variable.ttf')
  }

  async function exportVarWoff() {
    saveFont(font)
    const ttf = exportVarTtf(font)
    const woff = await ttfToWoff(ttf)
    download(new Blob([woff]), baseName(font.fileName.value) + '-variable.woff')
  }

  const btn = (label: string, fn: () => void, close: () => void) => (
    <MenuItem onSelect={() => { fn(); close() }}>{label}</MenuItem>
  )

  return (
    <Dropdown
      icon={<TypeOutline />} label="Export" iconOnly
      extra={<>
        {pngOpen && <PngExportDialog font={font} onClose={() => setPngOpen(false)} />}
        {sourceOpen && <SourceExportDialog font={font} onClose={() => setSourceOpen(false)} />}
        {error !== null && <ErrorDialog title="Failed to export BMFont" message={error} onClose={() => setError(null)} />}
      </>}
    >
      {(close) => (
        <>
          {btn('Export as .ttf', exportTtfFile, close)}
          {btn('Export as .woff', exportWoff, close)}
          {btn('Export as .ttf (variable)', exportVarTtfFile, close)}
          {btn('Export as .woff (variable)', exportVarWoff, close)}
          <div class="control-separator" />
          {btn('Export PNG...', () => setPngOpen(true), close)}
          {btn('Export Source...', () => setSourceOpen(true), close)}
          {btn('Export BMFont (.fnt + .png)', () => { void exportBmFont() }, close)}
        </>
      )}
    </Dropdown>
  )
}
