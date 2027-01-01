import { type GlyphMeta } from './fileFormats/bdfParser'

export interface VisibilityInput {
  fontData: Uint8Array
  bytesPerGlyph: number
  count: number
  startChar: number
  hideEmpty: boolean
  /** Hide every glyph outside the charset's range, whatever it holds. */
  hideOutOfRange: boolean
  /** True for glyph indices inside the active charset's range; null = no range. */
  inCharset: ((index: number) => boolean) | null
  populated: Set<number> | null
  glyphMeta: (GlyphMeta | null)[] | null
}

export function isBlank(data: Uint8Array, offset: number, len: number): boolean {
  for (let b = 0; b < len; b++) if (data[offset + b] !== 0) return false
  return true
}

/**
 * Glyph indices the grid shows.
 *
 * - "Hide empty" drops every blank glyph except the space character.
 * - "Hide out of range" drops every glyph outside the active charset's range.
 * - Independently of both, a blank glyph outside the active charset's range that has no
 *   metadata and isn't marked populated is never shown: it is not part of the
 *   charset and holds nothing, which is what Delete leaves behind.
 */
export function visibleGlyphIndices(v: VisibilityInput): number[] {
  const out: number[] = []
  for (let i = 0; i < v.count; i++) {
    const outside = v.inCharset != null && !v.inCharset(i)
    if (outside && v.hideOutOfRange) continue
    const blank = isBlank(v.fontData, i * v.bytesPerGlyph, v.bytesPerGlyph)
    if (blank) {
      if (v.hideEmpty && v.startChar + i !== 32) continue
      if (outside && !v.populated?.has(i) && !v.glyphMeta?.[i]) continue
    }
    out.push(i)
  }
  return out
}
