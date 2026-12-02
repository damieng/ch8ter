// Workspace backgrounds: Amiga, Atari ST and classic Mac desktops, drawn in
// plain CSS so they stay crisp at any size. The choice is remembered in
// localStorage.

import { signal } from '@preact/signals'

export type BackgroundGroup = 'Amiga' | 'Atari ST' | 'Macintosh' | 'Windows'

export interface Background {
  id: string
  label: string
  group: BackgroundGroup | null
  /** Inline style for the workspace; null means the plain themed grey. */
  style: Record<string, string> | null
  /** Something drawn over the style that moves. */
  animation?: 'starfield'
}

/** A pixel pattern as a CSS background-image: an SVG drawn with hard edges. */
function svgTile(body: string, w: number, h: number): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges">${body}</svg>`
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
}

function tiled(color: string, body: string, w: number, h: number, scale: number): Record<string, string> {
  return {
    backgroundColor: color,
    backgroundImage: svgTile(body, w, h),
    // Each pattern pixel is drawn `scale` screen pixels wide (1 = true pixel size)
    backgroundSize: `${w * scale}px ${h * scale}px`,
  }
}

const px = (x: number, y: number, fill: string, w = 1, h = 1) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`

export const BACKGROUNDS: Background[] = [
  { id: 'default', label: 'Plain', group: null, style: null },

  // --- Amiga ---
  {
    id: 'amiga-wb13', label: 'Workbench 1.3 (1988)', group: 'Amiga',
    // Workbench 1.x blue: #0055AA is quoted by several references (colour 3 is the orange #FF8800)
    style: { backgroundColor: '#0055aa' },
  },
  {
    id: 'amiga-wb20', label: 'Workbench 2.0 (1990)', group: 'Amiga',
    // Grey of the standard OS 2.x palette (grey, black, white, #3B67A2 blue) as listed with MagicWB
    style: { backgroundColor: '#959595' },
  },
  {
    id: 'amiga-boing', label: 'Boing Demo (1984)', group: 'Amiga',
    style: {
      backgroundColor: '#9a8ab8',
      backgroundImage: 'linear-gradient(#c050c0 2px, transparent 2px), linear-gradient(90deg, #c050c0 2px, transparent 2px)',
      backgroundSize: '48px 48px',
    },
  },

  // --- Atari ST ---
  {
    id: 'atari-gem-green', label: 'TOS Colour Desktop (1985)', group: 'Atari ST',
    // Green snapped to the ST's 3 bits per channel
    style: { backgroundColor: '#00b600' },
  },
  {
    id: 'atari-gem-dither', label: 'TOS Mono Desktop (1985)', group: 'Atari ST',
    // 25% of pixels set, as the mono desktop fill
    style: tiled('#ffffff', px(0, 0, '#000000'), 2, 2, 1),
  },

  // --- Macintosh ---
  {
    id: 'mac-dither', label: 'System 1-6 (1984)', group: 'Macintosh',
    // The 50% grey of the original desktop: a one-pixel checkerboard
    style: tiled('#ffffff', px(0, 0, '#000000') + px(1, 1, '#000000'), 2, 2, 1),
  },
  {
    id: 'mac-platinum', label: 'Mac OS 8 Platinum (1997)', group: 'Macintosh',
    style: { backgroundColor: '#7385b3' },
  },

  // --- Windows ---
  {
    id: 'win31', label: 'Windows 3.1 (1992)', group: 'Windows',
    // "The default was still plain gray": silver, #C0C0C0
    style: { backgroundColor: '#c0c0c0' },
  },
  {
    id: 'win95', label: 'Windows 95 (1995)', group: 'Windows',
    // Teal, #008080, Windows 95's new default
    style: { backgroundColor: '#008080' },
  },
  {
    id: 'win-starfield', label: 'Starfield Simulation (animated)', group: 'Windows',
    // Static fallback / swatch: black with a few stars. The animation is drawn over it.
    style: tiled('#000000',
      px(2, 3, '#ffffff') + px(9, 1, '#c0c0c0') + px(12, 10, '#ffffff') + px(5, 12, '#808080'), 16, 16, 1),
    animation: 'starfield',
  },
]

const KEY = 'ch8ter-background'
const hasLocalStorage = typeof localStorage !== 'undefined'

export function findBackground(id: string | null | undefined): Background {
  return BACKGROUNDS.find(b => b.id === id) ?? BACKGROUNDS[0]
}

function loadBackground(): string {
  if (!hasLocalStorage) return 'default'
  try {
    return findBackground(localStorage.getItem(KEY)).id
  } catch {
    return 'default'
  }
}

export const backgroundId = signal<string>(loadBackground())

export function setBackground(id: string) {
  const next = findBackground(id).id
  backgroundId.value = next
  if (hasLocalStorage) {
    try {
      localStorage.setItem(KEY, next)
    } catch { /* ignore */ }
  }
}
