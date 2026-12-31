import { Button } from './Controls'
import { CharsetSelect } from './CharsetSelect'
import { useState } from 'preact/hooks'
import { createPortal } from 'preact/compat'
import { shortcutLabel } from '../shortcuts'
import { type FontInstance, glyphCount, switchCharset } from '../store'
import { FontPropertiesDialog } from '../dialogs/FontPropertiesDialog'

export function FontStatusBar({ font }: { font: FontInstance }) {
  const [metaOpen, setMetaOpen] = useState(false)
  const count = glyphCount(font)
  const selSize = font.selectedGlyphs.value.size
  const propCount = Object.keys(font.meta.value?.properties ?? {}).length
  const hint = selSize > 1
    ? `${selSize} glyphs selected`
    : `Click to select, ${shortcutLabel('Shift+click')} for range, ${shortcutLabel('Mod+click')} to toggle`

  return (
    <>
      <span>{hint}</span>
      <span>{count} glyphs</span>
      <Button intent="link"
        onClick={() => setMetaOpen(true)}
        title="Font properties"
      >
        {`${propCount} properties`}
      </Button>
      <CharsetSelect value={font.charset.value} onChange={v => switchCharset(font, v)} />
      {metaOpen && createPortal(
        <FontPropertiesDialog font={font} onClose={() => setMetaOpen(false)} />,
        document.body,
      )}
    </>
  )
}
