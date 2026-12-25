import { Button } from '../components/Controls'
import { DialogOverlay } from '../components/DialogOverlay'
import { DialogHeader, DialogActions } from '../components/DialogHeader'
import { GlyphSheet } from '../components/GlyphSheet'
import type { LinkOfferSummary } from '../openHash'

/** Show at most this many fonts from a multi-font file; the rest are counted. */
const MAX_FONTS = 4

interface Props {
  /** File name the font arrived as. */
  fileName: string
  /** Where the bytes came from: the URL fetched, or a note that they were in the link. */
  source: string
  summary: LinkOfferSummary
  onConfirm: () => void
  onCancel: () => void
}

/** Confirm before a link adds fonts to the workspace, showing what they look like. */
export function OpenLinkDialog({ fileName, source, summary, onConfirm, onCancel }: Props) {
  const shown = summary.fonts.slice(0, MAX_FONTS)
  const hidden = summary.fonts.length - shown.length

  return (
    <DialogOverlay onClose={onCancel} label="Add Font From Link">
      <div class="bg-white rounded-lg shadow-2xl border border-gray-300 flex flex-col min-w-[320px] max-w-[min(600px,94vw)] max-h-[90vh]">
        <DialogHeader title="Add Font From Link" onClose={onCancel} />
        <div class="px-5 py-4 flex flex-col gap-3 overflow-auto">
          <p class="text-sm text-gray-700">
            A link wants to add <strong>{fileName}</strong> ({summary.heading}) to your workspace. Your open fonts are kept.
          </p>
          <p class="text-xs text-gray-500 break-all">From: {source}</p>
          {shown.map((font, i) => (
            <div key={i} class="flex flex-col gap-1">
              <div class="text-xs text-gray-600">
                <span class="font-semibold text-gray-800">{font.label}</span>
                {' '}· {font.glyphWidth}×{font.glyphHeight} · {font.glyphCount} glyphs from {font.startChar}
              </div>
              <div class="border border-gray-200 rounded p-2 bg-white text-black">
                <GlyphSheet font={font} />
              </div>
            </div>
          ))}
          {hidden > 0 && <p class="text-xs text-gray-500">…and {hidden} more</p>}
        </div>
        <DialogActions>
          <Button onClick={onCancel}>
            Cancel
          </Button>
          <Button intent="primary" onClick={onConfirm}>
            Add to Workspace
          </Button>
        </DialogActions>
      </div>
    </DialogOverlay>
  )
}
