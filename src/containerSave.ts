import type { ContainerFont, FontContainer } from './store'
import type { FontWriteData } from './fontSave'
import { glyphByteSize } from './bitUtils'
import { baseName } from './fontLoad'
import { writeCpiCollection } from './fileFormats/cpiWriter'
import { canWriteDsk, writeDsk, writeMgt, writeSsd } from './fileFormats/diskWriter'
import { writeFonLibrary } from './fileFormats/fonWriter'
import { writeOs2Library } from './fileFormats/os2FontWriter'
import { writePalmCollection } from './fileFormats/fonts4os5Writer'
import { writeGeosCollection } from './fileFormats/geosWriter'
import { writeTap } from './fileFormats/tapWriter'
import { FOK_FORMAT, fokPalettes, writeFok } from './fileFormats/fok'
import { C64_ROM } from './fileFormats/screenFontParser'
import { writeC64Rom } from './fileFormats/screenFontWriter'

export type ContainerFormat = 'cpi' | 'fon' | 'os2' | 'prc' | 'geos' | 'tap' | 'ssd' | 'dsk' | 'cpcdsk' | 'mgt' | 'c64rom' | 'fok'

// numChars can be the populated count, with gaps between characters.
function glyphCount(f: ContainerFont) {
  return f.fontData.length / glyphByteSize(f.width, f.height)
}

function pointSize(f: ContainerFont) {
  return Number(/^(\d+) pt$/.exec(f.label)?.[1] ?? f.height)
}

function inRange(f: ContainerFont, first: number, last: number) {
  const size = glyphByteSize(f.width, f.height)
  if (f.startChar > last || f.startChar + glyphCount(f) <= first) return false
  return !f.fontData.subarray(0, Math.max(0, first - f.startChar) * size).some(Boolean)
    && !f.fontData.subarray((last + 1 - f.startChar) * size).some(Boolean)
}

function fitsCpi(fonts: ContainerFont[]) {
  const sizes = new Map<string, number>()
  for (const f of fonts) {
    if (f.width > 255 || f.height > 255) return false
    const key = (f.codepage || 437) + ':' + (f.deviceName || 'EGA').slice(0, 8).padEnd(8)
    const size = (sizes.get(key) ?? 0) + 6 + (f.startChar + glyphCount(f)) * glyphByteSize(f.width, f.height)
    if (size > 65535) return false
    sizes.set(key, size)
  }
  return true
}

/** Check the entire collection before offering formats with limited sizes or character ranges. */
export function containerFormats({ fonts, format }: FontContainer): ContainerFormat[] {
  if (!fonts.length || !fonts.every(f => f.startChar >= 0)) return []
  // Those of OS/2 itself have more than 256 characters
  if (!fonts.every(f => f.startChar + glyphCount(f) <= 256)) return fonts.every(f => f.startChar + glyphCount(f) <= 0x10000) ? ['os2'] : []
  const keys: ContainerFormat[] = ['fon', 'os2']
  if (fitsCpi(fonts)) keys.push('cpi')
  if (fonts.every(f => f.meta?.format === 'Fonts4OS5') ||
      (fonts.length <= 4 && fonts.every(f => f.width <= 256 && f.height <= 256))) keys.push('prc')
  const sizes = fonts.map(pointSize)
  if (fonts.length <= 15 && new Set(sizes).size === fonts.length &&
      sizes.every(n => n >= 1 && n <= 47) && fonts.every(f => inRange(f, 32, 127))) keys.push('geos')
  if (fonts.every(f => f.width === 8 && f.height === 8)) {
    if (format === C64_ROM && fonts.length === 2 && fonts.every(f => f.fontData.length === 2048))
      keys.push('c64rom')
    if (format === FOK_FORMAT) keys.push('fok')
    const diskFonts = fonts.map(toWriter)
    if (canWriteDsk(diskFonts, 'cpc')) keys.push('cpcdsk')
    if (fonts.length <= 31 && fonts.every(f => inRange(f, 32, 255))) keys.push('ssd')
    if (canWriteDsk(diskFonts, 'plus3')) keys.push('dsk')
    if (fonts.length <= 80) keys.push('mgt')
    keys.push('tap')
  }
  return keys
}

function toWriter(f: ContainerFont): FontWriteData {
  return {
    fontName: f.meta?.family || f.meta?.fontName || f.label.replace(/ at \d+ \(\d+ chars\)$/, ''),
    fontData: f.fontData, glyphWidth: f.width, glyphHeight: f.height,
    startChar: f.startChar, glyphCount: glyphCount(f), baseline: f.baseline ?? f.height - 1,
    meta: f.meta ?? null, glyphMeta: f.glyphMeta ?? null,
  }
}

export function saveContainerFile(key: ContainerFormat, container: FontContainer, openBanks: FontWriteData[] = []): Uint8Array {
  if (!containerFormats(container).includes(key)) throw new Error('This format cannot store all the fonts in this container.')
  const entries = container.fonts
  const fonts = entries.map(toWriter)
  const name = baseName(container.fileName)
  switch (key) {
    case 'c64rom': {
      let rom: Uint8Array = new Uint8Array(4096)
      rom.set(entries[0].fontData)
      rom.set(entries[1].fontData, 2048)
      const edited = new Set<number>()
      for (const bank of openBanks) {
        const index = Number(bank.meta?.properties.C64_BANK)
        if (index !== 0 && index !== 1) throw new Error('Missing C64 bank number.')
        if (edited.has(index)) throw new Error('Close duplicate copies of the same C64 bank before saving the ROM.')
        edited.add(index)
        rom = writeC64Rom({ ...bank, c64Rom: rom })
      }
      return rom
    }
    // The entries are one font in several palettes
    case 'fok': return writeFok({ ...fonts[0], color: entries[0].color ?? undefined, fokPalettes: fokPalettes(entries) })
    case 'fon': return writeFonLibrary(fonts)
    case 'os2': return writeOs2Library(fonts.map((font, i) => ({ ...font, detectedCharset: entries[i].charsetKey })), name)
    case 'cpi': return writeCpiCollection(fonts.map((font, i) => ({
      ...font, codepage: entries[i].codepage, deviceName: entries[i].deviceName,
    })), container.meta?.properties.COPYRIGHT)
    case 'prc': {
      const family = fonts[0].meta?.format === 'Fonts4OS5' ? fonts[0].fontName : name
      return writePalmCollection(fonts, family, container.originalPrc)
    }
    case 'geos': return writeGeosCollection(fonts.map((font, i) => ({ ...font, pointSize: pointSize(entries[i]) })), name)
    case 'tap': {
      const blocks = fonts.map(writeTap)
      const bytes = new Uint8Array(blocks.reduce((n, block) => n + block.length, 0))
      let offset = 0
      for (const block of blocks) {
        bytes.set(block, offset)
        offset += block.length
      }
      return bytes
    }
    case 'ssd': return writeSsd(fonts)
    case 'mgt': return writeMgt(fonts)
    case 'dsk': return writeDsk(fonts, 'plus3')
    case 'cpcdsk': return writeDsk(fonts, 'cpc')
  }
}
