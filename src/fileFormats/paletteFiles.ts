// Color palettes as files, for trading with other pixel art apps. Colors are
// #rrggbb. None of these formats is written with opacity.
//
//   .gpl  GIMP, Aseprite, Inkscape, Krita: "GIMP Palette", then "R G B name" lines
//   .pal  JASC (Paint Shop Pro, Aseprite, GraphicsGale): "JASC-PAL", version, count, "R G B" lines
//   .pal  Windows: RIFF file with a LOGPALETTE of R, G, B, flags
//   .pal  Console emulators: nothing but R, G, B bytes
//   .act  Photoshop: 256 R, G, B, optionally followed by the number in use
//   .hex  Lospec: RRGGBB per line
//   .txt  Paint.NET: AARRGGBB per line, comments start with a semicolon

import { baseName } from '../fontLoad'

export interface NamedPalette {
  name: string
  colors: string[]
}

export const PALETTE_WRITERS = [
  { label: 'GIMP', extension: '.gpl', write: ({ name, colors }: NamedPalette) =>
    ['GIMP Palette', `Name: ${name}`, 'Columns: 16', '#',
      ...colors.map(c => `${channels(c).map(v => String(v).padStart(3)).join(' ')}\t${c.slice(1)}`), ''].join('\n') },
  { label: 'JASC', extension: '.pal', write: ({ colors }: NamedPalette) =>
    ['JASC-PAL', '0100', colors.length, ...colors.map(c => channels(c).join(' ')), ''].join('\r\n') },
  { label: 'Hex Colors', extension: '.hex', write: ({ colors }: NamedPalette) =>
    colors.map(c => c.slice(1) + '\n').join('') },
]
export const PALETTE_EXTENSIONS = '.gpl,.pal,.act,.hex,.txt'

/** More than this is some other kind of file, or no palette to pick from. */
const MAX_LOADED = 1024

const channels = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
const toHex = (rgb: ArrayLike<number>) => '#' + Array.from(rgb, v => v.toString(16).padStart(2, '0')).join('')

/** Colors of `size` bytes each, starting with red, green and blue. */
function readBytes(bytes: Uint8Array, count = Math.floor(bytes.length / 3), size = 3): string[] {
  if (count * size > bytes.length) throw new Error('The palette file is cut short')
  return Array.from({ length: count }, (_, i) => toHex(bytes.subarray(i * size, i * size + 3)))
}

function readRiff(bytes: Uint8Array): string[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let at = 12; at + 8 <= bytes.length;) {
    const size = view.getUint32(at + 4, true)
    if (view.getUint32(at) === 0x64617461 && size >= 4 && at + 12 <= bytes.length) // "data"
      return readBytes(bytes.subarray(at + 12), view.getUint16(at + 10, true), 4)
    at += 8 + size + (size & 1)
  }
  throw new Error('The palette file holds no colors')
}

/** Lines that start with three numbers from 0 to 255. */
function readDecimal(lines: string[]): string[] {
  return lines.flatMap(line => {
    const rgb = /^\s*(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})(?:\s|$)/.exec(line)?.slice(1).map(Number)
    return rgb && rgb.every(v => v < 256) ? [toHex(rgb)] : []
  })
}

function readHex(lines: string[]): string[] {
  const colors = lines.map(line => line.trim()).filter(line => line && !line.startsWith(';')).map(line =>
    // The last six digits, as any others before them are opacity
    /^#?(?:[\da-f]{2})?([\da-f]{6})$/i.exec(line)?.[1])
  if (colors.some(c => !c)) throw new Error('This is not a palette file that Ch8ter knows')
  return colors.map(c => '#' + c!.toLowerCase())
}

function readColors(fileName: string, bytes: Uint8Array, text: string): string[] {
  const lines = text.split(/\r\n|\r|\n/)
  if (/^GIMP Palette/.test(text)) return readDecimal(lines.slice(1))
  if (/^JASC-PAL/.test(text)) return readDecimal(lines.slice(3))
  if (/^RIFF[^]{4}PAL /.test(text)) return readRiff(bytes)
  if (/\.act$/i.test(fileName)) {
    const used = bytes.length === 772 ? bytes[768] << 8 | bytes[769] : 0
    return readBytes(bytes, used || 256)
  }
  if (/\.pal$/i.test(fileName) && bytes.length % 3 === 0 && /[^\t\r\n -~]/.test(text)) return readBytes(bytes)
  return readHex(lines)
}

export function readPalette(fileName: string, bytes: Uint8Array): NamedPalette {
  const text = new TextDecoder().decode(bytes)
  const colors = [...new Set(readColors(fileName, bytes, text))]
  if (!colors.length) throw new Error('The palette file holds no colors')
  if (colors.length > MAX_LOADED) throw new Error(`The palette file holds more than ${MAX_LOADED} colors`)
  const title = /^GIMP Palette/.test(text) ? /^Name:[ \t]*(\S.*?)\s*$/m.exec(text)?.[1] : undefined
  return { name: title ?? baseName(fileName), colors }
}
