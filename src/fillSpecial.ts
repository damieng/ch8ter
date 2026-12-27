import { glyphByteSize, bpr, getBit, setBit } from './bitUtils'
import { CHARSETS, cpToUnicode, type Charset } from './charsets'
import { platformGlyph } from './commonGlyphs'
import { isGlyphEmpty } from './fileFormats/glyphUtils'
import { bytesPerGlyph, type FontInstance } from './fontModel'
import { defaultIndices } from './fontColor'
import { markDirty, newInkIndex } from './fontOps'
import { snapshotGlyph, writeGlyphs, snapshotRotationLive, restoreRotationLive, type UndoCommand } from './undoHistory'

export interface SpecialGlyph {
  index: number
  code: number
  character: string
  bitmap: Uint8Array
  occupied: boolean
  overlap?: string
}

// Keep the original 8×8 pixels centered in larger cells. Only reduce an
// axis if it cannot fit, combining ink so thin strokes don't disappear.
function fitGlyph(source: Uint8Array, width: number, height: number): Uint8Array {
  if (width === 8 && height === 8) return source
  const result = new Uint8Array(glyphByteSize(width, height))
  const stride = bpr(width)
  function position(pixel: number, size: number) {
    return size >= 8 ? pixel + Math.floor((size - 8) / 2) : Math.floor((pixel + 0.5) * size / 8)
  }
  for (let y = 0; y < 8; y++) {
    const dstRow = position(y, height) * stride
    for (let x = 0; x < 8; x++) {
      if (getBit(source, y, x)) setBit(result, dstRow, position(x, width))
    }
  }
  return result
}

/** Use the selected system's slot numbers without remapping the open font. */
export function specialGlyphs(font: FontInstance, system: Charset = font.charset.value): SpecialGlyph[] {
  const size = bytesPerGlyph(font)
  if (size <= 0) return []
  const [lo, hi] = CHARSETS[system].range ?? [32, 126]
  const data = font.fontData.value
  const start = font.startChar.value
  const result: SpecialGlyph[] = []
  for (let code = Math.max(start, lo); code <= hi && code < start + data.length / size; code++) {
    const index = code - start
    const character = cpToUnicode(code, system)
    // Test the mapped character, not the slot. Spectrum £ sits at $60,
    // while C64 letters occupy low-numbered screen codes.
    if (character.codePointAt(0)! <= 0xa0 || character === '\uFFFD') continue
    const source = platformGlyph(system, code)
    if (!source) continue
    const occupied = !isGlyphEmpty(data, index * size, size)
    const bitmap = fitGlyph(source, font.glyphWidth.value, font.glyphHeight.value)
    const current = cpToUnicode(code, font.charset.value)
    const overlap = occupied && current !== character && /[\p{L}\p{N}]/u.test(current) ? current : undefined
    result.push({ index, code, character, bitmap, occupied, overlap })
  }
  return result
}

export function missingIndices(glyphs: SpecialGlyph[]): Set<number> {
  return new Set(glyphs.filter(g => !g.occupied).map(g => g.index))
}

/** A null selection follows missing slots, including edits made since opening the dialog. */
export function execFillSpecial(
  font: FontInstance, selection: ReadonlySet<number> | null, system: Charset = font.charset.value,
) {
  const size = bytesPerGlyph(font)
  const original = font.fontData.value
  const glyphs = specialGlyphs(font, system)
  const selected = selection ?? missingIndices(glyphs)
  const entries = glyphs
    .filter(({ index, bitmap }) => selected.has(index) && bitmap.some((b, i) => b !== original[index * size + i]))
    .map(({ index, bitmap }) => ({ index, bitmap, before: snapshotGlyph(font, index) }))
  if (!entries.length) return
  const ink = newInkIndex(font)
  const afters = entries.map(({ index, bitmap }) => [index, {
    ink: bitmap,
    indices: font.color.value && defaultIndices(bitmap, font.glyphWidth.value, font.glyphHeight.value, ink),
  }] as const)
  const indices = entries.map(g => g.index)
  const prevLive = snapshotRotationLive(font, indices)
  const prevPop = font.populatedGlyphs.value
  const cmd: UndoCommand = {
    name: `Fill special glyphs (${CHARSETS[system].label})`,
    execute() {
      writeGlyphs(font, afters)
      for (const index of indices) font.glyphRotationLive.delete(index)
      if (prevPop) font.populatedGlyphs.value = new Set([...prevPop, ...indices])
      markDirty(font)
    },
    undo() {
      writeGlyphs(font, entries.map(({ index, before }) => [index, before]))
      font.populatedGlyphs.value = prevPop
      restoreRotationLive(font, indices, prevLive)
      markDirty(font)
    },
  }
  cmd.execute()
  font.undoHistory.push(cmd)
}
