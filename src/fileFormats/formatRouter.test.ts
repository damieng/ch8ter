import { describe, expect, it, vi } from 'vitest'
import { AmbiguousFormatError, matchFormats, readAsFormat, type FormatCandidate } from './formatRouter'

const buf = new ArrayBuffer(4)

function candidate(id: string, accepts: boolean, fonts: string[] = [id]): FormatCandidate<string> {
  return { id, label: id.toUpperCase(), accepts: () => accepts, parse: vi.fn(() => fonts) }
}

function failing(id: string, message: string): FormatCandidate<string> {
  return { ...candidate(id, true), parse: () => { throw new Error(message) } }
}

const ids = (candidates: FormatCandidate<string>[], same?: (a: string, b: string) => boolean) =>
  matchFormats(candidates, buf, '.xyz file', same).map(m => m.id)

describe('matchFormats', () => {
  it('names every format when none recognises the file', () => {
    expect(() => ids([candidate('a', false), candidate('b', false), candidate('c', false)]))
      .toThrow('This .xyz file does not match any supported font format. Tried A, B and C.')
  })

  it('returns the only format that recognises the file and leaves the others unparsed', () => {
    const other = candidate('a', false)
    expect(matchFormats([other, candidate('b', true)], buf, '.xyz file'))
      .toEqual([{ id: 'b', label: 'B', fonts: ['b'] }])
    expect(other.parse).not.toHaveBeenCalled()
  })

  it('returns several in registry order, parsing each once', () => {
    const all = [candidate('a', true), candidate('b', false), candidate('c', true)]
    expect(ids(all)).toEqual(['a', 'c'])
    expect(all[0].parse).toHaveBeenCalledOnce()
    expect(all[2].parse).toHaveBeenCalledOnce()
  })

  it('treats a check that throws as not recognising the file', () => {
    const broken = { ...candidate('a', true), accepts: () => { throw new RangeError('offset') } }
    expect(ids([broken, candidate('b', true)])).toEqual(['b'])
    expect(() => ids([broken])).toThrow('Tried A.')
  })

  it('ignores a format that recognises the file but cannot read it when another can', () => {
    expect(ids([failing('a', 'truncated'), candidate('b', true), candidate('c', true, [])])).toEqual(['b'])
  })

  it('explains the damage when no format could read a recognised file', () => {
    expect(() => ids([failing('a', 'truncated'), candidate('b', false)]))
      .toThrow('This .xyz file was recognised but could not be read.\nA: truncated')
    expect(() => ids([failing('a', 'truncated'), candidate('b', true, [])]))
      .toThrow('A: truncated\nB: No fonts found')
  })

  it('drops a format that offers nothing the others do not', () => {
    const same = (a: string, b: string) => a === b
    expect(ids([candidate('a', true, ['x']), candidate('b', true, ['x'])], same)).toEqual(['a'])
    expect(ids([candidate('a', true, ['x']), candidate('b', true, ['x', 'y'])], same)).toEqual(['b'])
    expect(ids([candidate('a', true, ['x', 'z']), candidate('b', true, ['x', 'y'])], same)).toEqual(['a', 'b'])
  })
})

describe('readAsFormat', () => {
  it('uses the named format even if it does not recognise the file', () => {
    expect(readAsFormat([candidate('a', true), candidate('b', false)], buf, 'b').fonts).toEqual(['b'])
  })

  it('passes on parse errors and refuses unknown names', () => {
    expect(() => readAsFormat([failing('a', 'truncated')], buf, 'a')).toThrow('truncated')
    expect(() => readAsFormat([candidate('a', true)], buf, 'z')).toThrow('Unknown format: z')
  })
})

it('lists the ids to choose from when a file is ambiguous', () => {
  expect(new AmbiguousFormatError([candidate('a', true), candidate('b', true)]).message)
    .toBe('This file could be A (a) or B (b). Name the format to use.')
})
