import { useLayoutEffect, useMemo, useRef } from 'preact/hooks'
import { renderVariant } from '../createVariants'
import { useFontVersion } from '../hooks/useFontVersion'
import { type RecipeSettings, recipeOptions } from '../recipes'
import type { FontInstance } from '../store'
import { inkColors, lineUp, shortSample } from '../variantSample'

const WIDTH = 80
const HEIGHT = 44
/** Pixels that most recipes add around the letters. */
const EXTRA = 3

/** A few letters of a font as a recipe draws them. */
export function RecipePicture({ font, recipe }: { font: FontInstance; recipe: RecipeSettings }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const version = useFontVersion(font)
  // By content, as saved recipes are read again each time the menu is drawn
  const drawn = useMemo(() => {
    const sample = shortSample(font)
    const plain = lineUp(renderVariant(font, {}, sample))
    const variant = renderVariant(font, recipeOptions(font, recipe), sample)
    // From the source, so that the letters are as large on every tile
    const scale = plain ? Math.max(1, Math.floor(Math.min(WIDTH / (plain.w + EXTRA), HEIGHT / (plain.h + EXTRA)))) : 1
    return { line: lineUp(variant), colors: inkColors(variant), scale }
  }, [font, version, JSON.stringify(recipe)])

  useLayoutEffect(() => {
    const canvas = ref.current
    const { line, colors } = drawn
    if (!canvas || !line) return
    canvas.width = line.w
    canvas.height = line.h
    const image = new ImageData(line.w, line.h)
    const pixels = new DataView(image.data.buffer)
    line.px.forEach((p, i) => { if (p) pixels.setUint32(i * 4, colors[p]) })
    canvas.getContext('2d')!.putImageData(image, 0, 0)
  }, [drawn])

  const { line, scale } = drawn
  return (
    <span class="flex items-center justify-center overflow-hidden" style={{ width: WIDTH, height: HEIGHT }} aria-hidden="true">
      {line && <canvas ref={ref} class="max-w-full max-h-full object-contain"
        style={{ width: line.w * scale, height: line.h * scale, imageRendering: 'pixelated' }} />}
    </span>
  )
}
