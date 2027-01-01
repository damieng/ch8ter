/** Extensions Ch8ter opens, without the dot. Amiga fonts have none. */

const FONTS = [
  'ch8', '64c', 'rom', 'msx', 'alf', 'bbc', 'bas', 'bdf', 'psf', 'psfu',
  'yaff', 'draw', 'fzx', 'fok', 'fnt', 'fon', 'pcf', 'pdb', 'prc', 'ttf', 'otf', 'bin', 'raw', 'cpi', 'cpx',
  'cvt', '2bpp', 'gb', 'gbc', 'chr', 'nes',
]
/** Disks, tapes and programs. Most of them hold no fonts, which only their content can tell. */
const MIXED = ['ssd', 'dsk', 'mgt', 'tap', 'com']
const IMAGES = ['png', 'ase', 'aseprite']
const ARCHIVES = ['gz', 'lha', 'lzh', 'lzs', 'zip', 'rar', 'iso']

/** For the file dialog, which also lets the user pick any other file. */
export const OPEN_ACCEPT = [...FONTS, ...MIXED, ...IMAGES, ...ARCHIVES].map(ext => '.' + ext).join(',') + ',*'

/** What the name of a file in an archive says it is, or null if it has no use here. */
export function fileKind(path: string): 'font' | 'mixed' | 'archive' | null {
  const parts = path.toLowerCase().split('/')
  const base = parts[parts.length - 1]
  // An Amiga font is a file named after its size ("8", or "8.16C" with 16 colors), in a folder named after the font
  if (parts.length > 1 && /^\d+(\.\d+c)?$/.test(base)) return 'font'
  const dot = base.lastIndexOf('.')
  if (dot < 0) return null
  const ext = base.slice(dot + 1)
  // Windows install disks have the last letter of a compressed file's extension changed
  if (ext === 'fo_') return 'font'
  // Gzip packs a single file, which keeps its name
  if (ext === 'gz') return fileKind(path.slice(0, -3)) && 'font'
  if (FONTS.includes(ext)) return 'font'
  if (MIXED.includes(ext)) return 'mixed'
  return ARCHIVES.includes(ext) ? 'archive' : null
}
