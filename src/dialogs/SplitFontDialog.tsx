import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { Button, ControlGroup } from '../components/Controls'
import { CheckboxField, submitFields } from '../components/Fields'
import { DialogActions, DialogHeader } from '../components/DialogHeader'
import { DialogOverlay } from '../components/DialogOverlay'
import { glyphCodeForChar } from '../charsets'
import { checkerPattern } from '../checkerboard'
import { entryStyle } from '../fontColor'
import { colorLabel, splitFont, usedColors } from '../splitFont'
import { type FontInstance, glyphCount } from '../store'

const SAMPLE_GLYPHS = 6
/** Sheets with smoothed edges can have hundreds of colors, so don't tick them all. */
const TICK_ALL_UP_TO = 8

/** The sample glyphs with only one color showing. */
function ColorSample({ font, glyphs, index }: { font: FontInstance; glyphs: number[]; index: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const color = font.color.value
  const w = font.glyphWidth.value
  const h = font.glyphHeight.value

  useEffect(() => {
    const canvas = ref.current
    if (!canvas || !color) return
    const scale = Math.max(1, Math.min(Math.floor(32 / h), Math.floor(240 / (SAMPLE_GLYPHS * w))))
    canvas.width = Math.max(1, glyphs.length) * w * scale
    canvas.height = h * scale
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = checkerPattern(ctx, 4)
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = entryStyle(color.palette[index], '#1e293b')
    glyphs.forEach((g, i) => {
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++)
          if (color.pixels[(g * h + y) * w + x] === index) ctx.fillRect((i * w + x) * scale, y * scale, scale, scale)
    })
  }, [color, glyphs, index, w, h])

  return <canvas ref={ref} class="block" style={{ imageRendering: 'pixelated' }} />
}

export function SplitFontDialog({ font, onClose }: { font: FontInstance; onClose: () => void }) {
  const color = font.color.value
  const colors = useMemo(() => usedColors(font), [color])
  const [chosen, setChosen] = useState<Set<number>>(() =>
    new Set(colors.length <= TICK_ALL_UP_TO ? colors.map(c => c.index) : []))

  const glyphs = useMemo(() => {
    const size = font.glyphWidth.value * font.glyphHeight.value
    const count = glyphCount(font)
    const inked = (g: number) => g >= 0 && g < count && !!color?.pixels.subarray(g * size, (g + 1) * size).some(p => p > 0)
    const letters = Array.from('ABCabc', ch => glyphCodeForChar(ch, font.charset.value) - font.startChar.value).filter(inked)
    // Symbol fonts may have no letters
    return letters.length ? letters : Array.from({ length: count }, (_, g) => g).filter(inked).slice(0, SAMPLE_GLYPHS)
  }, [color])

  if (!color) return null
  const picked = colors.map(c => c.index).filter(index => chosen.has(index))

  function toggle(index: number, on: boolean) {
    setChosen(set => {
      const next = new Set(set)
      if (on) next.add(index)
      else next.delete(index)
      return next
    })
  }

  function handleSplit() {
    if (!picked.length) return
    splitFont(font, picked)
    onClose()
  }

  return (
    <DialogOverlay onClose={onClose} label="Split Font">
      <form noValidate onSubmit={submitFields(handleSplit)}
        class="bg-gray-50 rounded-lg shadow-2xl border border-gray-300 flex flex-col w-[520px] max-w-[95vw] max-h-[90vh]">
        <DialogHeader title="Split Font" />
        <div class="flex flex-col gap-3 px-4 py-3 text-sm min-h-0">
          <p class="text-xs text-gray-600">
            Each color you choose opens as its own font. {font.fileName.value} stays open and unchanged.
          </p>
          <div class="min-h-0 overflow-y-auto grid grid-cols-[auto_auto_1fr] items-center gap-x-4 gap-y-2">
            {colors.map(({ index, glyphs: n }) => [
              <CheckboxField key={index} label={colorLabel(color, index)} checked={chosen.has(index)}
                onChange={on => toggle(index, on)} />,
              <ColorSample key={`sample-${index}`} font={font} glyphs={glyphs} index={index} />,
              <span key={`count-${index}`} class="text-xs text-gray-600">{n} {n === 1 ? 'glyph' : 'glyphs'}</span>,
            ])}
          </div>
          <ControlGroup surface="row" label="Choose colors">
            <Button onClick={() => setChosen(new Set(colors.map(c => c.index)))}>Select All</Button>
            <Button onClick={() => setChosen(new Set())}>Select None</Button>
          </ControlGroup>
        </div>
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button intent="primary" type="submit" disabled={!picked.length}>
            {picked.length > 1 ? `Split into ${picked.length} Fonts` : 'Split'}
          </Button>
        </DialogActions>
      </form>
    </DialogOverlay>
  )
}
