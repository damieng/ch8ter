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
import { SaveMenu } from './SaveMenu'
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

  async function saveAs(formatKey: string, fileExt: string): Promise<boolean> {
    try {
      const base = baseName(font.fileName.value)
      if (fileExt === '.ttf' || fileExt === '.woff') {
        const variable = formatKey === 'variableTtf' || formatKey === 'variableWoff'
        const pixels = font.fontData.value
        const version = font.paintVersion.value
        const ttf = variable ? exportVarTtf(font) : exportTtf(font)
        const bytes = fileExt === '.woff' ? await ttfToWoff(ttf) : ttf
        download(new Blob([bytes]), base + (variable ? '-variable' : '') + fileExt)
        // WOFF compression can finish after the next edit.
        if (pixels !== font.fontData.value || version !== font.paintVersion.value) return true
      } else {
        const result = saveFontFile(formatKey, fontToConversionData(font))
        const blobOpts = TEXT_FORMATS.has(formatKey) ? { type: 'text/plain' } : undefined
        const blobData = typeof result === 'string' ? result : result.buffer as ArrayBuffer
        download(new Blob([blobData], blobOpts), base + fileExt)
      }
      saveFont(font)
      return true
    } catch (e) {
      setError((e as Error).message)
      return false
    }
  }

  return (
    <>
      <Dropdown icon={<Save />} label="Save As" iconOnly>
        {close => <SaveMenu is8x8={is8x8} saveAs={saveAs} close={close} />}
      </Dropdown>
      {error !== null && <ErrorDialog title="Failed to save font" message={error} onClose={() => setError(null)} />}
    </>
  )
}

export function ExportBar({ font }: { font: FontInstance }) {
  const [sourceOpen, setSourceOpen] = useState(false)
  const [pngOpen, setPngOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)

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
          {btn('Export PNG...', () => setPngOpen(true), close)}
          {btn('Export Source...', () => setSourceOpen(true), close)}
          {btn('Export BMFont (.fnt + .png)', () => { void exportBmFont() }, close)}
        </>
      )}
    </Dropdown>
  )
}
