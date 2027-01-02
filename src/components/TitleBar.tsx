import type { ComponentChildren, Ref } from 'preact'

export type PaneKind = 'workspace' | 'font' | 'glyph' | 'preview' | 'variant' | 'archive' | 'library' | 'container'
export interface TitleText {
  text: string
  detail?: string
}

export function fullTitle({ text, detail }: TitleText) {
  return detail ? text + ' ' + detail : text
}

interface Props {
  kind: PaneKind | 'dialog'
  title: TitleText
  active?: boolean
  headingId?: string
  barRef?: Ref<HTMLDivElement>
  onMouseDown?: (e: MouseEvent) => void
  children?: ComponentChildren
}

export function TitleBar({ kind, title, active, headingId, barRef, onMouseDown, children }: Props) {
  return (
    <div ref={barRef} data-surface="title" data-title-kind={kind} data-active={active}
      class="title-bar" onMouseDown={onMouseDown}>
      <h2 id={headingId} class="title-text" title={fullTitle(title)}>
        <span>{title.text}</span>
        {title.detail && <span class="title-detail"> {title.detail}</span>}
      </h2>
      {children}
    </div>
  )
}
