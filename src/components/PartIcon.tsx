import { useId } from 'preact/hooks'
import type { Part } from '../variantSteps'

const LETTER = 'M2 19 7.5 3h5L18 19h-4.6l-1-3.2H7.6l-1 3.2Z'
const HOLE = 'M8.7 12.2h2.6L10 7.8Z'

/** A block letter with the part that a step colors drawn solid: the letter itself, its outline or its shadow. */
export function PartIcon({ part }: { part: Part }) {
  const mask = useId()
  if (part === 'shadow') {
    return (
      <svg viewBox="1 2 22 22" aria-hidden="true">
        <mask id={mask} maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
          <path d="M0 0h24v24H0Z" fill="#fff" />
          <path d={LETTER} fill="#000" stroke="#000" stroke-width="1.5" />
        </mask>
        {/* The mask is on the group, as it would move along with the shadow */}
        <g mask={`url(#${mask})`}>
          <path d={LETTER} fill="currentColor" transform="translate(4 4)" />
        </g>
        <path d={LETTER} fill="none" stroke="currentColor" opacity=".5" />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 20 22" aria-hidden="true">
      {part === 'letter'
        ? <path d={LETTER + HOLE} fill-rule="evenodd" fill="currentColor" />
        : <path d={LETTER} fill="none" stroke="currentColor" stroke-width="2.25" stroke-linejoin="round" />}
    </svg>
  )
}
