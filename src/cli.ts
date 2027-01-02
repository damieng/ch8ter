#!/usr/bin/env node
// CLI font converter for Ch8ter bitmap font editor.
// Usage: ch8ter convert <input-file> <format> [output-file] [options]

import { readFileSync, writeFileSync } from 'fs'
import { gunzipSync } from 'zlib'
import { basename, extname, join, dirname } from 'path'
import { loadFontFile, type FontConversionData, type InputFormat, type LoadOptions } from './fontLoad'
import { COM_FORMATS } from './fileFormats/comOpener'
import { renameMeta } from './fileFormats/fontNames'
import { lineMetricsFor } from './lineMetrics'
import { AmbiguousFormatError } from './fileFormats/formatRouter'
import { screenFormat, screenOutputBase } from './fileFormats/screenFontParser'
import { saveFontFileAsync } from './fontSave'

// Map format names to file extensions and internal save keys
const OUTPUT_FORMATS: Record<string, { ext: string; key: string }> = {
  ttf: { ext: '.ttf', key: 'ttf' },
  otf: { ext: '.otf', key: 'cff' },
  cff: { ext: '.otf', key: 'cff' },
  cff2: { ext: '.otf', key: 'cff2' },
  'otf-svg': { ext: '.otf', key: 'otsvg' },
  ufo: { ext: '.ufoz', key: 'ufo' },
  ufoz: { ext: '.ufoz', key: 'ufo' },
  glyphs: { ext: '.glyphs', key: 'glyphs' },
  woff: { ext: '.woff', key: 'woff' },
  'variable-ttf': { ext: '.ttf', key: 'variableTtf' },
  'variable-cff2': { ext: '.otf', key: 'variableCff2' },
  'variable-woff': { ext: '.woff', key: 'variableWoff' },
  bin:      { ext: '.bin',  key: 'bin' },
  ch8:      { ext: '.ch8',  key: 'ch8' },
  bdf:      { ext: '.bdf',  key: 'bdf' },
  psf:      { ext: '.psf',  key: 'psf' },
  yaff:     { ext: '.yaff', key: 'yaff' },
  draw:     { ext: '.draw', key: 'draw' },
  fzx:      { ext: '.fzx',  key: 'fzx' },
  gdos:     { ext: '.fnt',  key: 'fnt' },
  windows:  { ext: '.fnt',  key: 'windows' },
  pcf:      { ext: '.pcf',  key: 'pcf' },
  pdb:      { ext: '.pdb',  key: 'pdb' },
  palm:     { ext: '.pdb',  key: 'pdb' },
  prc:      { ext: '.prc',  key: 'prc' },
  fonts4os5: { ext: '.prc', key: 'prc' },
  atari8:   { ext: '.fnt',  key: 'atari8' },
  amiga:    { ext: '.lha',   key: 'amiga' },
  ega:      { ext: '.com',  key: 'ega' },
  bbc:      { ext: '.bbc',  key: 'bbc' },
  ssd:      { ext: '.ssd',  key: 'ssd' },
  bas:      { ext: '.bas',  key: 'bas' },
  cpcdsk:   { ext: '.dsk',  key: 'cpcdsk' },
  dsk:      { ext: '.dsk',  key: 'dsk' },
  mgt:      { ext: '.mgt',  key: 'mgt' },
  cpm:      { ext: '.com',  key: 'com' },
  cpi:      { ext: '.cpi',  key: 'cpi' },
  fon:      { ext: '.fon',  key: 'fon' },
  os2:      { ext: '.fon',  key: 'os2' },
  geos:     { ext: '.cvt',  key: 'geos' },
  '64c':    { ext: '.64c',  key: '64c' },
  c64mixed: { ext: '.64c', key: 'c64mixed' },
  c64upper: { ext: '.64c', key: 'c64upper' },
  c64rom:   { ext: '.bin', key: 'c64rom' },
  msx:      { ext: '.fnt', key: 'msx' },
  'msx-bsave': { ext: '.alf', key: 'msxbsave' },
  gb:       { ext: '.2bpp', key: 'gb' },
  nes:      { ext: '.chr',  key: 'nes' },
  fok:      { ext: '.fok',  key: 'fok' },
  tap:      { ext: '.tap',  key: 'tap' },
  psf1:     { ext: '.psf',  key: 'psf1' },
}

const INPUT_FORMATS: InputFormat[] = ['msx', 'c64rom', 'c64mixed', 'c64upper', 'bin', 'gb', 'nes', ...COM_FORMATS.map(f => f.id)]
const INPUT_FORMAT_NAMES = INPUT_FORMATS.join(', ')

const FORMAT_NAMES = Object.keys(OUTPUT_FORMATS).join(', ')

function usage() {
  console.error(`Ch8ter font converter

Usage: ch8ter convert <input-file> <format> [output-file] [options]

The input format is auto-detected from the file content and extension.
The output format is specified by name; the file extension is set automatically.
If output-file is omitted, the input filename is used with the new extension.

Output formats: ${FORMAT_NAMES}
OpenType: ttf (TrueType), otf or cff (PostScript CFF), cff2 (PostScript CFF2).
Variable fonts: variable-ttf, variable-cff2 and variable-woff.
Editable outlines: glyphs (Glyphs 3), ufo or ufoz (UFO 3 ZIP containing a .ufo directory).
Disk images: ssd (BBC Micro), dsk (Spectrum +3), mgt (Spectrum +D),
             cpcdsk (Amstrad CPC). Use bas for CPC BASIC source.
Disk input selects the largest supported font unless --disk-font is set.
Fonts4OS5 PRC input defaults to the first style at its lowest density.
C64 ROMs default to uppercase/graphics. MSX International uses 2048-byte .fnt files.
Use msx-bsave for MSX files with a BSAVE header, such as Graphos III .alf fonts.
Game Boy (.2bpp) and NES (.chr) tiles hold up to 3 colors besides the background.
Glyphs larger than 8x8 use several tiles, stored left to right and then down.
ZX Spectrum Next (.fok) fonts are read in their first palette. Saving them as fok keeps the rest.

Options:
  --width <N>       Glyph width for raw formats (default: 8)
  --height <N>      Glyph height for raw formats (default: 8)
  --start-char <N>  Starting character code override
  --name <string>   Font name override
  --disk-font <N>   Select a font by directory order (1-based) in a disk image
  --prc-font <N>    Select a Fonts4OS5 bitmap by style then density (1-based)
  --c64-bank <name> Select upper or mixed from a C64 character ROM
  --input-format <key>  Interpret ambiguous files as one of:
                    ${INPUT_FORMAT_NAMES}
                    (${COM_FORMATS.map(f => `${f.id}: ${f.label}`).join(', ')} .com files)
  --baseline <N>    Number of rows above the baseline, instead of the file's

Examples:
  ch8ter convert myfont.bdf psf
  ch8ter convert myfont.bin bdf --width 8 --height 16
  ch8ter convert myfont.pdb yaff output.yaff
  ch8ter convert collection.prc bdf bold.bdf --prc-font 3
  ch8ter convert myfont.fnt atari8
  ch8ter convert sample.ch8 c64rom
  ch8ter convert sample-c64.bin c64mixed
  ch8ter convert myfont.fnt bdf --input-format msx

Gzip-compressed inputs (.gz suffix) are decompressed transparently.
Extensionless files (e.g. Amiga font size files) are auto-detected.`)
}

function die(msg: string): never {
  console.error(`Error: ${msg}`)
  return process.exit(1) as never
}

/** Parse an integer option value, dying with a clear message on bad input. */
function parseIntOption(value: string, option: string, min: number): number {
  const n = parseInt(value, 10)
  if (isNaN(n) || n < min) {
    die(`Invalid value for ${option}: '${value}' (expected an integer >= ${min})`)
  }
  return n
}

function inputBaseName(filename: string): string {
  const base = basename(filename)
  const ext = extname(base)
  return ext ? base.slice(0, -ext.length) : base
}

async function main() {
  const args = process.argv.slice(2)

  if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
    usage()
    process.exit(args.length === 0 ? 1 : 0)
  }

  const command = args[0]
  if (command !== 'convert') {
    die(`Unknown command: ${command}\nRun with --help for usage.`)
  }

  let width = 8
  let height = 8
  let startChar: number | undefined
  let fontName: string | undefined
  let diskFont: number | undefined
  let prcFont: number | undefined
  let inputFormat: LoadOptions['inputFormat']
  let c64Bank: LoadOptions['c64Bank']
  let baselineOverride: number | undefined

  const positional: string[] = []
  for (let i = 1; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--width' && i + 1 < args.length) {
      width = parseIntOption(args[++i], arg, 1)
    } else if (arg === '--height' && i + 1 < args.length) {
      height = parseIntOption(args[++i], arg, 1)
    } else if (arg === '--start-char' && i + 1 < args.length) {
      startChar = parseIntOption(args[++i], arg, 0)
    } else if (arg === '--name' && i + 1 < args.length) {
      fontName = args[++i]
    } else if ((arg === '--disk-font' || arg === '--prc-font') && i + 1 < args.length) {
      const index = Number(args[++i])
      if (!Number.isSafeInteger(index) || index < 1) die(`${arg} must be a positive integer`)
      if (arg === '--disk-font') diskFont = index
      else prcFont = index
    } else if (arg === '--input-format' && i + 1 < args.length) {
      const key = args[++i].toLowerCase()
      inputFormat = INPUT_FORMATS.find(f => f === key) ?? die(`--input-format requires one of: ${INPUT_FORMAT_NAMES}`)
    } else if (arg === '--c64-bank' && i + 1 < args.length) {
      const bank = args[++i].toLowerCase()
      if (bank !== 'upper' && bank !== 'mixed') die('--c64-bank requires upper or mixed')
      c64Bank = bank
    } else if (arg === '--baseline' && i + 1 < args.length) {
      baselineOverride = parseIntOption(args[++i], arg, 0)
    } else if (arg.startsWith('-')) {
      die(`Unknown option: ${arg}`)
    } else {
      positional.push(arg)
    }
  }

  if (positional.length < 2) {
    die('Expected: ch8ter convert <input-file> <format> [output-file]')
  }

  const inputFile = positional[0]
  const formatName = positional[1].toLowerCase()
  const format = OUTPUT_FORMATS[formatName]
  if (!format) {
    die(`Unknown output format: ${positional[1]}\nSupported: ${FORMAT_NAMES}`)
  }

  // Determine input name (strip .gz if present)
  let inputName = basename(inputFile)
  const isGz = inputName.toLowerCase().endsWith('.gz')
  if (isGz) inputName = inputName.slice(0, -3)

  // Read and decompress input
  let inputBuf: Buffer
  try {
    inputBuf = readFileSync(inputFile)
  } catch (e) {
    die(`Cannot read input file: ${(e as Error).message}`)
  }

  if (isGz) {
    try {
      inputBuf = gunzipSync(inputBuf)
    } catch (e) {
      die(`Failed to decompress .gz: ${(e as Error).message}`)
    }
  }

  // Load font
  let fontData: FontConversionData
  try {
    const ab = inputBuf.buffer.slice(inputBuf.byteOffset, inputBuf.byteOffset + inputBuf.byteLength) as ArrayBuffer
    if (!inputFormat && /\.bin$/i.test(inputName)) {
      if (c64Bank) inputFormat = 'c64rom'
      else if (width !== 8 || height !== 8) inputFormat = 'bin'
    }
    // Extract the requested bank directly when splitting a character ROM.
    if (!c64Bank && format.key === 'c64mixed' && (inputFormat ?? screenFormat(inputName, ab)) === 'c64rom')
      c64Bank = 'mixed'
    fontData = loadFontFile(inputName, ab, { width, height, startChar, diskFont, prcFont, inputFormat, c64Bank })
  } catch (e) {
    die(`Failed to parse input: ${(e as Error).message}${e instanceof AmbiguousFormatError ? ' Use --input-format.' : !inputFormat && /\.gbc?$/i.test(inputName) ? '. Use --input-format gb to read all of it as tiles.' : ''}`)
  }

  let outputFile = positional[2]
  if (!outputFile) {
    const base = inputBaseName(inputFile)
    const key = format.key === '64c' && fontData.detectedCharset === 'c64upper' ? 'c64upper' : format.key
    // Repacking writes one font and must not replace the original collection.
    const repacking = ['.dsk', '.ssd', '.mgt', '.prc', '.ttf', '.otf'].includes(format.ext) && extname(inputFile).toLowerCase() === format.ext
    const suffix = formatName.startsWith('variable-') ? '-variable' : formatName === 'otf-svg' ? '-svg' : repacking || formatName === 'cff2' ? '-' + formatName : ''
    const filename = screenOutputBase(base, key) + suffix + format.ext
    outputFile = join(dirname(inputFile), filename.toLowerCase() === basename(inputFile).toLowerCase()
      ? 'copy-' + filename : filename)
  }

  // Apply overrides
  if (fontName) {
    fontData.fontName = fontName
    if (fontData.meta) fontData.meta = renameMeta(fontData.meta, fontName)
  }
  if (baselineOverride !== undefined) {
    const { meta, glyphHeight: height, baseline } = fontData
    if (meta) fontData.meta = lineMetricsFor({ ...meta, cell: { height, baseline } }, { height, baseline: baselineOverride })
    fontData.baseline = baselineOverride
  }
  if (startChar !== undefined) {
    const offset = startChar - fontData.startChar
    if (fontData.encodings) {
      fontData.encodings = fontData.encodings.map(code => code < 0 ? code : code + offset)
    }
    fontData.startChar = startChar
  }

  // Write output
  let output: Uint8Array | string
  try {
    output = await saveFontFileAsync(format.key, fontData)
  } catch (e) {
    die(`Failed to write ${formatName}: ${(e as Error).message}`)
  }

  try {
    if (typeof output === 'string') {
      writeFileSync(outputFile, output, 'utf-8')
    } else {
      writeFileSync(outputFile, output)
    }
  } catch (e) {
    die(`Cannot write output file: ${(e as Error).message}`)
  }

  console.error(
    `Converted ${inputName} (${fontData.glyphWidth}x${fontData.glyphHeight}, ${fontData.glyphCount} glyphs) -> ${basename(outputFile)}`
  )
}

main()
