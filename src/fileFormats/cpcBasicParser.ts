/** Read literal Locomotive BASIC SYMBOL definitions without executing a program. */
export function amsdosHeader(bytes: Uint8Array) {
  if (bytes.length < 128) return null
  const sum = bytes.subarray(0, 67).reduce((n, b) => n + b, 0)
  const view = new DataView(bytes.buffer, bytes.byteOffset, 128)
  if (!sum || sum !== view.getUint16(67, true)) return null
  const length = view.getUint16(64, true) + bytes[66] * 65536
  if (length > bytes.length - 128) throw new Error('Truncated AMSDOS file')
  return { type: bytes[18], data: bytes.subarray(128, 128 + length) }
}

// Only decode the tokens needed for a literal SYMBOL statement. Leave other
// expressions uninterpreted, including strings and comments.
function tokenLines(data: Uint8Array): string[] {
  const lines: string[] = []
  const view = new DataView(data.buffer, data.byteOffset, data.length)
  for (let p = 0; p + 2 <= data.length;) {
    const size = view.getUint16(p, true)
    if (!size) break
    const end = p + size - 1
    if (size < 5 || end >= data.length || data[end] !== 0) throw new Error('Invalid CPC BASIC line')
    let line = ''
    for (let i = p + 4; i < end; i++) {
      const b = data[i]
      if (b === 0xcf) line += 'SYMBOL '
      else if (b === 1) line += ':'
      else if (b >= 14 && b <= 24) line += b - 14
      else if (b === 25 && i + 1 < end) line += data[++i]
      else if (b >= 26 && b <= 28 && i + 2 < end) {
        line += view.getUint16(i + 1, true)
        i += 2
      } else if (b === 0xc5 || b === 0xc0) break // REM or apostrophe
      else line += String.fromCharCode(b)
    }
    lines.push(line)
    p += size
  }
  return lines
}

function literal(text: string): number {
  const s = text.trim()
  if (/^&[xX][01]+$/.test(s)) return parseInt(s.slice(2), 2)
  if (/^&[hH]?[\da-f]+$/i.test(s)) return parseInt(s.replace(/^&h?/i, ''), 16)
  return /^\d+$/.test(s) ? Number(s) : NaN
}

export function parseCpcBasic(bytes: Uint8Array) {
  const header = amsdosHeader(bytes)
  if (header && header.type !== 0 && header.type !== 6) throw new Error('Expected unprotected CPC BASIC')
  const data = header?.data ?? bytes
  const lines = header?.type === 0 || (data.length >= 5 && data[1] === 0)
    ? tokenLines(data)
    : new TextDecoder().decode(data).split('\x1a', 1)[0].split(/[\r\n]+/)
  const glyphs = new Uint8Array(256 * 8)
  const codes = new Set<number>()
  for (const line of lines) {
    const source = line.replace(/^\s*\d*\s*/, '').replace(/"[^"]*"/g, '""').split("'", 1)[0]
    for (const statement of source.split(':')) {
      if (/^\s*REM\b/i.test(statement)) break
      const match = /^\s*SYMBOL\s+(.+)$/i.exec(statement)
      if (!match || /^\s*AFTER/i.test(match[1])) continue
      const [code, ...rows] = match[1].split(',').map(literal)
      if (rows.length < 1 || rows.length > 8 || [code, ...rows].some(n => !(n >= 0 && n <= 255))) continue
      glyphs.fill(0, code * 8, code * 8 + 8)
      glyphs.set(rows, code * 8)
      codes.add(code)
    }
  }
  if (!codes.size) throw new Error('No literal Amstrad CPC SYMBOL definitions found')
  const startChar = Math.min(...codes)
  return {
    startChar, fontData: glyphs.slice(startChar * 8, (Math.max(...codes) + 1) * 8),
    populated: new Set([...codes].map(code => code - startChar)),
  }
}
