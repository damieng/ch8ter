// Routing for file extensions shared by unrelated formats.
//
// A registry lists every format that might own such a file. Each one is asked
// whether it recognises the bytes, and those that do are parsed. The caller
// gets every format that produced fonts: one opens directly, several are the
// user's choice to make, and none is an error naming what was tried.

export interface FormatCandidate<T, Id extends string = string> {
  /** Stable key, also accepted by the CLI's --input-format. */
  id: Id
  /** Name shown to the user. */
  label: string
  /**
   * Whether the bytes carry this format's own markings. Be strict: a loose
   * check offers the user a wrong choice, and there is no catch-all format.
   * A damaged file should still be accepted, so that parse can say what is wrong.
   */
  accepts: (buf: ArrayBuffer) => boolean
  /** Read the fonts. Throws if the file is damaged. */
  parse: (buf: ArrayBuffer) => T[]
}

export interface FormatMatch<T, Id extends string = string> {
  id: Id
  label: string
  fonts: T[]
}

/** Raised when a caller needs one format but the file fits several. */
export class AmbiguousFormatError extends Error {
  constructor(matches: { id: string; label: string }[]) {
    super(`This file could be ${list(matches.map(m => `${m.label} (${m.id})`), 'or')}. Name the format to use.`)
    this.name = 'AmbiguousFormatError'
  }
}

function list(items: string[], word: 'and' | 'or'): string {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} ${word} ${items[items.length - 1]}`
}

function read<T, Id extends string>(candidate: FormatCandidate<T, Id>, buf: ArrayBuffer): FormatMatch<T, Id> {
  const fonts = candidate.parse(buf)
  if (fonts.length === 0) throw new Error('No fonts found')
  return { id: candidate.id, label: candidate.label, fonts }
}

function accepts(candidate: FormatCandidate<unknown>, buf: ArrayBuffer): boolean {
  try {
    return candidate.accepts(buf)
  } catch {
    // A check that trips over unfamiliar bytes has not recognised them
    return false
  }
}

/** Drop a match whose fonts another match already offers, keeping the earlier of two equals. */
function withoutRepeats<T, Id extends string>(
  matches: FormatMatch<T, Id>[], sameFont: (a: T, b: T) => boolean,
): FormatMatch<T, Id>[] {
  const covers = (a: FormatMatch<T, Id>, b: FormatMatch<T, Id>) => b.fonts.every(f => a.fonts.some(g => sameFont(f, g)))
  return matches.filter((match, i) => !matches.some((other, j) =>
    i !== j && covers(other, match) && (j < i || !covers(match, other))))
}

/**
 * Ask every candidate about a file and return those that could read it, in
 * registry order and never empty. `kind` names the file in errors (".com file").
 */
export function matchFormats<T, Id extends string>(
  candidates: readonly FormatCandidate<T, Id>[], buf: ArrayBuffer, kind: string,
  sameFont: (a: T, b: T) => boolean = () => false,
): FormatMatch<T, Id>[] {
  const matches: FormatMatch<T, Id>[] = []
  const damaged: string[] = []
  for (const candidate of candidates) {
    if (!accepts(candidate, buf)) continue
    try {
      matches.push(read(candidate, buf))
    } catch (e) {
      damaged.push(`${candidate.label}: ${(e as Error).message}`)
    }
  }
  if (matches.length > 0) return withoutRepeats(matches, sameFont)
  if (damaged.length > 0) throw new Error(`This ${kind} was recognised but could not be read.\n${damaged.join('\n')}`)
  throw new Error(`This ${kind} does not match any supported font format. Tried ${list(candidates.map(c => c.label), 'and')}.`)
}

/** Read a file as one named format, skipping recognition because the user has decided. */
export function readAsFormat<T, Id extends string>(
  candidates: readonly FormatCandidate<T, Id>[], buf: ArrayBuffer, id: Id,
): FormatMatch<T, Id> {
  const candidate = candidates.find(c => c.id === id)
  if (!candidate) throw new Error(`Unknown format: ${id}`)
  return read(candidate, buf)
}
