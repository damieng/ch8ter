import { useState } from 'preact/hooks'
import { Download } from 'lucide-preact'
import {
  type FontInstance, type FontContainer,
  containers, fonts, saveFont, fontToConversionData
} from '../store'
import { SourceExportDialog } from '../dialogs/SourceExportDialog'
import { PngExportDialog } from '../dialogs/PngExportDialog'
import { ErrorDialog } from '../dialogs/ErrorDialog'
import { Dropdown } from './Dropdown'
import { saveContainerFile, type ContainerFormat } from '../containerSave'
import { C64_ROM, screenOutputBase } from '../fileFormats/screenFontParser'
import { ContainerSaveMenu, currentSaveFormat, SaveMenu } from './SaveMenu'
import { baseName } from '../fontLoad'
import { keepsColor, saveFontFileAsync, TEXT_FORMATS } from '../fontSave'
import { inkLevels } from '../fileFormats/inkLevels'
import { encodePng } from '../pngEncode'
import { packBmFontAtlas, renderAtlas, bmFontDescriptorText } from '../fileFormats/bmFontWriter'

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

async function exportBmFont(font: FontInstance, base: string) {
  const conv = fontToConversionData(font)
  const atlas = packBmFontAtlas(conv)
  const pageFile = `${base}_0.png`
  // Game engines handle RGBA pages more widely than indexed ones.
  const page = await encodePng(renderAtlas(conv, atlas), true)
  download(new Blob([page], { type: 'image/png' }), pageFile)
  download(new Blob([bmFontDescriptorText(conv, atlas, pageFile)], { type: 'text/plain' }), base + '.fnt')
}

// A bank pane has its own editable copy. Include the other open bank's edits
// in ROM downloads, while keeping unopened banks exactly as they were read.
function containerBytes(key: ContainerFormat, container: FontContainer, except?: FontInstance) {
  const banks = key === 'c64rom' ? fonts.value.filter(f =>
    f.sourceContainerId === container.id &&
    (!except || f.meta.value?.properties.C64_BANK !== except.meta.value?.properties.C64_BANK)
  ).map(fontToConversionData) : []
  return saveContainerFile(key, container, banks)
}

export function ContainerSaveBar({ container }: { container: FontContainer }) {
  const [error, setError] = useState<string | null>(null)
  function saveAs(key: ContainerFormat, extension: string) {
    try {
      const bytes = containerBytes(key, container)
      download(new Blob([bytes.buffer as ArrayBuffer]), screenOutputBase(baseName(container.fileName), key) + extension)
    } catch (e) {
      setError((e as Error).message)
    }
  }
  return (
    <>
      <Dropdown icon={<Download />} label="Save Container As" iconOnly>
        {close => <ContainerSaveMenu container={container} saveAs={saveAs} close={close} />}
      </Dropdown>
      {error !== null && <ErrorDialog title="Failed to save container" message={error} onClose={() => setError(null)} />}
    </>
  )
}

export function SaveBar({ font }: { font: FontInstance }) {
  const [dialog, setDialog] = useState<'source' | 'png' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const is8x8 = font.glyphWidth.value === 8 && font.glyphHeight.value === 8
  const container = font.sourceContainerId && containers.value.find(c => c.id === font.sourceContainerId)
  const current = currentSaveFormat(
    container ? container.fileName : font.fileName.value,
    font.charset.value,
    container ? container.format : font.meta.value?.format,
  )

  async function saveAs(formatKey: string, fileExt: string) {
    try {
      const base = baseName(font.fileName.value)
      const pixels = font.fontData.value
      const version = font.paintVersion.value
      const color = font.color.value
      if (formatKey === 'bmfont') {
        await exportBmFont(font, base)
      } else {
        const data = fontToConversionData(font)
        if (formatKey === 'c64rom' && container && container.format === C64_ROM)
          data.c64Rom = containerBytes('c64rom', container, font)
        const result = await saveFontFileAsync(formatKey, data)
        const blobOpts = TEXT_FORMATS.has(formatKey) ? { type: 'text/plain' } : undefined
        const blobData = typeof result === 'string' ? result : result.buffer as ArrayBuffer
        const suffix = formatKey.startsWith('variable') ? '-variable' : formatKey === 'cff2' ? '-cff2' : formatKey === 'otsvg' ? '-svg' : ''
        download(new Blob([blobData], blobOpts), screenOutputBase(base, formatKey) + suffix + fileExt)
      }
      // A color font saved without its color still has something to lose.
      // WOFF compression and PNG encoding can finish after the next edit.
      if ((!color || keepsColor(formatKey, color)) && pixels === font.fontData.value && version === font.paintVersion.value) saveFont(font)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <>
      <Dropdown icon={<Download />} label="Save As" iconOnly>
        {close => <SaveMenu is8x8={is8x8} color={!!font.color.value} gray={!!inkLevels(font.color.value)}
          palettes={!!font.color.value?.sets} current={current} saveAs={saveAs} openDialog={setDialog} close={close} />}
      </Dropdown>
      {dialog === 'source' && <SourceExportDialog font={font} onClose={() => setDialog(null)} />}
      {dialog === 'png' && <PngExportDialog font={font} onClose={() => setDialog(null)} />}
      {error !== null && <ErrorDialog title="Failed to save font" message={error} onClose={() => setError(null)} />}
    </>
  )
}
