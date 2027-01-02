import type { ComponentChildren } from 'preact'
import { ExternalLink } from './Controls'

const REPOSITORY = 'https://github.com/damieng/ch8ter'

/** Work by other people that ch8ter includes or learned from. */
const CREDITS: { name: string; url: string; what: string }[] = [
  { name: 'Hoard of Bitfonts', url: 'https://github.com/robhagemans/hoard-of-bitfonts', what: 'Atari and SAM glyphs, by Rob Hagemans' },
  { name: 'Legacy Zip methods', url: 'https://www.hanshq.net/zip2.html', what: 'How early ZIP files work, by Hans Wennborg' },
  { name: 'Deark', url: 'https://github.com/jsummers/deark', what: 'How packed OS/2 files work, by Jason Summers' },
  { name: 'UnRAR', url: 'https://www.rarlab.com/rar_add.htm', what: 'Opens RAR files, by Alexander Roshal' },
  { name: 'node-unrar-js', url: 'https://github.com/YuJianrong/node-unrar.js', what: 'UnRAR for the web, by Jianrong Yu' },
  { name: 'Lucide', url: 'https://lucide.dev', what: 'Icons' },
  { name: 'Preact', url: 'https://preactjs.com', what: 'User interface' },
  { name: 'Tailwind CSS', url: 'https://tailwindcss.com', what: 'Styling' },
]

function Row({ label, children }: { label: ComponentChildren; children: ComponentChildren }) {
  return (
    <tr>
      <td class="py-0.5 pr-3 whitespace-nowrap text-gray-600">{label}</td>
      <td class="py-0.5 text-gray-600">{children}</td>
    </tr>
  )
}

/** Who made ch8ter, where to find it and whose work it builds on. */
export function About({ version }: { version: string }) {
  return (
    <div class="text-xs [--label:12px]">
      <p class="text-sm text-gray-600"><b>Ch8ter</b> v{version}</p>
      <p class="mb-2 text-gray-600">Online bitmap font editor for retro computing character sets</p>
      <table>
        <Row label="Made by"><ExternalLink href="https://damieng.com">Damien Guard</ExternalLink></Row>
        <Row label="Source code"><ExternalLink href={REPOSITORY}>github.com/damieng/ch8ter</ExternalLink></Row>
        <Row label="License"><ExternalLink href={`${REPOSITORY}/blob/main/LICENSE`}>MIT</ExternalLink></Row>
      </table>
      <h3 class="mt-3 mb-1 font-bold text-gray-600">Credits</h3>
      <table>
        {CREDITS.map(({ name, url, what }) => (
          <Row key={name} label={<ExternalLink href={url}>{name}</ExternalLink>}>{what}</Row>
        ))}
      </table>
    </div>
  )
}
