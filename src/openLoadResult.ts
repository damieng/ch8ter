import type { FontConversionData } from './fontLoad'
import { type FontInstance, type OpenFontSpec, defaultCharset, isCharset, openFont } from './store'

/** The font options that a parsed file asks for. */
export function loadResultSpec(result: FontConversionData): OpenFontSpec {
  return {
    meta: result.meta ?? undefined,
    encodings: result.encodings ?? undefined,
    color: result.color,
    baseline: result.baseline,
    glyphMeta: result.glyphMeta ?? undefined,
    spacing: result.spacingMode,
    tracking: result.tracking,
    charset: isCharset(result.detectedCharset) ? result.detectedCharset : undefined,
    populated: result.populated,
    useCalcMissing: result.useCalcMissing,
    // GDOS files record their own vertical metrics; detection must not win
    ascender: result.source === 'gdos' ? result.ascender : undefined,
    descender: result.source === 'gdos' ? result.descender : undefined,
  }
}

/** Open a font that was read from a file. */
export function openLoadResult(name: string, result: FontConversionData): FontInstance {
  const spec = loadResultSpec(result)
  // Only this font's codepage is set; other open fonts keep theirs
  if (spec.charset) defaultCharset.value = spec.charset
  return openFont(result.fontData, name, result.startChar, result.glyphWidth, result.glyphHeight, spec)
}
