'use client'

import { IconPlaceholder } from '@/registry/icons/icon-placeholder'
import { areaPathThrough } from '@/registry/lib/area-fill'
import { barBand } from '@/registry/lib/chart-bar-marks'
import { localeTag } from '@/registry/lib/chart-base'
import { useCartesian } from '@/registry/lib/chart-cartesian'
import { mirror, unitFrame } from '@/registry/lib/chart-line'
import {
  type ChartMark,
  labelBox,
  labelsMeet,
  type ReadingDirection,
} from '@/registry/lib/chart-math'
import {
  nearestRows,
  type RowSpan,
  type ViewSpan,
  widened,
} from '@/registry/lib/chart-range'
import type { ChartRangeState } from '@/registry/lib/chart-range-layer'
import {
  forcedSeriesTextColor,
  seriesColor,
  usePointsMove,
} from '@/registry/lib/chart-root'
import { useLocale } from '@/registry/lib/clock'
import { CutTooltip } from '@/registry/lib/cut'
import { weekStart } from '@/registry/lib/dates'
import { gripVariants } from '@/registry/lib/grip'
import {
  type AlignedPoint,
  alignLines,
  type LinePoint,
  lonePointsThrough,
  pathThrough,
  pointsAt,
} from '@/registry/lib/line-path'
import { rangeBrush, type RangePart } from '@/registry/lib/range-control'
import {
  categoryNames,
  DATE_GAP_PX,
  datesOf,
  highestOf,
  stretched,
  stripBars,
  stripBins,
  type StripDate,
  type StripName,
  stripPoints,
  timeNames,
} from '@/registry/lib/range-strip'
import {
  type PartProps,
  type PrimitiveHandle,
  usePart,
  usePrimitive,
} from '@ui-sdk/react/primitive'
import {
  type CSSProperties,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'

import { cn } from '@/lib/utils'

/*
 * A strip under a chart that shows its whole period in small, with the range
 * the plot shows marked on it as a window. The plot and the strip read one
 * range (`ChartRangeState`), so a drag moves both at once: the window's two
 * places, `--low` and `--high` from the physical left, are written straight
 * to the strip with no render, and everything on it is placed from them. The
 * strip's own value axis fits the whole period and never moves with the range.
 */

/** The strip's length until the plot has been measured, in px. */
const LIKELY_WIDTH_PX = 720

type RangeBrushProps = Omit<PartProps<'div'>, 'children'>

/**
 * The strip, written inside a Line, Area, upright Bar, Composed or Candle chart that
 * has a `range` or a `defaultRange`. Drag either end or the window between
 * them, press the strip to bring the window there, or press a name under it
 * to show that month, quarter or year; a double press shows everything.
 */
function RangeBrush(props: RangeBrushProps) {
  const { range } = useCartesian().frame
  if (!range) {
    throw new Error(
      '`RangeBrush` changes the range of the chart around it: give the chart `range`, or `defaultRange={null}` to start on the whole period.',
    )
  }
  return <RangeStrip range={range} {...props} />
}

function RangeStrip({
  range,
  className,
  ...props
}: RangeBrushProps & { range: ChartRangeState }) {
  const chart = useCartesian()
  const { messages, direction, label } = chart
  const { drawn, follow } = range
  const hasRows =
    range.stops.length > 0 && (chart.status === 'ready' || chart.status === 'hidden')
  const wordsOf = ({ first, last }: RowSpan, short?: boolean) =>
    chart.rowsText(chart.current[first]!, chart.current[last]!, short)
  const brush = usePrimitive(rangeBrush, {
    stops: range.stops,
    edges: range.edges,
    least: range.least,
    range: range.range,
    onRangeChange: (next, details) => void range.set(next, details),
    onRangeCommit: (_, details) => range.release(details),
    onSpanChange: (span, details) => {
      if (span) range.hold(span, details)
      else range.release(null)
    },
    words: (rows) => wordsOf(rows),
    now: range.now,
  })

  const track = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const write = (span: ViewSpan) => {
      for (const [name, place] of Object.entries(placesOf(span, direction)))
        track.current?.style.setProperty(name, String(place))
    }
    write(drawn())
    return follow(write)
  })

  const rows = useShownRows(range, chart.frame.view)
  const width = chart.plotSize.width
  const dates =
    hasRows && width > 0
      ? datesOf(rows, range.edges, width, wordsOf, chart.textWidth)
      : null
  const dateOf = (key: StripDate) =>
    dates ? { text: dates.texts[key], shown: key in dates.boxes } : undefined
  const startSide = direction === 'rtl' ? 'high' : 'low'
  const endSide = direction === 'rtl' ? 'low' : 'high'

  const strip = usePart(
    brush,
    'strip',
    {},
    {
      className:
        'relative isolate h-11 touch-pan-y border-b border-line forced-colors:border-[CanvasText]',
      children: hasRows && (
        <>
          <StripDrawing />
          <RangeEnd
            brush={brush}
            part='start'
            side={startSide}
            label={messages.rangeStart}
            date={dateOf('start')}
          />
          <RangeEnd
            brush={brush}
            part='end'
            side={endSide}
            label={messages.rangeEnd}
            date={dateOf('end')}
          />
          <RangeWindow
            brush={brush}
            label={messages.rangeWindow}
            date={dateOf('joined')}
          />
        </>
      ),
    },
  )
  return usePart(
    brush,
    'root',
    {},
    {
      'aria-label': messages.rangeOf(label),
      ...props,
      className: cn(
        '@container pt-3 pb-7 tabular-nums select-none [grid-area:range]',
        className,
      ),
      children: (
        // Contained, since a grip, a date or a name at either end stands past the plot, which would scroll the page.
        <div
          ref={track}
          className='group/strip relative contain-layout [--out:clamp(0px,(48px-(var(--high)-var(--low))*100cqw)/2,12px)]'
          style={placesOf(chart.frame.view, direction)}
        >
          {strip}
          {dates && (
            <StripNames
              brush={brush}
              boxes={dates.boxes}
              wordsOf={wordsOf}
              width={width}
            />
          )}
        </div>
      ),
    },
  )
}

/** The window's sides as fractions of the strip from the physical left. */
function placesOf({ start, end }: ViewSpan, direction: ReadingDirection) {
  const places =
    direction === 'rtl'
      ? { '--low': 1 - end, '--high': 1 - start }
      : { '--low': start, '--high': end }
  return places as CSSProperties & typeof places
}

/** The rows the plot shows now, a row at a time through a drag or a glide. */
function useShownRows({ drawn, follow, edges, least }: ChartRangeState, view: RowSpan) {
  const [rows, setRows] = useState<RowSpan>({ first: view.first, last: view.last })
  useLayoutEffect(() => {
    const read = (span: ViewSpan) => {
      const next = nearestRows(span, edges, least)
      setRows((was) => (was.first === next.first && was.last === next.last ? was : next))
    }
    read(drawn())
    return follow(read)
  }, [drawn, follow, edges, least])
  // Once the data has changed, state still holds rows that went, or none, until the effect reads again.
  const isStale = rows.last < rows.first || rows.last >= edges.starts.length
  return isStale ? { first: view.first, last: view.last } : rows
}

type Brush = PrimitiveHandle<typeof rangeBrush>

const dateClassName = cn(
  'text-foreground absolute top-full mt-1.75 flex items-center gap-1 rounded-(--control-radius-xs) px-1.5 py-0.5 font-medium whitespace-nowrap forced-color-adjust-none',
  // The date is 20px tall, and its target 24px.
  'before:absolute before:inset-x-0 before:-inset-y-0.5',
  'transition-[background-color,color,opacity] duration-(--motion-press-duration) ease-(--motion-press-fade-easing)',
)

/** Each date: in a pill while its part is held or focused, and gone while a focused name it covers shows. */
const stripDateClassNames: Record<StripDate, string> = {
  start:
    'group-has-[[data-covered~=start]:focus-visible]/strip:opacity-0 group-focus-visible/grip:bg-foreground group-focus-visible/grip:text-background group-data-dragging/grip:bg-foreground group-data-dragging/grip:text-background forced-colors:group-focus-visible/grip:bg-[Highlight] forced-colors:group-focus-visible/grip:text-[HighlightText] forced-colors:group-data-dragging/grip:bg-[Highlight] forced-colors:group-data-dragging/grip:text-[HighlightText]',
  end: 'group-has-[[data-covered~=end]:focus-visible]/strip:opacity-0 group-focus-visible/grip:bg-foreground group-focus-visible/grip:text-background group-data-dragging/grip:bg-foreground group-data-dragging/grip:text-background forced-colors:group-focus-visible/grip:bg-[Highlight] forced-colors:group-focus-visible/grip:text-[HighlightText] forced-colors:group-data-dragging/grip:bg-[Highlight] forced-colors:group-data-dragging/grip:text-[HighlightText]',
  joined:
    'group-has-[[data-covered~=joined]:focus-visible]/strip:opacity-0 group-has-[[role=slider]:focus-visible]/strip:bg-foreground group-has-[[role=slider]:focus-visible]/strip:text-background group-has-[[role=slider][data-dragging]]/strip:bg-foreground group-has-[[role=slider][data-dragging]]/strip:text-background forced-colors:group-has-[[role=slider]:focus-visible]/strip:bg-[Highlight] forced-colors:group-has-[[role=slider]:focus-visible]/strip:text-[HighlightText] forced-colors:group-has-[[role=slider][data-dragging]]/strip:bg-[Highlight] forced-colors:group-has-[[role=slider][data-dragging]]/strip:text-[HighlightText]',
}

const hiddenDateClassName = 'pointer-events-none opacity-0'

/*
 * Each end is a target 24px wide around its side of the window, `--at`. Where
 * the window is too narrow to hold both and a stretch between them to drag,
 * they step outside it by `--out`, and its grip most of the way with it.
 */
const sideClassNames = {
  low: '[--at:var(--low)*100cqw] [--away:-1]',
  high: '[--at:var(--high)*100cqw] [--away:1]',
}

interface StripDateProps {
  text: string
  shown: boolean
}

/** One end of the window: its grip, and its date under the strip, which drags it too. */
function RangeEnd({
  brush,
  part,
  side,
  label,
  date,
}: {
  brush: Brush
  part: Exclude<RangePart, 'window'>
  side: keyof typeof sideClassNames
  label: string
  date: StripDateProps | undefined
}) {
  return usePart(
    brush,
    'part',
    { value: part },
    {
      'aria-label': label,
      className: cn(
        'group/grip absolute inset-y-0 left-[calc(var(--hold)-12px)] w-6 cursor-ew-resize touch-pan-y [--hold:calc(var(--at)+var(--out)*var(--away))] focus-visible:outline-hidden aria-disabled:cursor-default pointer-coarse:before:absolute pointer-coarse:before:inset-y-0 pointer-coarse:before:-inset-x-2',
        sideClassNames[side],
      ),
      children: (
        <>
          <span
            aria-hidden
            className='pointer-events-none absolute inset-y-0 left-[calc(12px-var(--out)*var(--away)*0.4)] z-10 flex -translate-x-1/2 items-center'
          >
            <span
              className={cn(
                gripVariants({ variant: 'data' }),
                'h-5 w-1.25 motion-safe:group-data-dragging/grip:scale-y-125',
              )}
            />
          </span>
          {date && (
            <span
              aria-hidden
              className={cn(
                dateClassName,
                stripDateClassNames[part],
                'left-[calc(12px-var(--hold))] translate-x-[clamp(-6px,var(--at)-50%,100cqw-100%+6px)]',
                !date.shown && hiddenDateClassName,
              )}
            >
              <bdi>{date.text}</bdi>
            </span>
          )}
        </>
      ),
    },
  )
}

/** The window between the two ends, and the one date under a short one, whose grip moves it where it is too narrow to take hold of. */
function RangeWindow({
  brush,
  label,
  date,
}: {
  brush: Brush
  label: string
  date: StripDateProps | undefined
}) {
  const part = usePart(
    brush,
    'part',
    { value: 'window' },
    {
      'aria-label': label,
      className:
        'group/window absolute inset-y-0 left-[calc(var(--low)*100cqw+var(--room))] right-[calc((1-var(--high))*100cqw+var(--room))] cursor-grab touch-pan-y [--room:calc(12px-var(--out))] focus-visible:outline-hidden data-dragging:cursor-grabbing aria-disabled:cursor-default',
      children: (
        <>
          <span
            aria-hidden
            className='bg-foreground/5 border-foreground/25 group-data-dragging/window:bg-foreground/8 dark:bg-foreground/8 group-focus-visible/window:ring-ring/50 pointer-events-none absolute inset-y-0 -inset-x-(--room) border-x transition-colors duration-(--motion-press-duration) ease-(--motion-press-fade-easing) group-focus-visible/window:rounded-(--control-radius-xs) group-focus-visible/window:ring-2 forced-colors:border-[CanvasText]'
          />
          {date && (
            <span
              aria-hidden
              className={cn(
                dateClassName,
                stripDateClassNames.joined,
                'max-w-[calc(100cqw+12px)]',
                'left-[calc(-1*(var(--low)*100cqw+var(--room)))] translate-x-[clamp(-6px,(var(--low)+var(--high))*50cqw-50%,100cqw-100%+6px)]',
                !date.shown && hiddenDateClassName,
              )}
            >
              <IconPlaceholder
                lucide='GripVerticalIcon'
                tabler='IconGripVertical'
                hugeicons='DragDropVerticalIcon'
                phosphor='DotsSixVerticalIcon'
                remixicon='RiDraggable'
                aria-hidden
                className='size-3 shrink-0 opacity-60'
              />
              <bdi data-cut className='truncate'>
                {date.text}
              </bdi>
            </span>
          )}
        </>
      ),
    },
  )
  return part && <CutTooltip text={date?.text} render={part} />
}

type DateBoxes = ReturnType<typeof datesOf>['boxes']

/** The dates a name's box meets, or nothing when it stands clear. */
function coveredBy(name: readonly [number, number], boxes: DateBoxes) {
  const over = Object.entries(boxes)
    .filter(([, box]) => labelsMeet(name, box, DATE_GAP_PX))
    .map(([date]) => date)
  return over.length > 0 ? over.join(' ') : undefined
}

/** The names under the strip, each a press away: a month's, a quarter's or a year's, or categories'. One a date stands over steps aside. */
function StripNames({
  brush,
  boxes,
  wordsOf,
  width,
}: {
  brush: Brush
  boxes: DateBoxes
  wordsOf: (rows: RowSpan) => string
  width: number
}) {
  const { frame, current, locale, messages, textWidth, direction } = useCartesian()
  const stops = frame.range?.stops ?? []
  const least = frame.range?.least ?? 1
  const { scale } = frame.x
  const names =
    scale.kind === 'time'
      ? timeNames(stops, scale, width, textWidth, locale)
      : categoryNames(
          stops,
          current.map(({ band }) => band),
          width,
          textWidth,
        )
  return usePart(
    brush,
    'names',
    {},
    {
      'aria-label': messages.rangeJump,
      children: names.map((name) => (
        <StripNameButton
          key={name.key}
          brush={brush}
          name={name}
          label={messages.rangeShow(wordsOf(widened(name.rows, stops.length - 1, least)))}
          place={direction === 'rtl' ? 1 - name.place : name.place}
          covered={coveredBy(labelBox(name.place, textWidth(name.text), width), boxes)}
        />
      )),
    },
  )
}

function StripNameButton({
  brush,
  name: { key, text, rows },
  label,
  place,
  covered,
}: {
  brush: Brush
  name: StripName
  label: string
  /** From the physical left. */
  place: number
  /** The dates that stand over it, in words. */
  covered: string | undefined
}) {
  return usePart(
    brush,
    'name',
    { value: key, first: rows.first, last: rows.last },
    {
      'aria-label': label,
      ...{ 'data-covered': covered },
      style: { '--place': place } as CSSProperties,
      className: cn(
        'text-muted-foreground hover:text-foreground absolute top-full left-0 mt-1 flex h-6 min-w-6 translate-x-[clamp(-6px,var(--place)*100cqw-50%,100cqw-100%+6px)] items-center justify-center rounded-(--control-radius-xs) px-1.5 whitespace-nowrap transition-[color,opacity] duration-(--motion-press-duration) ease-(--motion-press-fade-easing)',
        covered && 'not-focus-visible:pointer-events-none not-focus-visible:opacity-0',
        'focus-visible:bg-muted focus-visible:text-foreground focus-visible:ring-ring/50 focus-visible:ring-3 focus-visible:outline-hidden',
      ),
      children: <bdi>{text}</bdi>,
    },
    'button',
  )
}

/** What one series draws on the strip: its fill, its bars, the ribbon from its lowest value to its highest, its line or its points. */
type StripShape = 'fill' | 'bars' | 'ribbon' | 'line' | 'points'

interface StripMark {
  series: string
  shape: StripShape
  points: readonly LinePoint[]
  /** Each bar's length along the strip, by its key. */
  sizes?: ReadonlyMap<string | null, number>
  baseline: number
}

/** The shapes each kind of mark is drawn as, and the order they stand in, the first at the back. */
const shapesOf = {
  area: ['fill', 'line'],
  bar: ['bars'],
  line: ['line'],
  point: ['points'],
} satisfies Record<ChartMark, readonly StripShape[]>
const SHAPES: readonly StripShape[] = ['fill', 'bars', 'ribbon', 'line', 'points']

/** Every series over the whole period, each value axis stretched to its part of the strip. */
function useStripMarks(): StripMark[] {
  const chart = useCartesian()
  const { current, series, hidden, stack, frame, plotSize } = chart
  const firstDay = weekStart(useLocale(localeTag(chart.locale)))
  const { scale } = frame.x
  const bands = current.map(({ band }) => band)
  const bins = stripBins(
    frame.range?.stops ?? [],
    plotSize.width || LIKELY_WIDTH_PX,
    scale.kind === 'time'
      ? { timeZone: scale.timeZone, unit: scale.unit, firstDay }
      : null,
  )
  const overall = chart.overall()
  // A bar made of several values, such as a price's low and high, floats: in small, a row of them reads as loose dashes, so they join into a ribbon.
  const floats = (key: string) =>
    overall(key).mark === 'bar' && chart.partNames(key).length > 0
  const bars = series.filter((key) => overall(key).mark === 'bar' && !floats(key))
  const drawn = series.map((key) => {
    const { mark, spans, scale: values, baseline } = overall(key)
    const own = { spans, scale: values, baseline, flat: hidden.includes(key) }
    const shape = {
      key,
      mark,
      axis: frame.axisOf(key),
      band: values.band,
      baseline: 1 - baseline,
      shapes: floats(key) ? (['ribbon'] as const) : shapesOf[mark],
    }
    if (!bars.includes(key)) {
      const has = (row: number) => chart.rowOf(key, current[row]!) !== null
      return {
        ...shape,
        points: stripPoints(bins, bands, has, own, mark === 'area' || floats(key)),
        sizes: undefined,
      }
    }
    const slotOf = (band: (typeof bands)[number]) =>
      barBand(
        band,
        key,
        bars,
        hidden,
        stack,
        (bar) => overall(bar).stack,
        0,
        () => true,
      )
    const placed = stripBars(bins, bands, slotOf, own)
    return {
      ...shape,
      points: placed.map(({ key: bin, start, size, top, base, defined }) => ({
        key: bin,
        x: start + size / 2,
        y: top,
        base,
        defined,
      })),
      sizes: new Map(placed.map((bar) => [bar.key, bar.size])),
    }
  })
  const highest = new Map(
    [...new Set(drawn.map(({ axis }) => axis))].map((axis) => [
      axis,
      highestOf(
        drawn.flatMap((one) => (one.axis === axis ? one.points.map(({ y }) => y) : [])),
      ),
    ]),
  )
  const marks = drawn.flatMap(({ key, shapes, axis, band, points, sizes, baseline }) => {
    const fit = (height: number) => stretched(height, highest.get(axis) ?? 0, band)
    const fitted = points.map((point) => ({
      ...point,
      y: fit(point.y),
      ...(point.base === undefined ? {} : { base: fit(point.base) }),
    }))
    return shapes.map((shape) => ({
      series: key,
      shape,
      points: fitted,
      sizes,
      baseline: fit(baseline),
    }))
  })
  return SHAPES.flatMap((shape) => marks.filter((mark) => mark.shape === shape))
}

/** The series in small, in colour inside the window and grey outside it. */
function StripDrawing() {
  const marks = useStripMarks()
  return (
    <div aria-hidden className='pointer-events-none absolute inset-x-0 top-1.25 bottom-0'>
      <StripCopy
        marks={marks}
        className='opacity-42 grayscale [--strip-fill:0.16] [clip-path:polygon(evenodd,0_-5px,100%_-5px,100%_100%,0_100%,0_-5px,calc(var(--low)*100%)_-5px,calc(var(--low)*100%)_100%,calc(var(--high)*100%)_100%,calc(var(--high)*100%)_-5px,calc(var(--low)*100%)_-5px)]'
      />
      <StripCopy
        marks={marks}
        className='[--strip-fill:0.26] [clip-path:inset(-5px_calc((1-var(--high))*100%)_0_calc(var(--low)*100%))]'
      />
    </div>
  )
}

function StripCopy({
  marks,
  className,
}: {
  marks: readonly StripMark[]
  className: string
}) {
  const { direction } = useCartesian()
  return (
    <div className={cn('absolute inset-0', className)}>
      <svg {...unitFrame} className='size-full overflow-visible'>
        <g transform={mirror(direction)}>
          {marks.map((mark) => (
            <StripPath key={`${mark.series}|${mark.shape}`} {...mark} />
          ))}
        </g>
      </svg>
    </div>
  )
}

const shapeClassNames: Record<StripShape, string> = {
  fill: 'fill-current [fill-opacity:var(--strip-fill)]',
  bars: 'fill-current',
  // The stroke keeps a quiet stretch as thick as a line.
  ribbon:
    'fill-current stroke-current [stroke-linejoin:round] [stroke-width:0.5] [vector-effect:non-scaling-stroke]',
  line: 'fill-none stroke-current [stroke-linejoin:round] [stroke-linecap:round] [stroke-width:1.5] [vector-effect:non-scaling-stroke]',
  points:
    'fill-none stroke-current [stroke-linecap:round] [stroke-width:3] [vector-effect:non-scaling-stroke]',
}

/** One shape of a series, which moves on `layout` when its values change, as it does on the plot. */
function StripPath({ series, shape, points, sizes, baseline }: StripMark): ReactNode {
  const { series: all } = useCartesian()
  const path = useRef<SVGPathElement>(null)
  const draw = (at: readonly LinePoint[]) => pathOf(shape, at, sizes)
  usePointsMove(
    'layout',
    points,
    points
      .map(
        ({ key, x, y, base, defined }) =>
          `${key}:${x.toFixed(5)}:${y.toFixed(5)}:${base?.toFixed(5)}:${defined}`,
      )
      .join('|'),
    points.map((point) => ({ ...point, y: baseline })),
    shape,
    {
      align: (from, to) =>
        shape === 'fill' || shape === 'ribbon' || shape === 'line'
          ? alignLines(from, to, 'monotone')
          : alignMarks(from, to, baseline),
      at: pointsAt,
      draw: (at) => path.current?.setAttribute('d', draw(at)),
    },
  )
  return (
    <path
      ref={path}
      d={draw(points)}
      className={cn(
        'text-(--mark-color)',
        shapeClassNames[shape],
        forcedSeriesTextColor(all.indexOf(series)),
      )}
      style={{ '--mark-color': seriesColor(series) } as CSSProperties}
    />
  )
}

/** Bars and points, each from its own place, or from the baseline when it is new. */
function alignMarks(
  from: readonly LinePoint[],
  to: readonly LinePoint[],
  baseline: number,
): AlignedPoint[] {
  const was = new Map(from.map((point) => [point.key, point]))
  return to.map((point) => ({
    key: point.key,
    from: was.get(point.key) ?? { ...point, y: baseline },
    to: point,
  }))
}

/** A shape's path, in fractions of the strip. */
function pathOf(
  shape: StripShape,
  points: readonly LinePoint[],
  sizes: StripMark['sizes'],
): string {
  if (shape === 'fill' || shape === 'ribbon')
    return areaPathThrough(points, 'monotone', 1, 1)
  if (shape === 'line')
    return pathThrough(points, 'monotone', 1, 1) + lonePointsThrough(points, 1, 1)
  const shown = points.filter(({ defined }) => defined)
  if (shape === 'points') return shown.map(({ x, y }) => `M${x},${y}h0`).join('')
  return shown
    .map(({ key, x, y, base = 1 }) => {
      const size = sizes?.get(key) ?? 0
      return `M${x - size / 2},${base}V${y}h${size}V${base}Z`
    })
    .join('')
}

export { RangeBrush }
export type { RangeBrushProps }
