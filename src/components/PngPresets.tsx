import { PresetMenu } from './PresetMenu'
import { deletePngPreset, loadPngPresets, savePngPreset, type PngSettings } from '../pngPresets'

interface Props {
  settings: PngSettings
  onApply: (preset: PngSettings) => void
}

export function PngPresets({ settings, onApply }: Props) {
  return (
    <PresetMenu label="Presets" noun="Preset" title="PNG Preset" align="right"
      load={loadPngPresets} save={name => savePngPreset(name, settings)} remove={deletePngPreset} onApply={onApply}
      detail={p => `${p.layout.glyphWidth}×${p.layout.glyphHeight} · ${p.cols} cols`}
      hint="Available for PNG import and export in this browser." deleteFrom="PNG import and export" />
  )
}
