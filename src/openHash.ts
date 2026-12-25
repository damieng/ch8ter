import type { OpenOutcome } from './openFile'

// Parses the "open a font" request another page can put in ch8ter's URL hash.
//
//   #name=Foo.ch8&data=<base64 or base64url>   open these bytes as Foo.ch8
//   #url=https://example.com/Foo.ch8           fetch and open that file
//
// The hash never reaches a server, so a font handed over this way stays in the browser.

export type OpenHashRequest =
  | { kind: 'data'; name: string; buffer: ArrayBuffer }
  | { kind: 'url'; url: string }

function decodeBase64(text: string): ArrayBuffer | null {
  let b64 = text.replace(/-/g, '+').replace(/_/g, '/').replace(/\s/g, '')
  while (b64.length % 4 !== 0) b64 += '='
  try {
    const bin = atob(b64)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return bytes.buffer
  } catch {
    return null
  }
}

export function parseOpenHash(hash: string): OpenHashRequest | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''))
  const data = params.get('data')
  if (data) {
    const buffer = decodeBase64(data)
    if (!buffer || buffer.byteLength === 0) return null
    const name = (params.get('name') ?? '').trim() || 'font.ch8'
    return { kind: 'data', name, buffer }
  }
  const url = params.get('url')?.trim()
  if (url && /^https?:\/\//i.test(url)) return { kind: 'url', url }
  return null
}


/** One font a link would add, reduced to what the confirmation preview draws. */
export interface LinkFontPreview {
  label: string
  fontData: Uint8Array
  glyphWidth: number
  glyphHeight: number
  glyphCount: number
  startChar: number
}

/** What a link would add to the workspace, for the confirmation dialog. */
export interface LinkOfferSummary {
  /** e.g. "1 font", "3 fonts", "Container with 5 fonts" */
  heading: string
  fonts: LinkFontPreview[]
}

/** Summarise an opened file for confirmation; null when another dialog asks or reports instead (raw/choice/error). */
export function summarizeLinkOffer(outcome: OpenOutcome): LinkOfferSummary | null {
  switch (outcome.kind) {
    case 'font':
    case 'fonts': {
      const descriptors = outcome.kind === 'font' ? [outcome.descriptor] : outcome.descriptors
      const fonts = descriptors.map(d => ({
        label: d.name,
        fontData: d.result.fontData,
        glyphWidth: d.result.glyphWidth,
        glyphHeight: d.result.glyphHeight,
        glyphCount: d.result.glyphCount,
        startChar: d.result.startChar,
      }))
      return { heading: fonts.length === 1 ? '1 font' : `${fonts.length} fonts`, fonts }
    }
    case 'container': {
      const { format, fonts } = outcome.descriptor
      return {
        heading: `${format} container with ${fonts.length} font${fonts.length === 1 ? '' : 's'}`,
        fonts: fonts.map(f => ({
          label: f.label,
          fontData: f.fontData,
          glyphWidth: f.width,
          glyphHeight: f.height,
          glyphCount: f.numChars,
          startChar: f.startChar,
        })),
      }
    }
    default:
      return null
  }
}
