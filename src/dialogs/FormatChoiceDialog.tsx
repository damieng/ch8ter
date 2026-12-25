import { useId, useState } from 'preact/hooks'
import { Button, Choice, ControlGroup } from '../components/Controls'
import { DialogOverlay } from '../components/DialogOverlay'
import { DialogHeader, DialogActions } from '../components/DialogHeader'
import { submitFields } from '../components/Fields'
import { GlyphSheet } from '../components/GlyphSheet'
import { summarizeLinkOffer } from '../openHash'
import type { FormatChoice } from '../openFile'

interface Props {
  fileName: string
  choices: FormatChoice[]
  onChoose: (choice: FormatChoice) => void
  onCancel: () => void
}

/** Ask which format to use for a file that several can read, showing what each one gives. */
export function FormatChoiceDialog({ fileName, choices, onChoose, onCancel }: Props) {
  const group = useId()
  const [selected, setSelected] = useState(0)
  const summary = summarizeLinkOffer(choices[selected].outcome)

  return (
    <DialogOverlay onClose={onCancel} label="Choose File Format">
      <form noValidate onSubmit={submitFields(() => onChoose(choices[selected]))}
        class="bg-white rounded-lg shadow-2xl border border-gray-300 flex flex-col min-w-[320px] max-w-[min(600px,94vw)] max-h-[90vh]">
        <DialogHeader title="Choose File Format" />
        <div class="px-5 py-4 flex flex-col gap-3 overflow-auto">
          <p class="text-sm text-gray-700 break-words">
            <strong>{fileName}</strong> can be read in more than one way. Pick the one that looks right.
          </p>
          <ControlGroup surface="row" label="File format">
            {choices.map((choice, i) => (
              <Choice key={i} name={group} checked={i === selected} onChange={() => setSelected(i)}>
                {choice.label}
              </Choice>
            ))}
          </ControlGroup>
          {summary?.fonts.map((font, i) => (
            <div key={`${selected}-${i}`} class="flex flex-col gap-1">
              <div class="text-xs text-gray-600">
                {font.glyphWidth}×{font.glyphHeight} · {font.glyphCount} glyphs from {font.startChar}
              </div>
              <div class="border border-gray-200 rounded p-2 bg-white text-black">
                <GlyphSheet font={font} />
              </div>
            </div>
          ))}
        </div>
        <DialogActions>
          <Button onClick={onCancel}>Cancel</Button>
          <Button intent="primary" type="submit">Open</Button>
        </DialogActions>
      </form>
    </DialogOverlay>
  )
}
