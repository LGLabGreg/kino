import type { Span } from '@/registry/lib/chart-math'
import type { Band, BandGaps, NumberScale } from '@/registry/lib/chart-scale'
import type { LinePoint } from '@/registry/lib/line-path'

/*
 * The geometry of layers that run level through each stop and join the next
 * with an S, as the Funnel chart's nested layers and the Stream chart's
 * stacked ones do. A layer's level stretch is its stop's band, so the band
 * scale places it and the server draws it as the browser does. Each layer is
 * two points a stop, one at each end of its level, which `alignLines` pairs
 * and `pointsAt` moves as they do a line's, and everything drawn on a layer
 * (its columns, its seam, the guides that meet it) is read from those points.
 */

/**
 * How the layers are drawn: `terraces`, one unbroken band, level at each
 * stop; or `bridges`, a solid column where something was counted and a pale
 * curve joining it to the next.
 */
type LayerVariant = 'terraces' | 'bridges'

/** The end of a stop's level, whose start has the stop's own key. */
const END = '\u0000end'

/** Past this many stops, a level leaves its curves less room, so a day still reads as a day. */
const MANY_STOPS = 14

/**
 * The share of a step that each stop's level takes: few stops, many stops,
 * and stops down the page, where a level's length is a height.
 */
const LEVELS = {
  terraces: { few: 0.44, many: 0.2, down: 0.5 },
  bridges: { few: 0.5, many: 0.56, down: 0.41 },
} as const satisfies Record<LayerVariant, { few: number; many: number; down: number }>

/** The longest a bridge's column gets, in px, so a few stops in a wide plot stay columns. */
const LONGEST_COLUMN = 60

/** Whether `count` stops are too many to tell apart at a glance: their callouts wait to be lit. */
function isCrowded(count: number): boolean {
  return count > MANY_STOPS
}

/**
 * The room between `count` stops' levels, along a plot `length` px long, 0
 * until it is measured, or down it when `down`: terraces keep half a gap
 * before the first and after the last, which `layerPoints` then fills to
 * the plot's edges; bridges start on a column and end on one.
 */
function layerGaps(
  variant: LayerVariant,
  count: number,
  length: number,
  down: boolean,
): Required<BandGaps> {
  const shares = LEVELS[variant]
  const level = down ? shares.down : isCrowded(count) ? shares.many : shares.few
  if (variant === 'terraces') return { gap: 1 - level, outer: (1 - level) / 2 }
  // `count - 1` steps and one level fill the plot, so this level is the longest column.
  const longest =
    !down && count > 1 && length > LONGEST_COLUMN
      ? (LONGEST_COLUMN * (count - 1)) / (length - LONGEST_COLUMN)
      : 1
  return { gap: 1 - Math.min(level, longest), outer: 0 }
}

/** A stop as a layer reads it. */
interface LayerStop {
  key: string
  index: number
  band: Band
}

/**
 * A layer's points through `stops`: two each, at the ends of its level, from
 * the top of its span to its bottom. With `open`, the first level starts at
 * the plot's start and the last ends at its end. A missing span is a gap.
 */
function layerPoints(
  stops: readonly LayerStop[],
  spans: readonly (Span | null)[],
  scale: NumberScale,
  open: boolean,
): LinePoint[] {
  return stops.flatMap(({ key, index, band }, at) => {
    const span = spans[index] ?? null
    const middle = 1 - scale.place(0)
    const across = {
      y: span ? 1 - scale.place(span[1]) : middle,
      base: span ? 1 - scale.place(span[0]) : middle,
      defined: span !== null,
    }
    const start = open && at === 0 ? 0 : band.start
    const end = open && at === stops.length - 1 ? 1 : band.start + band.size
    return [
      { key, x: start, ...across },
      { key: key + END, x: end, ...across },
    ]
  })
}

/** A stop's level on a layer: its two ends along the plot, and its top and bottom, as fractions from the plot's start and top. */
interface LayerLevel {
  start: number
  end: number
  top: number
  bottom: number
}

/** The level at the stop `key` among a layer's points, wherever a move has them; null where the layer has none. */
function levelAt(points: readonly LinePoint[], key: string): LayerLevel | null {
  const start = points.find((point) => point.key === key)
  const end = points.find((point) => point.key === key + END)
  if (!start?.defined || !end) return null
  return {
    start: start.x,
    end: end.x,
    top: start.y,
    bottom: start.base ?? start.y,
  }
}

/**
 * The outline of several layers' points together: the top of the highest and
 * the bottom of the lowest at each point, which a guide runs up to.
 */
function outlineOf(layers: readonly (readonly LinePoint[])[]): LinePoint[] {
  const [first] = layers
  if (!first) return []
  return first.map((point, at) => {
    const here = layers.flatMap((layer) => (layer[at]?.defined ? [layer[at]] : []))
    if (here.length === 0) return point
    return {
      ...point,
      y: Math.min(...here.map(({ y }) => y)),
      base: Math.max(...here.map(({ y, base }) => base ?? y)),
      defined: true,
    }
  })
}

/** How far a callout keeps from either end of the plot, where the plot runs to an edge that would cut it, in px. */
const CALLOUT_INSET = 8

/** The least room between two callouts, in px. */
const CALLOUT_GAP = 8

/**
 * Which stops keep a callout at rest, by index, from each stop's centre
 * along a plot `length` px long and the px the widest callout takes: every
 * one, or every third, fourth and so on, counted from the last, so the latest
 * always shows. The ones at the ends are held inside the plot, so they sit
 * closer to their neighbours than their stops do. None among many stops,
 * whose callouts wait for the one that is lit, or before the plot is
 * measured.
 */
function restingStops(
  centres: readonly number[],
  length: number,
  widest: number,
): number[] {
  const count = centres.length
  if (count === 0 || length <= 0 || isCrowded(count)) return []
  const nearest = widest / 2 + CALLOUT_INSET
  const placed = centres.map((centre) =>
    Math.max(nearest, Math.min(centre, length - nearest)),
  )
  const fits = (shown: readonly number[]) =>
    shown.every(
      (at, index) =>
        index === 0 || placed[at]! - placed[shown[index - 1]!]! >= widest + CALLOUT_GAP,
    )
  for (let every = 1; ; every = every === 1 ? 3 : every + 1) {
    const shown = centres.flatMap((_, at) => ((count - 1 - at) % every === 0 ? [at] : []))
    if (fits(shown)) return shown
  }
}

/**
 * An outline whose every stop is as high as the highest of it and its two
 * neighbours, so a label over a narrow column clears the ones beside it.
 */
function roofOf(outline: readonly LinePoint[]): LinePoint[] {
  return outline.map((point, at) => {
    const near = outline
      .slice(Math.max(0, at - 2), at + 3)
      .filter(({ defined }) => defined)
    return { ...point, y: Math.min(point.y, ...near.map(({ y }) => y)) }
  })
}

/**
 * How a column ends against what is beside it: `outer`, the edge of the
 * whole; `touching` the next layer of a stack; or `inside` the layer it is a
 * part of, `room` of the plot away from that layer's own end.
 */
type LayerEnd =
  | { kind: 'outer' }
  | { kind: 'touching' }
  | { kind: 'inside'; room: number }

/**
 * How a layer's column ends at a stop, read from its `own` span and those of
 * the other layers standing there, the ones `before` it in the order they
 * are drawn and the ones `after`: inside the last one before that holds it,
 * touching one that starts where it ends, or at the edge of the whole.
 */
function layerEnds(
  own: Span,
  before: readonly Span[],
  after: readonly Span[],
  scale: NumberScale,
): { top: LayerEnd; bottom: LayerEnd } {
  const whole = before.filter(([low, high]) => low <= own[0] && high >= own[1]).at(-1)
  if (whole) {
    const room = (outer: number, inner: number): LayerEnd => ({
      kind: 'inside',
      room: Math.abs(scale.place(outer) - scale.place(inner)),
    })
    return { top: room(whole[1], own[1]), bottom: room(whole[0], own[0]) }
  }
  const others = [...before, ...after]
  const end = (touches: boolean): LayerEnd => ({ kind: touches ? 'touching' : 'outer' })
  return {
    top: end(others.some(([low]) => low === own[1])),
    bottom: end(others.some(([, high]) => high === own[0])),
  }
}

/** Where a stop's level is drawn as a column, and how it ends at its top and its bottom. */
interface LayerColumn {
  level: LayerLevel
  top: LayerEnd
  bottom: LayerEnd
}

const percent = (fraction: number) => `${Math.round(fraction * 1_000_000) / 10_000}%`

/** Clips to nothing, for a stop a layer has no column at. */
const NO_COLUMN = 'inset(50%)'

/**
 * A column as two clips of the whole plot: the `column` itself, cut apart
 * from the layers it touches and round, by `radius`, at the ends of the
 * whole; and the `air` behind it, the card's own colour, which parts it from
 * its bridges and from the layer it is inside. Layers that run down the
 * page, so a column's top is at its left; they are symmetric, so right to
 * left changes nothing there.
 */
function columnClips(
  { level, top, bottom }: LayerColumn,
  { down, rtl, radius }: { down: boolean; rtl: boolean; radius: string },
): { column: string; air: string } {
  const height = level.bottom - level.top
  if (height <= 0) return { column: NO_COLUMN, air: NO_COLUMN }
  const cut = (end: LayerEnd) =>
    end.kind === 'touching' ? `min(0.75px, ${percent(height * 0.2)})` : '0px'
  const past = (end: LayerEnd) =>
    end.kind === 'outer'
      ? '-1px'
      : end.kind === 'touching'
        ? '0px'
        : `-1 * min(2px, ${percent(end.room * 0.4)})`
  const shape = (across: (end: LayerEnd) => string, along: string) => {
    const high = `calc(${percent(level.top)} + ${across(top)})`
    const low = `calc(${percent(1 - level.bottom)} + ${across(bottom)})`
    const start = `calc(${percent(level.start)} + ${along})`
    const end = `calc(${percent(1 - level.end)} + ${along})`
    if (down) return `${start} ${low} ${end} ${high}`
    return rtl ? `${high} ${start} ${low} ${end}` : `${high} ${end} ${low} ${start}`
  }
  const high = top.kind === 'outer' ? radius : '0px'
  const low = bottom.kind === 'outer' ? radius : '0px'
  const corners = down ? `${high} ${low} ${low} ${high}` : `${high} ${high} ${low} ${low}`
  return {
    column: `inset(${shape(cut, '0px')} round ${corners})`,
    air: `inset(${shape(past, '-2px')})`,
  }
}

export {
  CALLOUT_GAP,
  CALLOUT_INSET,
  columnClips,
  isCrowded,
  type LayerColumn,
  type LayerEnd,
  layerEnds,
  layerGaps,
  type LayerLevel,
  layerPoints,
  type LayerStop,
  type LayerVariant,
  levelAt,
  outlineOf,
  restingStops,
  roofOf,
}
