import { isPack2, listPack2, unpack2 } from './pack2'
import { expandSzdd, isSzdd, szddName } from './szdd'

export interface NamedFile {
  name: string
  data: Uint8Array
}

/**
 * The file inside one that was compressed for an install disk, which usually
 * keeps its name. A packed file with several inside is an archive instead, and
 * is returned as it is, like any other file.
 */
export async function unpackFile(name: string, data: Uint8Array): Promise<NamedFile> {
  // Windows files on the disks of OS/2 are compressed twice
  for (let depth = 0; depth < 4; depth++) {
    if (isSzdd(data)) {
      name = szddName(name, data)
      data = expandSzdd(data)
    } else if (isPack2(data)) {
      const files = listPack2(data)
      if (files.length !== 1) break
      name = files[0].path.split('/').pop() || name
      data = await unpack2(data, files[0])
    } else break
  }
  return { name, data }
}
