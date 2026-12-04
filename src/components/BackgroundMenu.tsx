import { Check } from 'lucide-preact'
import { BACKGROUNDS, backgroundId, setBackground, type Background } from '../backgrounds'
import { SubMenu } from './SubMenu'

function Swatch({ bg }: { bg: Background }) {
  return (
    <span
      class="inline-block w-5 h-4 border border-gray-400 shrink-0"
      style={bg.style ?? { background: 'linear-gradient(135deg, #e5e7eb 50%, #334155 50%)' }}
    />
  )
}

/** "Background" flyout: pick a retro desktop for the workspace. */
export function BackgroundMenu({ close }: { close: () => void }) {
  const current = backgroundId.value
  const groups: (string | null)[] = []
  for (const b of BACKGROUNDS) if (!groups.includes(b.group)) groups.push(b.group)

  return (
    <SubMenu label="Background">
      {groups.map((group, i) => (
        <div key={group ?? 'plain'}>
          {i > 0 && <div class="border-t border-gray-200 my-1" />}
          {group && <div class="px-3 py-1 text-xs text-gray-500">{group}</div>}
          {BACKGROUNDS.filter(b => b.group === group).map(b => (
            <button
              key={b.id}
              class="flex items-center gap-2 w-full px-3 py-1.5 text-left hover:bg-blue-50 rounded whitespace-nowrap"
              onClick={() => { setBackground(b.id); close() }}
            >
              <Swatch bg={b} />
              <span class="flex-1">{b.label}</span>
              {current === b.id && <Check size={14} />}
            </button>
          ))}
        </div>
      ))}
    </SubMenu>
  )
}
