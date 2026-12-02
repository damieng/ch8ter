import { useEffect, useRef } from 'preact/hooks'
import { createStars, stepStars, project } from '../starfield'

const STAR_COUNT = 180
const SPEED = 0.28 // depth units per second: about 3.5 s from the back to the viewer

/**
 * An animated "flying through space" backdrop, after the Windows 3.1 Starfield
 * Simulation screen saver. Fills its parent, sits behind the windows and takes
 * no clicks. People who ask for reduced motion get a still sky instead.
 */
export function Starfield() {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return

    const rng = Math.random
    const stars = createStars(STAR_COUNT, rng)
    const reduceMotion = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
    let raf = 0
    let last = 0

    function draw() {
      const w = canvas!.width
      const h = canvas!.height
      ctx!.fillStyle = '#000'
      ctx!.fillRect(0, 0, w, h)
      for (const s of stars) {
        const p = project(s, w, h)
        const v = Math.round(255 * p.bright)
        ctx!.fillStyle = `rgb(${v},${v},${v})`
        ctx!.fillRect(Math.round(p.px), Math.round(p.py), p.size, p.size)
      }
    }

    function fit() {
      // One canvas pixel per screen pixel: hard-edged stars, like the original
      canvas!.width = canvas!.clientWidth
      canvas!.height = canvas!.clientHeight
      draw()
    }

    function frame(t: number) {
      const dt = last ? Math.min((t - last) / 1000, 0.1) : 0
      last = t
      stepStars(stars, SPEED * dt, rng)
      draw()
      raf = requestAnimationFrame(frame)
    }

    fit()
    const obs = new ResizeObserver(fit)
    obs.observe(canvas)
    if (!reduceMotion) raf = requestAnimationFrame(frame)
    return () => {
      cancelAnimationFrame(raf)
      obs.disconnect()
    }
  }, [])

  return (
    <canvas
      ref={canvasRef}
      class="absolute inset-0 w-full h-full pointer-events-none"
      aria-hidden="true"
    />
  )
}
