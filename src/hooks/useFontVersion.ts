import { useEffect, useState } from 'preact/hooks'
import { effect } from '@preact/signals'
import type { FontInstance } from '../store'

/** Changes shortly after the shapes, colors or metrics of a font do, so that costly drawing waits for a pause in editing. */
export function useFontVersion(font: FontInstance, delay = 150): number {
  const [version, setVersion] = useState(0)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let started = false
    const stop = effect(() => {
      for (const part of [
        // Painting changes pixels in place and only counts up paintVersion
        font.fontData, font.paintVersion, font.color, font.glyphWidth, font.glyphHeight, font.startChar, font.charset,
        font.spacing, font.glyphMeta, font.tracking, font.baseline, font.capHeight,
      ]) part.value
      clearTimeout(timer)
      if (started) timer = setTimeout(() => setVersion(v => v + 1), delay)
      started = true
    })
    return () => { stop(); clearTimeout(timer) }
  }, [font, delay])
  return version
}
