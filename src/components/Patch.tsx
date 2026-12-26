import { CHECKER_CSS } from '../checkerboard'
import { type PaletteColor, entryStyle, isFullText } from '../fontColor'

/** What a palette color looks like, over the checks that stand for transparency. */
export function Patch({ entry }: { entry: PaletteColor }) {
  if (isFullText(entry)) return <span class="palette-patch" data-text>T</span>
  const style = entryStyle(entry, '#1e293b')
  const dark = entry.text && (entry.rgba & 255) > 127
  return <span class="palette-patch" data-text={dark || undefined}
    style={{ background: `linear-gradient(${style}, ${style}), ${CHECKER_CSS}` }}>{entry.text && 'T'}</span>
}
