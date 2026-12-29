// The line height a font's metadata records, FONT_ASCENT and FONT_DESCENT. It
// can differ from the cell on purpose, so it isn't worked out from the cell.
// Instead it moves by as much as the cell has grown or shrunk above and below
// the baseline since it was set.

import type { Cell, FontMeta } from './fileFormats/bdfParser'

/** The metadata with its line height brought up to date for the cell the font has now. */
export function lineMetricsFor(meta: FontMeta | null, { height, baseline }: Cell): FontMeta | null {
  const { cell } = meta ?? {}
  if (!meta || !cell || cell.height === height && cell.baseline === baseline) return meta
  const above = baseline - cell.baseline
  const below = height - baseline - (cell.height - cell.baseline)
  const properties = { ...meta.properties }
  const move = (key: string, by: number) => {
    if (/^-?\d+$/.test(properties[key] ?? '')) properties[key] = String(Number(properties[key]) + by)
  }
  move('FONT_ASCENT', above)
  move('FONT_DESCENT', below)
  return {
    ...meta, properties, cell: { height, baseline },
    ...(meta.fontAscent != null && { fontAscent: meta.fontAscent + above }),
    ...(meta.fontDescent != null && { fontDescent: meta.fontDescent + below }),
  }
}
