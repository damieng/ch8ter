// Ch8ter's own icons, on a 16 x 16 grid. Solid squares are the pixels of a glyph and lines are the tool acting
// on them. Use Lucide for actions that every program has, such as open, close and copy.

import type { ComponentChildren } from 'preact'

export type IconProps = { size?: number }

function Icon({ size = 16, children }: IconProps & { children: ComponentChildren }) {
  return <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">{children}</svg>
}

function Line({ d }: { d: string }) {
  return <path d={d} fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
}

function Fill({ d, opacity }: { d: string; opacity?: number }) {
  return <path d={d} fill="currentColor" fill-rule="evenodd" opacity={opacity} />
}

/** Draws rows of pixels, divided by slashes, with the top left one at x, y. */
function Pixels({ rows, x, y, size = 2, opacity }: { rows: string; x: number; y: number; size?: number; opacity?: number }) {
  const d = rows.split('/').flatMap((row, j) => [...row.matchAll(/#+/g)].map(run =>
    `M${x + run.index * size} ${y + j * size}h${run[0].length * size}v${size}h${-run[0].length * size}z`)).join('')
  return <Fill d={d} opacity={opacity} />
}

const mirror = (rows: string) => rows.split('/').map(row => [...row].reverse().join('')).join('/')
const flip = (rows: string) => rows.split('/').reverse().join('/')

// F for font where there is little room, and A where the letter has to be the same both ways
const F = '###/#../##./#..'
const TALL_F = '###/#../##./#../#..'
const WIDE_F = '#######/#######/##...../#####../#####../##.....'
const A = '.##./#..#/####/#..#/#..#'

/** An 8 of pixels, for Ch8ter itself. */
export const AppIcon = (props: IconProps) => <Icon {...props}>
  <Pixels rows=".###./#...#/#...#/.###./#...#/#...#/.###." x={3} y={1} />
</Icon>

export const NewFontIcon = (props: IconProps) => <Icon {...props}>
  <Line d="M7.5 2h-4A1.5 1.5 0 0 0 2 3.5v9.7a1.5 1.5 0 0 0 1.5 1.5h9a1.5 1.5 0 0 0 1.5-1.5V7.5M12.7.8v4.6M10.4 3.1H15" />
  <Pixels rows={F} x={4} y={5} />
</Icon>

/** A drafting desk. */
export const WorkspaceIcon = (props: IconProps) => <Icon {...props}>
  <Line d="M3.6 2h8.8l2 7.5H1.6zM3.8 9.5 2.3 14.5M12.2 9.5l1.5 5M3.1 12.2h9.8" />
  <Fill d="M6 4h2v2H6zM8 6h2v2H8z" />
</Icon>

export const SaveIcon = (props: IconProps) => <Icon {...props}>
  <Line d="M3.5 2H11l3 3v7.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 12.5v-9A1.5 1.5 0 0 1 3.5 2zM4.7 14V9.5h6.6V14" />
  <Fill d="M5 2h5v4.5H5zM7.6 3h1.2v2.2H7.6z" />
</Icon>

export const SelectIcon = (props: IconProps) => <Icon {...props}>
  <Line d="M2 4.4V2h2.4M6.8 2h2.4M11.6 2H14v2.4M14 6.8v2.4M14 11.6V14h-2.4M9.2 14H6.8M4.4 14H2v-2.4M2 9.2V6.8" />
  <Pixels rows={F} x={5} y={4} />
</Icon>

/** A letter being measured. */
export const MetricsIcon = (props: IconProps) => <Icon {...props}>
  <Pixels rows={A} x={7} y={1} />
  <Line d="M3 1.7v8.6M1.6 1.7h2.8M1.6 10.3h2.8M7.7 13.8h6.6M7.7 12.4v2.8M14.3 12.4v2.8" />
</Icon>

/** Text on a screen. */
export const PreviewIcon = (props: IconProps) => <Icon {...props}>
  <Line d="M3 2h10a1.5 1.5 0 0 1 1.5 1.5V10a1.5 1.5 0 0 1-1.5 1.5H3A1.5 1.5 0 0 1 1.5 10V3.5A1.5 1.5 0 0 1 3 2zM8 11.5v2.8M5 14.3h6" />
  <Pixels rows="#..#.#/#..#../####.#/#..#.#/#..#.#" x={5} y={4} size={1} />
</Icon>

export const PaletteIcon = (props: IconProps) => <Icon {...props}>
  {[[1, .7, .45], [.7, .45, .25], [.45, .25, .12]].map((row, y) => row.map((opacity, x) =>
    <Fill key={`${x} ${y}`} d={`M${1 + x * 5} ${1 + y * 5}h4v4h-4z`} opacity={opacity} />))}
</Icon>

export const ZoomIcon = (props: IconProps) => <Icon {...props}>
  <Line d="M12.3 7A5.3 5.3 0 1 1 1.7 7a5.3 5.3 0 0 1 10.6 0zM10.9 10.9l3.4 3.4" />
  <Fill d="M5 5h2v2H5zM7 7h2v2H7z" />
</Icon>

/** A letter with a drop shadow. */
export const RestyleIcon = (props: IconProps) => <Icon {...props}>
  <Pixels rows=".###./#...#/#...#/#####/#...#/#...#" x={2} y={1} />
  <Pixels rows="....../..##../.#...#/.....#/.###.#/.#...#/.#...#" x={2} y={1} opacity={.45} />
</Icon>

/** The window that edits a glyph. */
export const EditGlyphIcon = (props: IconProps) => <Icon {...props}>
  <Line d="M7.5 2h-4A1.5 1.5 0 0 0 2 3.5v9A1.5 1.5 0 0 0 3.5 14h9a1.5 1.5 0 0 0 1.5-1.5v-4M14.4 3.4 9.6 8.2l-2.6.8.8-2.6 4.8-4.8a1.27 1.27 0 0 1 1.8 1.8z" />
  <Fill d="M4 10h2v2H4zM6 10h2v2H6zM4 8h2v2H4z" />
</Icon>

/** A stack of fonts. */
export const ContainerIcon = (props: IconProps) => <Icon {...props}>
  <Line d="M2.7 3.7h7.6a1 1 0 0 1 1 1v8.9a1 1 0 0 1-1 1H2.7a1 1 0 0 1-1-1V4.7a1 1 0 0 1 1-1zM5 1.4h8.3a1 1 0 0 1 1 1v9.2" />
  <Pixels rows={F} x={4} y={5} />
</Icon>

/** A pencil leaving pixels behind. */
export const PencilToolIcon = (props: IconProps) => <Icon {...props}>
  <Line d="M14 4.6 7.2 11.4 4 12l.6-3.2L11.4 2A1.84 1.84 0 0 1 14 4.6zM9.8 3.6l2.6 2.6" />
  <Fill d="M1 13h4v2H1z" />
</Icon>

export const LineToolIcon = (props: IconProps) => <Icon {...props}>
  <Pixels rows="......#/.....#./....#../...#.../..#..../.#...../#......" x={1} y={1} />
</Icon>

export const RectangleToolIcon = (props: IconProps) => <Icon {...props}>
  <Pixels rows="#######/#.....#/#.....#/#.....#/#######" x={1} y={3} />
</Icon>

export const EllipseToolIcon = (props: IconProps) => <Icon {...props}>
  <Pixels rows="..###../.#...#./#.....#/#.....#/#.....#/.#...#./..###.." x={1} y={1} />
</Icon>

/** A tipped bucket, with its paint level and a checkerboard of pixels spreading out below the lip. */
export const FillToolIcon = (props: IconProps) => <Icon {...props}>
  <Line d="M7.3 1 1.6 5.8Q2.1 8.9 4.5 10.8L11.5 8.2A4.2 1.7 60 1 0 7.3 1A4.2 1.7 60 0 0 11.5 8.2" />
  <Fill d="M1.95 7.3H9.7l1.8.9-7 2.6Q2.7 9.4 1.95 7.3z" />
  <Pixels rows="..#../.#.#./#.#.#" x={6} y={10} />
</Icon>

export const PropertiesIcon = (props: IconProps) => <Icon {...props}>
  <Pixels rows={F} x={1} y={1} />
  <Line d="M10 3h4.3M10 7h4.3M1.7 11.3h12.6M1.7 14.3h8" />
</Icon>

export const FlipXIcon = (props: IconProps) => <Icon {...props}>
  <Pixels rows={TALL_F} x={0} y={3} />
  <Pixels rows={mirror(TALL_F)} x={10} y={3} opacity={.45} />
  <Line d="M8 1.5v2M8 7v2M8 12.5v2" />
</Icon>

export const FlipYIcon = (props: IconProps) => <Icon {...props}>
  <Pixels rows={WIDE_F} x={4} y={0} size={1} />
  <Pixels rows={flip(WIDE_F)} x={4} y={10} size={1} opacity={.45} />
  <Line d="M1.5 8h2M7 8h2M12.5 8h2" />
</Icon>

/** A letter with the ink and paper of its right half swapped. */
export const InvertIcon = (props: IconProps) => <Icon {...props}>
  <Pixels rows="....####/...#.###/..#.#.##/..##..##/..#.#.##/..#.#.##/....####" x={0} y={1} />
  <Line d="M8 1.7H.7v12.6H8" />
</Icon>

export const RotateCWIcon = (props: IconProps) => <Icon {...props}>
  <Pixels rows={F} x={1} y={7} />
  <Line d="M5.5 2.7a7 7 0 0 1 7 7M10 7.6l2.5 2.6L15 7.6" />
</Icon>

export const RotateCCWIcon = (props: IconProps) => <Icon {...props}>
  <Pixels rows={F} x={9} y={7} />
  <Line d="M10.5 2.7a7 7 0 0 0-7 7M1 7.6l2.5 2.6L6 7.6" />
</Icon>

export const CenterIcon = (props: IconProps) => <Icon {...props}>
  <Pixels rows={A} x={4} y={3} />
  <Line d="M1.5 1.5v13M14.5 1.5v13" />
</Icon>

export const UndoIcon = (props: IconProps) => <Icon {...props}>
  <Line d="M5.5 2.5 2 6l3.5 3.5M2.4 6h7.1a4 4 0 0 1 0 8H6" />
</Icon>

export const RedoIcon = (props: IconProps) => <Icon {...props}>
  <Line d="M10.5 2.5 14 6l-3.5 3.5M13.6 6H6.5a4 4 0 0 0 0 8H10" />
</Icon>

/** A letter with its baseline marked. */
export const DetectIcon = (props: IconProps) => <Icon {...props}>
  <Pixels rows={A} x={1} y={1} />
  <Line d="M1 13.3h9" />
  <Fill d="M15.5 10.6V16l-4-2.7z" />
</Icon>

/** A slider over bytes, with the ones it skips grayed. */
export const ScrubIcon = (props: IconProps) => <Icon {...props}>
  <Line d="M1.5 5h13" />
  <Fill d="M6 1.5h3v7H6z" />
  <Fill d="M1 11h2v3.5H1zM4 11h2v3.5H4z" opacity={.35} />
  <Fill d="M7 11h2v3.5H7zM10 11h2v3.5h-2zM13 11h2v3.5h-2z" />
</Icon>

/** The font a text is in. */
export const FontChoiceIcon = (props: IconProps) => <Icon {...props}>
  <Pixels rows="#####/#..../#..../####./#..../#..../#...." x={3} y={1} />
</Icon>

/** Lines of words. */
export const SampleTextIcon = (props: IconProps) => <Icon {...props}>
  <Pixels rows="###.###/......./#.#####/......./####.##/......./###...." x={1} y={1} />
</Icon>

export const SaveImageIcon = (props: IconProps) => <Icon {...props}>
  <Line d="M14 6.5v-3A1.5 1.5 0 0 0 12.5 2h-9A1.5 1.5 0 0 0 2 3.5v9A1.5 1.5 0 0 0 3.5 14H7M12 8.7v5.8M9.4 12l2.6 2.6 2.6-2.6" />
  <Pixels rows={F} x={4} y={4} />
</Icon>

/** Settings saved under a name: recipes and presets. */
export const BookmarkIcon = (props: IconProps) => <Icon {...props}>
  <Line d="M5 2h6a1 1 0 0 1 1 1v11l-4-3-4 3V3a1 1 0 0 1 1-1z" />
</Icon>

const CORNER = '###/##./#..'

/** The corner of a square that a direction points to. */
export function CornerIcon({ right, bottom, ...props }: IconProps & { right?: boolean; bottom?: boolean }) {
  const rows = right ? mirror(CORNER) : CORNER
  return (
    <Icon {...props}>
      <Line d="M3.5 2h9A1.5 1.5 0 0 1 14 3.5v9a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 12.5v-9A1.5 1.5 0 0 1 3.5 2z" />
      <Pixels rows={bottom ? flip(rows) : rows} x={right ? 7 : 3} y={bottom ? 7 : 3} />
    </Icon>
  )
}
