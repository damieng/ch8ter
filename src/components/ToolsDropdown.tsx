import { useState } from 'preact/hooks'
import { createPortal, lazy, Suspense } from 'preact/compat'
import { Wrench } from 'lucide-preact'
import { TransformButtons } from './TransformButtons'
import { MenuItem, MenuSeparator } from './Controls'
import { type FontInstance } from '../store'
import {
  createBoldVariant, createColorVariant, createMonochromeVariant, createOutlineVariant, createProportionalVariant,
} from '../createVariants'
import { execTransformSelection, execCopyRange, execClearSelection, execDeleteSelection } from '../undoHistory'
import { ObliqueDialog } from '../dialogs/ObliqueDialog'
import { MonospaceDialog } from '../dialogs/MonospaceDialog'
import { FontDiffDialog } from '../dialogs/FontDiffDialog'
import { CombineFontsDialog } from '../dialogs/CombineFontsDialog'
import { SplitFontDialog } from '../dialogs/SplitFontDialog'
import { AdvanceDialog } from '../dialogs/AdvanceDialog'
import { UndoHistoryDialog } from '../dialogs/UndoHistoryDialog'
import { Dropdown } from './Dropdown'

// Load the 8×8 artwork only on first use.
const FillSpecialDialog = lazy(() => import('../dialogs/FillSpecialDialog'))

export function ToolsDropdown({ font }: { font: FontInstance }) {
  const [obliqueOpen, setObliqueOpen] = useState(false)
  const [monospaceOpen, setMonospaceOpen] = useState(false)
  const [diffOpen, setDiffOpen] = useState(false)
  const [combineOpen, setCombineOpen] = useState(false)
  const [splitOpen, setSplitOpen] = useState(false)
  const [advanceOpen, setAdvanceOpen] = useState(false)
  const [fillOpen, setFillOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)

  function menuItem(label: string, fn: () => void, close: () => void) {
    return <MenuItem onSelect={() => { fn(); close() }}>{label}</MenuItem>
  }

  return (
    <Dropdown icon={<Wrench />} label="Tools"
      extra={<>
        {fillOpen && createPortal(
          <Suspense fallback={null}>
            <FillSpecialDialog key={font.id + ':' + font.charset.value} font={font} onClose={() => setFillOpen(false)} />
          </Suspense>,
          document.body,
        )}
        {obliqueOpen && createPortal(
          <ObliqueDialog font={font} onClose={() => setObliqueOpen(false)} />,
          document.body,
        )}
        {monospaceOpen && (
          <MonospaceDialog font={font} onClose={() => setMonospaceOpen(false)} />
        )}
        {diffOpen && createPortal(
          <FontDiffDialog font={font} onClose={() => setDiffOpen(false)} />,
          document.body,
        )}
        {combineOpen && createPortal(
          <CombineFontsDialog font={font} onClose={() => setCombineOpen(false)} />,
          document.body,
        )}
        {splitOpen && createPortal(
          <SplitFontDialog font={font} onClose={() => setSplitOpen(false)} />,
          document.body,
        )}
        {advanceOpen && createPortal(
          <AdvanceDialog font={font} onClose={() => setAdvanceOpen(false)} />,
          document.body,
        )}
        {historyOpen && createPortal(
          <UndoHistoryDialog font={font} onClose={() => setHistoryOpen(false)} />,
          document.body,
        )}
      </>}
    >
      {(close) => (
        <>
          <TransformButtons selection apply={(transform, label) => {
            execTransformSelection(font, transform, label)
            close()
          }} />
          <MenuSeparator />
          {menuItem('Clear', () => execClearSelection(font), close)}
          {menuItem('Delete', () => execDeleteSelection(font), close)}
          {menuItem('Fill Special...', () => setFillOpen(true), close)}
          <MenuSeparator />
          {menuItem('Copy Upper to Lower', () => execCopyRange(font, 65, 90, 97, 'Copy Upper→Lower'), close)}
          {menuItem('Copy Lower to Upper', () => execCopyRange(font, 97, 122, 65, 'Copy Lower→Upper'), close)}
          <MenuSeparator />
          {menuItem('Create Bold', () => createBoldVariant(font), close)}
          {menuItem('Create Outline', () => createOutlineVariant(font), close)}
          {menuItem('Create Oblique...', () => setObliqueOpen(true), close)}
          {font.spacing.value === 'monospace' && menuItem('Create Proportional', () => createProportionalVariant(font), close)}
          {font.spacing.value === 'proportional' && menuItem('Create Monospace...', () => setMonospaceOpen(true), close)}
          {font.color.value
            ? menuItem('Create Monochrome Font', () => createMonochromeVariant(font), close)
            : menuItem('Create Color Font', () => createColorVariant(font), close)}
          {font.spacing.value === 'proportional' && menuItem('Set Advances...', () => setAdvanceOpen(true), close)}
          <MenuSeparator />
          {menuItem('Undo History...', () => setHistoryOpen(true), close)}
          {menuItem('Compare Fonts...', () => setDiffOpen(true), close)}
          {menuItem('Combine Fonts...', () => setCombineOpen(true), close)}
          {/* Transparent and one color leave nothing to split */}
          {(font.color.value?.palette.length ?? 0) > 2 && menuItem('Split Font...', () => setSplitOpen(true), close)}
        </>
      )}
    </Dropdown>
  )
}
