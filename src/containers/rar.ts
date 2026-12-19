/**
 * RAR archive reader (RAR 1.5 through RAR5), backed by node-unrar-js: the
 * official unrar source compiled to WebAssembly.
 *
 * The library and its ~200 KB wasm binary are loaded with a dynamic import
 * the first time a RAR is opened, so they stay out of the main bundle.
 */

import type { FileHeader } from 'node-unrar-js'

export interface RarEntry {
  /** Full path inside the archive, '/'-separated. */
  path: string
  /** The name exactly as unrar reports it, used to ask for this entry. */
  rawName: string
  isDirectory: boolean
  encrypted: boolean
  method: string
  compressedSize: number
  uncompressedSize: number
  timestamp: Date | null
}

type WasmLoader = () => Promise<ArrayBuffer>

/** Fetch the wasm binary through a URL Vite emits as a build asset. */
const defaultWasmLoader: WasmLoader = async () => {
  const { default: url } = await import('node-unrar-js/esm/js/unrar.wasm?url')
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Could not load the RAR decoder (HTTP ${response.status})`)
  return response.arrayBuffer()
}

let wasmLoader: WasmLoader = defaultWasmLoader
let wasmBinary: Promise<ArrayBuffer> | null = null

/** Override how the wasm binary is found (tests read it from disk). */
export function setRarWasmLoader(loader: WasmLoader) {
  wasmLoader = loader
  wasmBinary = null
}

/** Whether the bytes start with a RAR 1.5–4 or RAR5 signature. */
export function isRar(d: Uint8Array): boolean {
  // "Rar!\x1A\x07" then 0x00 (RAR 1.5–4) or 0x01 0x00 (RAR5)
  return d.length >= 7 &&
    d[0] === 0x52 && d[1] === 0x61 && d[2] === 0x72 && d[3] === 0x21 &&
    d[4] === 0x1a && d[5] === 0x07 && (d[6] === 0x00 || d[6] === 0x01)
}

// The library keeps a single wasm instance whose callbacks point at the most
// recently created extractor, so two archives must never be read at once.
let queue: Promise<unknown> = Promise.resolve()

function serial<T>(run: () => Promise<T>): Promise<T> {
  const next = queue.then(run, run)
  queue = next.catch(() => {})
  return next
}

async function createExtractor(data: Uint8Array) {
  wasmBinary ??= wasmLoader()
  const [{ createExtractorFromData }, binary] = await Promise.all([
    import('node-unrar-js'),
    wasmBinary,
  ])
  return createExtractorFromData({ wasmBinary: binary, data: data.slice().buffer as ArrayBuffer })
}

function toEntry(h: FileHeader): RarEntry {
  const time = h.time ? new Date(h.time) : null
  return {
    path: h.name.replace(/\\/g, '/'),
    rawName: h.name,
    isDirectory: h.flags.directory,
    encrypted: h.flags.encrypted,
    method: h.method,
    compressedSize: h.packSize,
    uncompressedSize: h.unpSize,
    timestamp: time && !isNaN(time.getTime()) ? time : null,
  }
}

/** List a RAR archive's entries. */
export function listRar(data: Uint8Array): Promise<RarEntry[]> {
  return serial(async () => {
    const extractor = await createExtractor(data)
    return [...extractor.getFileList().fileHeaders].map(toEntry)
  })
}

/** Decompress one entry. */
export async function extractRarEntry(data: Uint8Array, entry: RarEntry): Promise<Uint8Array> {
  if (entry.isDirectory) return new Uint8Array(0)
  if (entry.encrypted) throw new Error(`${entry.path} is encrypted`)
  return serial(async () => {
    const extractor = await createExtractor(data)
    const { files } = extractor.extract({ files: [entry.rawName] })
    for (const file of files) {
      if (file.extraction) return file.extraction
    }
    throw new Error(`${entry.path} was not found in the archive`)
  })
}
