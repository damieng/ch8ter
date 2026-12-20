// Write Windows .FON files: 16-bit NE executables containing FNT resources.
//
// Produces a minimal resource-only NE library with a FONTDIR resource (type 7)
// and a FONT resource (type 8) for each bitmap produced by
// writeWindowsFnt. Our own parser (fonParser.ts) reads this layout back.

import type { FontWriteData } from '../fontSave'
import { writeWindowsFnt } from './windowsFntWriter'

const ALIGN_SHIFT = 4               // 2^4 = 16-byte resource alignment
const NE_OFFSET = 0x40
const NE_SIZE = 0x40

const alignUp = (n: number) => Math.ceil(n / (1 << ALIGN_SHIFT)) * (1 << ALIGN_SHIFT)

export function writeFon(data: FontWriteData): Uint8Array {
  return writeFonLibrary([data])
}

export function writeFonLibrary(fonts: FontWriteData[]): Uint8Array {
  if (!fonts.length || fonts.length > 4096) throw new Error('A FON library needs 1 to 4096 fonts')
  const resources = fonts.map(writeWindowsFnt)
  // Each FONTDIR entry contains the ordinal, 113 bytes of FONTINFO,
  // an empty device name and the NUL-terminated face name from the FNT.
  const entries = resources.map((fnt, i) => {
    const face = new DataView(fnt.buffer, fnt.byteOffset).getUint32(105, true)
    const name = fnt.subarray(face, fnt.indexOf(0, face))
    const entry = new Uint8Array(2 + 113 + 1 + name.length + 1)
    new DataView(entry.buffer).setUint16(0, i + 1, true)
    entry.set(fnt.subarray(0, 109), 2) // final four FONTINFO bytes are reserved
    entry.set(name, 116)
    return entry
  })
  const fontDirSize = entries.reduce((size, entry) => size + entry.length, 2)
  const fontDir = new Uint8Array(fontDirSize)
  new DataView(fontDir.buffer).setUint16(0, entries.length, true)
  let d = 2
  for (const entry of entries) {
    fontDir.set(entry, d)
    d += entry.length
  }

  // --- Layout ---
  const enttabAbs = NE_OFFSET + NE_SIZE            // 1 empty entry byte
  const resTableAbs = enttabAbs + 1
  const resTableSize = 2 + (8 + 12) + (8 + 12 * resources.length) + 2 // align + FONTDIR block + FONT block + terminator
  const restabAbs = resTableAbs + resTableSize
  const restab = new Uint8Array([0x03, 0x46, 0x4F, 0x4E, 0x00]) // module name "FON"
  const fontDirDataAbs = alignUp(restabAbs + restab.length)
  const fontDataAbs = alignUp(fontDirDataAbs + fontDirSize)
  // Pad the file so each resource's aligned length is fully present
  const totalSize = resources.reduce((size, fnt) => size + alignUp(fnt.length), fontDataAbs)
  if (totalSize > 0xffff * (1 << ALIGN_SHIFT)) throw new Error('FON library exceeds the 16-bit resource offset limit')

  const out = new Uint8Array(totalSize)
  const view = new DataView(out.buffer)

  // --- MZ header ---
  out[0] = 0x4D; out[1] = 0x5A                     // "MZ"
  const pages = Math.ceil(totalSize / 512)
  view.setUint16(0x02, totalSize - (pages - 1) * 512, true) // bytes on last page
  view.setUint16(0x04, pages, true)
  view.setUint16(0x08, 4, true)                    // header size: 4 paragraphs
  view.setUint16(0x18, 0x40, true)                 // relocation table offset
  view.setUint32(0x3C, NE_OFFSET, true)            // NE offset

  // --- NE header ---
  out[NE_OFFSET] = 0x4E; out[NE_OFFSET + 1] = 0x45 // "NE"
  out[NE_OFFSET + 2] = 5                           // linker version
  out[NE_OFFSET + 3] = 1                           // linker revision
  view.setUint16(NE_OFFSET + 0x04, enttabAbs - NE_OFFSET, true)  // entry table offset
  view.setUint16(NE_OFFSET + 0x06, 1, true)                      // entry table size
  view.setUint16(NE_OFFSET + 0x0C, 0x8300, true)   // flags: LIBRARY | non-autoload sections
  view.setUint16(NE_OFFSET + 0x20, 0, true)        // no non-resident name table
  view.setUint16(NE_OFFSET + 0x22, 0, true)        // segment table offset (no segments)
  view.setUint16(NE_OFFSET + 0x24, resTableAbs - NE_OFFSET, true) // resource table
  view.setUint16(NE_OFFSET + 0x26, restabAbs - NE_OFFSET, true)   // resident name table

  // Entry table: single 0x00 (no segments/entries)
  out[enttabAbs] = 0x00

  // --- Resource table ---
  let p = resTableAbs
  const alignUnits = (n: number) => Math.ceil(n / (1 << ALIGN_SHIFT))
  view.setUint16(p, ALIGN_SHIFT, true); p += 2

  // FONTDIR (type 7)
  view.setUint16(p, 0x8007, true); p += 2
  view.setUint16(p, 1, true); p += 2               // count
  view.setUint32(p, 0, true); p += 4               // reserved
  view.setUint16(p, fontDirDataAbs >> ALIGN_SHIFT, true); p += 2
  view.setUint16(p, alignUnits(fontDirSize), true); p += 2
  view.setUint16(p, 0x00C0, true); p += 2          // flags: preload + moveable
  view.setUint16(p, 0x8001, true); p += 2          // resource id: integer ID (high bit set)
  p += 4                                           // handle + usage

  // FONT (type 8)
  view.setUint16(p, 0x8008, true); p += 2
  view.setUint16(p, resources.length, true); p += 2
  p += 4 // reserved
  let offset = fontDataAbs
  for (const [i, fnt] of resources.entries()) {
    view.setUint16(p, offset >> ALIGN_SHIFT, true)
    view.setUint16(p + 2, alignUnits(fnt.length), true)
    view.setUint16(p + 4, 0x00C0, true)
    view.setUint16(p + 6, 0x8000 | (i + 1), true)
    p += 12
    out.set(fnt, offset)
    offset += alignUp(fnt.length)
  }

  view.setUint16(p, 0, true)                       // end of resource table

  // --- Resident name table ---
  out.set(restab, restabAbs)

  // --- Resource data ---
  out.set(fontDir, fontDirDataAbs)

  return out
}
