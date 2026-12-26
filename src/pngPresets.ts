import { isCharset, type Charset } from './charsets'
import type { PngImportSettings } from './fileFormats/pngImport'
import type { ExportSettings } from './pngExportLayout'

const storageKey = 'ch8ter-png-presets'
type Colors = Pick<ExportSettings, 'fg' | 'bg' | 'bgTransparent' | 'divisionColor' | 'borderColor'>

export interface PngSettings {
  layout: PngImportSettings
  cols: number
  codepage: Charset
  mappingText?: string
  inkColor?: number | null
  /** Import every color rather than one ink. */
  keepColors?: boolean
  /** Background when keeping colors: 0xRRGGBB, -1 for transparent or null to detect it. */
  background?: number | null
  colors?: Colors
}

export interface PngPreset extends PngSettings {
  name: string
}

export function exportPreset(settings: ExportSettings, glyphWidth: number, glyphHeight: number, codepage: Charset): PngSettings {
  const { scale, gapX, gapY, borderX, borderY, cols, fg, bg, bgTransparent, divisionColor, borderColor } = settings
  return {
    layout: { scale, glyphWidth, glyphHeight, gapX, gapY, borderX, borderY },
    cols, codepage, colors: { fg, bg, bgTransparent, divisionColor, borderColor },
  }
}

// The open font supplies the glyph dimensions. An import-only preset has no palette.
export function applyExportPreset(current: ExportSettings, preset: PngSettings): ExportSettings {
  const { scale, gapX, gapY, borderX, borderY } = preset.layout
  return { ...current, ...preset.colors, scale, gapX, gapY, borderX, borderY, cols: preset.cols }
}

function inRange(n: number, min: number, max: number) {
  return Number.isSafeInteger(n) && n >= min && n <= max
}

function valid(p: PngPreset): boolean {
  const s = p?.layout
  const c = p?.colors
  return !!s && typeof p.name === 'string' && !!p.name.trim() && p.name.length <= 48 &&
    inRange(s.glyphWidth, 1, 64) && inRange(s.glyphHeight, 1, 64) && inRange(s.scale, 1, 16) &&
    [s.gapX, s.gapY, s.borderX, s.borderY].every(n => inRange(n, 0, 999)) &&
    inRange(p.cols, 1, Number.MAX_SAFE_INTEGER) && typeof p.codepage === 'string' && isCharset(p.codepage) &&
    (p.mappingText === undefined || typeof p.mappingText === 'string') &&
    (p.inkColor == null || inRange(p.inkColor, 0, 0xffffff)) &&
    (p.keepColors === undefined || typeof p.keepColors === 'boolean') &&
    (p.background == null || inRange(p.background, -1, 0xffffff)) &&
    (c === undefined || (!!c && typeof c.bgTransparent === 'boolean' &&
      [c.fg, c.bg, c.divisionColor, c.borderColor].every(color => typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color))))
}

export function loadPngPresets(): PngPreset[] {
  try {
    const list = JSON.parse(localStorage.getItem(storageKey) ?? '[]')
    return Array.isArray(list) ? list.filter(valid) : []
  } catch {
    return []
  }
}

export function findPreset(list: PngPreset[], name: string) {
  return list.find(p => p.name.toLowerCase() === name.trim().toLowerCase())
}

// Read again before editing so another dialog's additions are not discarded.
export function savePngPreset(name: string, settings: PngSettings): PngPreset[] {
  const list = loadPngPresets()
  const previous = findPreset(list, name)
  const preset: PngPreset = {
    ...settings, name: name.trim(),
    colors: settings.colors ?? previous?.colors,
    inkColor: settings.inkColor === undefined ? previous?.inkColor : settings.inkColor,
    keepColors: settings.keepColors ?? previous?.keepColors,
    background: settings.background === undefined ? previous?.background : settings.background,
    mappingText: settings.mappingText ?? previous?.mappingText,
    codepage: settings.mappingText === undefined && previous?.mappingText !== undefined
      ? previous.codepage : settings.codepage,
  }
  if (!valid(preset)) throw new Error('Check the preset name and PNG settings.')
  const next = [...list.filter(p => p !== previous), preset].sort((a, b) => a.name.localeCompare(b.name))
  localStorage.setItem(storageKey, JSON.stringify(next))
  return next
}

export function deletePngPreset(name: string): PngPreset[] {
  const next = loadPngPresets().filter(p => p.name !== name)
  localStorage.setItem(storageKey, JSON.stringify(next))
  return next
}
