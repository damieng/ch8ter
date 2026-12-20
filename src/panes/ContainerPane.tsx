import { Button } from '../components/Controls'
import { DataRow, SortHeader, useTableSort } from '../components/TableControls'
import { useState, useRef, useEffect } from 'preact/hooks'
import { createPortal } from 'preact/compat'
import {
  openFont, isCharset, containers,
  type FontContainer, type ContainerFont, type ContainerMeta,
} from '../store'
import { ContainerPropertiesDialog } from '../dialogs/ContainerPropertiesDialog'
import { bpr } from '../bitUtils'
import { drawGlyphToCtx } from '../drawGlyph'

function FontPreview({ cf }: { cf: ContainerFont }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')!
    const { fontData, width: gw, height: gh, startChar } = cf
    const rowBytes = bpr(gw)
    const bpg = gh * rowBytes
    const gc = bpg > 0 ? Math.floor(fontData.length / bpg) : 0
    const text = 'ABCabc'
    canvas.width = text.length * gw
    canvas.height = gh
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = '#374151'
    for (let i = 0; i < text.length; i++) {
      const gi = text.charCodeAt(i) - startChar
      if (gi < 0 || gi >= gc) continue
      drawGlyphToCtx(ctx, fontData, gi * bpg, gw, gh, rowBytes, i * gw, 0, 1, 1)
    }
  }, [cf])
  return <canvas ref={canvasRef} style={{ imageRendering: 'pixelated' }} />
}

type SortKey = 'name' | 'weight' | 'codepage' | 'size' | 'device' | 'chars'

function fontName(cf: ContainerFont): string {
  if (cf.meta?.format === 'Fonts4OS5') return cf.label
  return cf.meta?.family || cf.meta?.fontName || ''
}

function fontWeight(cf: ContainerFont): string {
  return cf.meta?.weight || ''
}

function compareFonts(a: ContainerFont, b: ContainerFont, key: SortKey): number {
  switch (key) {
    case 'name': return fontName(a).localeCompare(fontName(b))
    case 'weight': return fontWeight(a).localeCompare(fontWeight(b))
    case 'codepage': return a.codepage - b.codepage
    case 'size': return (a.width * a.height) - (b.width * b.height)
    case 'device': return a.deviceName.localeCompare(b.deviceName)
    case 'chars': return a.numChars - b.numChars
  }
}

export function openContainerFont(container: FontContainer, cf: ContainerFont) {
  const parts: string[] = []
  if (cf.codepage > 0) parts.push(String(cf.codepage))
  parts.push(`${cf.width}x${cf.height}`)
  const w = fontWeight(cf).toLowerCase()
  if (w && w !== 'medium') parts.push(w)
  const isPalm = cf.meta?.format === 'Fonts4OS5'
  const fileName = isPalm
    ? container.fileName.replace(/\.prc$/i, '') + ' - ' + cf.label + '.prc'
    : container.fileName + ` (${parts.join('-')})`
  const meta = cf.meta ? { ...cf.meta } : { properties: {} as Record<string, string> }
  if (cf.deviceName) meta.properties.CPI_DEVICE = cf.deviceName
  if (cf.deviceType === 2) meta.properties.CPI_DEVICE_TYPE = 'printer'
  const cpKey = cf.charsetKey ?? `cp${cf.codepage}`
  return openFont(
    // Copy: createFont stores the buffer by reference and pixel edits
    // mutate it in place, so sharing would corrupt the container's copy
    // (and any other instance opened from the same entry).
    new Uint8Array(cf.fontData), fileName, cf.startChar,
    cf.width, cf.height,
    {
      meta,
      baseline: cf.baseline,
      // Palm stores the ascent in 72 dpi units. Inferring it from ink can lose that alignment.
      useCalcMissing: isPalm,
      glyphMeta: cf.glyphMeta ? [...cf.glyphMeta] : undefined,
      spacing: cf.spacingMode ?? 'monospace',
      charset: isCharset(cpKey) ? cpKey : undefined,
      populated: cf.populated,
      sourceContainerId: container.id,
    },
  )
}

export function ContainerPane({ container }: { container: FontContainer }) {
  const sort = useTableSort<SortKey>('codepage')

  const sorted = [...container.fonts].sort((a, b) => {
    const cmp = compareFonts(a, b, sort.key)
    return sort.ascending ? cmp : -cmp
  })

  const hasName = container.fonts.some(f => fontName(f) !== '')
  const hasWeight = container.fonts.some(f => fontWeight(f) !== '')
  const hasCodepage = container.fonts.some(f => f.codepage > 0)
  const hasDevice = container.fonts.some(f => f.deviceType === 2 || (f.deviceName && f.deviceName !== 'Unknown'))

  return (
    <div class="p-3 text-sm">
      <table data-surface="row" class="w-full text-xs">
        <thead>
          <tr class="text-gray-400 border-b border-gray-100">
            {hasName && <SortHeader sort={sort} label="Name" col="name" />}
            {hasCodepage && <SortHeader sort={sort} label="CP" col="codepage" />}
            <SortHeader sort={sort} label="Size" col="size" />
            {hasWeight && <SortHeader sort={sort} label="Weight" col="weight" />}
            {hasDevice && <SortHeader sort={sort} label="Device" col="device" />}
            <SortHeader sort={sort} label="Chars" col="chars" />
            <th class="py-1 font-medium">Preview</th>
            <th class="text-right py-1 font-medium" />
          </tr>
        </thead>
        <tbody>
          {sorted.map((cf, i) => (
            <DataRow key={i}>
              {hasName && <td class="py-1.5">{fontName(cf)}</td>}
              {hasCodepage && <td class="py-1.5">{cf.codepage}</td>}
              <td class="py-1.5 font-mono">{cf.width}x{cf.height}</td>
              {hasWeight && <td class="py-1.5">{fontWeight(cf)}</td>}
              {hasDevice && (
                <td class="py-1.5">
                  {cf.deviceName}
                  {cf.deviceType === 2 && <span class="ml-1 text-gray-400">(printer)</span>}
                </td>
              )}
              <td class="py-1.5">{cf.numChars}</td>
              <td class="py-1.5"><FontPreview cf={cf} /></td>
              <td class="py-1.5 text-right">
                <Button onClick={() => openContainerFont(container, cf)}>Open</Button>
              </td>
            </DataRow>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function ContainerStatusBar({ container }: { container: FontContainer }) {
  const [propsOpen, setPropsOpen] = useState(false)
  const propCount = Object.keys(container.meta?.properties ?? {}).length

  function handleSaveMeta(updated: ContainerMeta) {
    containers.value = containers.value.map(c =>
      c.id === container.id ? { ...c, meta: updated } : c,
    )
  }

  return (
    <>
      <span>
        {container.format} {'\u00B7'} {container.fonts.length} font{container.fonts.length !== 1 ? 's' : ''}
      </span>
      <Button intent="link"
        onClick={() => setPropsOpen(true)}
        title="Container properties"
      >
        {propCount} properties
      </Button>
      {propsOpen && createPortal(
        <ContainerPropertiesDialog
          container={container}
          onClose={() => setPropsOpen(false)}
          onSave={handleSaveMeta}
        />,
        document.body,
      )}
    </>
  )
}
