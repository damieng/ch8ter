// Generate the index of the ZX Origins library, which ch8ter's Open menu
// reads from https://dl.damieng.com/fonts/zx-origins/index.json
//
//   pnpm tsx scripts/make-zx-origins-index.ts <content> <output> <fonts>...
//
//   content  folder of the website with one Markdown page for each typeface
//   output   index file to write, for uploading to the address above
//   fonts    one or more folders to find the .ch8 files in, named as in the
//            `filenames` of the page. They can be in a folder named after the
//            page's `title`. The first folder that has a file is used.
//
// Every font is checked, and nothing is written unless all of them are there.
// Do not commit the output: the fonts may not be redistributed, and this
// repository is public. docs/library-index.md describes the format.

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import type { LibraryFile, Typeface } from '../src/library'

const SITE = 'https://damieng.com/typography/zx-origins/'

/** 96 glyphs of 8 bytes */
const CH8_SIZE = 768

/** Tags that help on the website but say nothing about the design. */
const HIDDEN_TAGS = ['unused']

const [content, output, ...folders] = process.argv.slice(2)
if (!folders.length) {
  console.error('Usage: pnpm tsx scripts/make-zx-origins-index.ts <content> <output> <fonts>...')
  process.exit(1)
}

const problems: string[] = []

const unquote = (text: string) => text.trim().replace(/^(["'])(.*)\1$/, '$2')

/** The front matter of a page: plain values, and lists in either YAML style. */
function readFrontMatter(page: string): Record<string, string | string[]> {
  const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(page)?.[1] ?? ''
  const fields: Record<string, string | string[]> = {}
  for (const part of block.split(/\r?\n(?=\w+:)/)) {
    const [, key, raw] = /^(\w+):([\s\S]*)$/.exec(part) ?? []
    if (!key) continue
    const value = raw.trim()
    if (value.startsWith('[')) {
      fields[key] = [...value.matchAll(/"([^"]*)"|'([^']*)'|([^\s,[\]][^,[\]]*)/g)].map(m => (m[1] ?? m[2] ?? m[3]).trim())
    } else if (/^- /.test(value)) {
      fields[key] = value.split(/\r?\n\s*(?=- )/).map(item => unquote(item.slice(2)))
    } else fields[key] = unquote(value)
  }
  return fields
}

function readTypeface(file: string): Typeface {
  const { title, date, category, tags, filenames } = readFrontMatter(readFileSync(join(content, file), 'utf8'))
  if (typeof title !== 'string' || !title) problems.push(`${file}: no title`)
  if (typeof category !== 'string' || !category) problems.push(`${file}: no category`)
  if (typeof date !== 'string' || !/^\d{4}-/.test(date)) problems.push(`${file}: no date`)
  if (!Array.isArray(tags)) problems.push(`${file}: no tags`)
  if (!Array.isArray(filenames) || !filenames.length) problems.push(`${file}: no filenames`)
  return {
    name: String(title),
    category: String(category),
    tags: [tags ?? []].flat().filter(tag => !HIDDEN_TAGS.includes(tag)),
    year: parseInt(String(date)),
    url: `${SITE}${basename(file, '.md')}/`,
    styles: [filenames ?? []].flat().flatMap(name => {
      const font = `${name}.ch8`
      const path = folders.flatMap(folder => [join(folder, String(title), font), join(folder, font)]).find(existsSync)
      if (!path) {
        problems.push(`${file}: ${font} is missing`)
        return []
      }
      const data = readFileSync(path)
      if (data.length !== CH8_SIZE) problems.push(`${file}: ${font} has ${data.length} bytes instead of ${CH8_SIZE}`)
      return [{ file: font, data: data.toString('base64') }]
    }),
  }
}

const typefaces = readdirSync(content).filter(file => file.endsWith('.md')).sort().map(readTypeface)
if (!typefaces.length) problems.push(`${content} has no pages`)
if (problems.length) {
  console.error(problems.join('\n'))
  process.exit(1)
}

const index: LibraryFile = {
  app: 'ch8ter-library',
  version: 1,
  credit: 'Free to use in your games, credit appreciated.',
  links: [
    { label: 'Website', url: SITE },
    { label: 'Ko-fi', url: 'https://ko-fi.com/damieng' },
  ],
  typefaces,
}
const json = JSON.stringify(index)
writeFileSync(output, json)
console.log(`${typefaces.length} typefaces, ${typefaces.reduce((n, face) => n + face.styles.length, 0)} styles, ${Math.round(json.length / 1024)} KB`)
