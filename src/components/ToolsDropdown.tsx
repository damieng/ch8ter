import { useState } from 'preact/hooks'
import { createPortal } from 'preact/compat'
import {
  FlipHorizontal, FlipVertical, Contrast, RotateCw, RotateCcw,
  ArrowUp, ArrowDown, ArrowLeft, ArrowRight, Wrench, ChevronDown
} from 'lucide-preact'
import { CenterHIcon } from './CenterHIcon'
import { type FontInstance } from '../store'
import { createBoldVariant, createOutlineVariant, createProportionalVariant } from '../createVariants'
import {
  flipXBytes, flipYBytes, invertBytes, rotateCWBytes, rotateCCWBytes,
  shiftUp, shiftDown, shiftLeft, shiftRight, centerHorizontalBytes,
} from '../glyphTransforms'
import { execTransformSelection, execCopyRange, execClearSelection, execDeleteSelection } from '../undoHistory'
import { ObliqueDialog } from '../dialogs/ObliqueDialog'
import { MonospaceDialog } from '../dialogs/MonospaceDialog'
import { FontDiffDialog } from '../dialogs/FontDiffDialog'
import { AdvanceDialog } from '../dialogs/AdvanceDialog'
import { UndoHistoryDialog } from '../dialogs/UndoHistoryDialog'
import { Dropdown } from './Dropdown'

const ICON = 16

export function ToolsDropdown({ font }: { font: FontInstance }) {
  const [obliqueOpen, setObliqueOpen] = useState(false)
  const [monospaceOpen, setMonospaceOpen] = useState(false)
  const [diffOpen, setDiffOpen] = useState(false)
  const [advanceOpen, setAdvanceOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)

  function iconBtn(icon: any, title: string, fn: () => void, close: () => void) {
    return (
      <button
        class="p-1.5 hover:bg-blue-50 rounded flex items-center justify-center"
        onClick={() => { fn(); close() }}
        title={title}
      >
        {icon}
      </button>
    )
  }

  function menuItem(label: string, fn: () => void, close: () => void) {
    return (
      <button
        class="flex items-center gap-2 w-full px-3 py-1.5 text-left hover:bg-blue-50 rounded"
        onClick={() => { fn(); close() }}
      >
        {label}
      </button>
    )
  }

  return (
    <Dropdown
      button={<><Wrench size={ICON} />Tools<ChevronDown size={14} /></>}
      popupClass="w-auto"
      extra={<>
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
          <div class="flex items-center gap-0 px-2 py-1">
            {iconBtn(<FlipHorizontal size={ICON} />, 'Flip X', () => execTransformSelection(font, flipXBytes, 'Flip X'), close)}
            {iconBtn(<FlipVertical size={ICON} />, 'Flip Y', () => execTransformSelection(font, flipYBytes, 'Flip Y'), close)}
            {iconBtn(<Contrast size={ICON} />, 'Invert', () => execTransformSelection(font, invertBytes, 'Invert'), close)}
            {iconBtn(<RotateCw size={ICON} />, 'Rotate CW', () => execTransformSelection(font, rotateCWBytes, 'Rotate CW'), close)}
            {iconBtn(<RotateCcw size={ICON} />, 'Rotate CCW', () => execTransformSelection(font, rotateCCWBytes, 'Rotate CCW'), close)}
          </div>
          <div class="flex items-center gap-0 px-2 py-1">
            {iconBtn(<ArrowUp size={ICON} />, 'Shift Up', () => execTransformSelection(font, shiftUp, 'Shift Up'), close)}
            {iconBtn(<ArrowDown size={ICON} />, 'Shift Down', () => execTransformSelection(font, shiftDown, 'Shift Down'), close)}
            {iconBtn(<ArrowLeft size={ICON} />, 'Shift Left', () => execTransformSelection(font, shiftLeft, 'Shift Left'), close)}
            {iconBtn(<ArrowRight size={ICON} />, 'Shift Right', () => execTransformSelection(font, shiftRight, 'Shift Right'), close)}
            {iconBtn(<CenterHIcon size={ICON} />, 'Center Horizontal', () => execTransformSelection(font, centerHorizontalBytes, 'Center H'), close)}
          </div>
          <div class="border-t border-gray-200 my-1" />
          {menuItem('Clear', () => execClearSelection(font), close)}
          {menuItem('Delete', () => execDeleteSelection(font), close)}
          <div class="border-t border-gray-200 my-1" />
          {menuItem('Copy Upper to Lower', () => execCopyRange(font, 65, 90, 97, 'Copy Upper→Lower'), close)}
          {menuItem('Copy Lower to Upper', () => execCopyRange(font, 97, 122, 65, 'Copy Lower→Upper'), close)}
          <div class="border-t border-gray-200 my-1" />
          {menuItem('Create Bold', () => createBoldVariant(font), close)}
          {menuItem('Create Outline', () => createOutlineVariant(font), close)}
          {menuItem('Create Oblique...', () => setObliqueOpen(true), close)}
          {font.spacing.value === 'monospace' && menuItem('Create Proportional', () => createProportionalVariant(font), close)}
          {font.spacing.value === 'proportional' && menuItem('Create Monospace...', () => setMonospaceOpen(true), close)}
          {font.spacing.value === 'proportional' && menuItem('Set Advances...', () => setAdvanceOpen(true), close)}
          <div class="border-t border-gray-200 my-1" />
          {menuItem('Undo History...', () => setHistoryOpen(true), close)}
          {menuItem('Compare Fonts...', () => setDiffOpen(true), close)}
        </>
      )}
    </Dropdown>
  )
}
