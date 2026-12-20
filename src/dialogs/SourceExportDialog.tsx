import { CodeArea } from '../components/Fields'
import { Button, Choice, ControlGroup } from '../components/Controls'
import { useId, useState, useMemo } from 'preact/hooks'
import { Copy, Download } from 'lucide-preact'
import { type FontInstance } from '../store'
import { exportSource, SOURCE_FORMATS, type SourceFormat } from '../fileFormats/sourceExport'
import { DialogOverlay } from '../components/DialogOverlay'
import { DialogHeader, DialogActions } from '../components/DialogHeader'

interface Props {
  font: FontInstance
  onClose: () => void
}

export function SourceExportDialog({ font, onClose }: Props) {
  const groupId = useId()
  const [format, setFormat] = useState<SourceFormat>('c')

  const source = useMemo(() => exportSource(font, format), [font.fontData.value, font.fileName.value, font.startChar.value, format])

  const fmt = SOURCE_FORMATS.find(f => f.id === format)!

  function handleCopy() {
    // Clipboard API is unavailable in non-secure contexts and can reject
    // on denied permission; don't leak unhandled rejections.
    try {
      navigator.clipboard?.writeText(source).catch(() => {})
    } catch { /* clipboard unavailable */ }
  }

  function handleDownload() {
    const base = font.fileName.value.replace(/\.[a-zA-Z0-9]+$/i, '')
    const blob = new Blob([source], { type: 'text/plain' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = base + fmt.ext
    a.click()
    URL.revokeObjectURL(url)
  }

  const title = `Download as Source Code - ${font.fileName.value}`
  return (
    <DialogOverlay onClose={onClose} label={title}>
      <div class="bg-white rounded-lg shadow-2xl border border-gray-300 flex flex-col gap-3" style={{ width: 680, height: 560 }}>
        <DialogHeader title={title} onClose={onClose} />
        <div class="px-4 flex flex-col gap-3 flex-1 min-h-0">
          <ControlGroup label="Source format">
            {SOURCE_FORMATS.map(f => (
              <Choice key={f.id} name={groupId} checked={format === f.id} onChange={() => setFormat(f.id)}>
                {f.label}
              </Choice>
            ))}
          </ControlGroup>

          <CodeArea label="Source code" value={source} />
        </div>
        <DialogActions>
          <ControlGroup label="Source actions" end>
            <Button icon={<Copy />} onClick={handleCopy}>Copy</Button>
            <Button intent="primary" icon={<Download />} onClick={handleDownload}>Download</Button>
          </ControlGroup>
        </DialogActions>
      </div>
    </DialogOverlay>
  )
}
