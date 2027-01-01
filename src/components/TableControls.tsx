import type { ComponentChildren, JSX } from 'preact'
import { useState } from 'preact/hooks'
import { Button } from './Controls'

export function useTableSort<Key extends string>(initial: Key) {
  const [sort, setSort] = useState({ key: initial, ascending: true })
  function select(key: Key) {
    setSort(prev => ({ key, ascending: key !== prev.key || !prev.ascending }))
  }
  return { ...sort, select }
}

export function SortHeader<Key extends string>({ label, col, sort, right }: {
  label: string
  col: Key
  sort: ReturnType<typeof useTableSort<Key>>
  right?: boolean
}) {
  const sorted = sort.key === col
  return (
    <th scope="col" class="sort-header" data-right={right || undefined}
      aria-sort={sorted ? (sort.ascending ? 'ascending' : 'descending') : undefined}>
      <Button intent="quiet" onClick={() => sort.select(col)}
        indicator={sorted ? (sort.ascending ? 'up' : 'down') : undefined}>
        {label}
      </Button>
    </th>
  )
}

type RowProps = Pick<JSX.HTMLAttributes<HTMLTableRowElement>, 'id' | 'onClick' | 'onDblClick' | 'title' | 'tabIndex' | 'onKeyDown'> & {
  selected?: boolean
  /** For a row that shows or hides the ones below it. */
  expanded?: boolean
  muted?: boolean
  children: ComponentChildren
}

export function DataRow({ selected, expanded, muted, ...props }: RowProps) {
  return <tr {...props} class="data-row" aria-selected={selected} aria-expanded={expanded} data-muted={muted || undefined} />
}
