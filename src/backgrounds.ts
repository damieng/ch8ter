// Workspace backgrounds: Amiga, Atari ST and classic Mac desktops, drawn in
// plain CSS so they stay crisp at any size. The choice is remembered in
// localStorage.

import { signal } from '@preact/signals'

export type BackgroundGroup = 'Amiga' | 'Atari ST' | 'Macintosh'

export interface Background {
  id: string
  label: string
  group: BackgroundGroup | null
  /** Inline style for the workspace; null means the plain themed grey. */
  style: Record<string, string> | null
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
    // Each pattern pixel is drawn `scale` screen pixels wide, like a low-res desktop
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
    style: { backgroundColor: '#0055aa' },
  },
  {
    id: 'amiga-wb20', label: 'Workbench 2.0 (1990)', group: 'Amiga',
    style: { backgroundColor: '#aaaaaa' },
  },
  {
    id: 'amiga-copper', label: 'Copper Bars (demo scene)', group: 'Amiga',
    style: {
      backgroundColor: '#001133',
      backgroundImage: 'repeating-linear-gradient(180deg, #001133 0 6px, #002266 6px 12px, #0044aa 12px 18px, #0077dd 18px 24px, #0044aa 24px 30px, #002266 30px 36px)',
    },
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
    style: tiled('#ffffff', px(0, 0, '#000000'), 2, 2, 2),
  },
  {
    id: 'atari-gem-hatch', label: 'GEM Desktop Hatch', group: 'Atari ST',
    style: tiled('#ffffff',
      [0, 1, 2, 3, 4, 5, 6, 7].map(i => px(i, 7 - i, '#000000')).join(''), 8, 8, 1),
  },

  // --- Macintosh ---
  {
    id: 'mac-dither', label: 'System 1-6 (1984)', group: 'Macintosh',
    // The 50% grey of the original desktop: a one-pixel checkerboard
    style: tiled('#ffffff', px(0, 0, '#000000') + px(1, 1, '#000000'), 2, 2, 2),
  },
  {
    id: 'mac-platinum', label: 'Mac OS 8 Platinum (1997)', group: 'Macintosh',
    style: { backgroundColor: '#7385b3' },
  },
  {
    id: 'mac-bricks', label: 'System 7 Bricks (1991)', group: 'Macintosh',
    style: tiled('#b4b4b4',
      px(0, 0, '#6e6e6e', 16, 1) + px(0, 1, '#6e6e6e', 1, 7) +
      px(0, 8, '#6e6e6e', 16, 1) + px(8, 9, '#6e6e6e', 1, 7), 16, 16, 2),
  },
  {
    id: 'mac-diamonds', label: 'System 7 Diamonds (1991)', group: 'Macintosh',
    style: tiled('#c4c4c4',
      '<path d="M4 0L8 4L4 8L0 4Z" fill="none" stroke="#707070" stroke-width="1"/>', 8, 8, 2),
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
