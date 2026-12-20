// Blank is an intentional removal. A malformed tuple must block Save.
export function parseTuple(text: string, size: 2): [number, number] | undefined | null
export function parseTuple(text: string, size: 4): [number, number, number, number] | undefined | null
export function parseTuple(text: string, size: number): number[] | undefined | null {
  if (!text.trim()) return undefined
  const parts = text.trim().split(/\s+/).map(Number)
  return parts.length === size && parts.every(Number.isFinite) ? parts : null
}

export function indexError(text: string, indices: (number | undefined)[], current: number, start: number) {
  const raw = text.trim()
  if (!raw) return
  const value = Number(raw)
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value)) return 'Enter a non-negative integer.'
  const duplicate = indices.findIndex((index, i) => i !== current && index === value)
  if (duplicate !== -1) return `Already used by glyph ${duplicate + start}.`
}
