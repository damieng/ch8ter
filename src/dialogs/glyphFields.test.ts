import { describe, expect, it } from 'vitest'
import { indexError, parseTuple } from './glyphFields'

describe('glyph property drafts', () => {
  it('allows optional values, signed offsets and whitespace', () => {
    expect(parseTuple('  ', 2)).toBeUndefined()
    expect(parseTuple(' 12.5  0 ', 2)).toEqual([12.5, 0])
    expect(parseTuple('7 8 -1 -2', 4)).toEqual([7, 8, -1, -2])
    expect(indexError('', [], 0, 32)).toBeUndefined()
  })

  it('rejects partial tuples and non-finite values', () => {
    for (const text of ['1', '2 3 4', 'a 0', 'Infinity 0']) expect(parseTuple(text, 2)).toBeNull()
    expect(parseTuple('8 9', 4)).toBeNull()
  })

  it('requires a complete, unique, non-negative integer index', () => {
    for (const text of ['-1', '12a', '2.3', '9007199254740992']) expect(indexError(text, [], 0, 32)).toBeTruthy()
    expect(indexError(' 0 ', [0, 1], 0, 32)).toBeUndefined()
    expect(indexError('1', [0, 1], 0, 32)).toContain('glyph 33')
  })
})
