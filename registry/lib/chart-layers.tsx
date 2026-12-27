'use client'

import { areaPathThrough } from '@/registry/lib/area-fill'
import { barRadius } from '@/registry/lib/chart-bars'
import {
  type CategoryChartProps,
  ChartAxesContext,
  useChartActive,
  useChartAxes,
  useDeclared,
} from '@/registry/lib/chart-base'
import {
  type CartesianChart,
  CartesianChartFrame,
  type CartesianChartFrameProps,
  type CartesianChartOptions,
  type CartesianChartProps,
  cartesianSignature,
  type CartesianStop,
  type ChartPartDeclaration,
  everyStop,
  useCartesian,
} from '@/registry/lib/chart-cartesian'
import { markLayer } from '@/registry/lib/chart-frame'
import { EntranceWipe, mirror, unitFrame } from '@/registry/lib/chart-line'
import {
  type AxisStride,
  type ChartOrientation,
  physicalStart,
  type ReadingDirection,
} from '@/registry/lib/chart-math'
import {
  type ChartAnchor,
  forcedSeriesColor,
  forcedSeriesTextColor,
  type MoveRole,
  plotLayerClassName,
  seriesColor,
  stepBackInkClassName,
  useFromRest,
  usePointsMove,
} from '@/registry/lib/chart-root'
import { bandCentre } from '@/registry/lib/chart-scale'
import { useSize } from '@/registry/lib/element-size'
import {
  CALLOUT_GAP,
  columnClips,
  isCrowded,
  type LayerEnd,
  layerEnds,
  layerGaps,
  layerPoints,
  type LayerVariant,
  levelAt,
  outlineOf,
  restingStops,
  roofOf,
} from '@/registry/lib/layer-path'
import {
  alignLines,
  type LinePoint,
  pathThrough,
  pointsAt,
} from '@/registry/lib/line-path'
import {
  placeholderBreatheClassName,
  placeholderInkClassName,
} from '@/registry/lib/placeholder'
import { mergeRefs } from '@/registry/lib/refs'
import {
  type ComponentProps,
  createContext,
  type CSSProperties,
  Fragment,
  type ReactNode,
  type RefObject,
  use,
  useMemo,
  useRef,
  useState,
} from 'react'

import { cn } from '@/lib/utils'

/*
 * What a chart of layers is drawn with: layers level at each stop and joined
 * by an S to the next, stacked into a stream or nested into a funnel, centred
 * on one line. `terraces` draws each layer as one band, with a guide at its
 * stops that callouts sit on; `bridges` draws a solid column at each stop,
 * pale curves between them, and what a stop comes to over its column.
 *
 * The charts own their words, their values and what their callouts say. This
 * owns where everything sits and how it moves: every edge comes from the
 * layers' points, moved on the chart's clock, so a column, a seam and a guide
 * stay on their layer on every frame.
 *
 * A chart whose className runs it to the edges of its card sets
 * `--layers-inset` to the padding it runs over, which its callouts and names
 * then keep clear of.
 */

/** How the layers arrive the first time the chart comes into view. */
type LayerEntrance = 'rise' | 'draw' | 'none'

/** The narrowest a step gets, in px, before the stops of a chart that may turn run down the page. */
const NARROWEST_STEP = 84

/** How tall a step is down the page, in rem. */
const STEP_HEIGHT = 5.25

/** The sides of the plot that hold callouts: over it or before it, and under it or after it. */
interface CalloutSides {
  start: boolean
  end: boolean
}

/** How a chart of layers is laid out: what decides it, and what the figure's width makes of it. */
interface LayersLayoutOptions {
  variant: LayerVariant
  /** How many stops the data has. */
  count: number
  /** Upright layers whose stops run across, or lying ones whose stops run down the page; the plot's width decides when left out. */
  orientation: ChartOrientation | undefined
  /** About how wide the widest callout at rest is, in px (`textLength`); 0 with none. */
  widest: number
}

interface LayersLayout extends LayersLayoutOptions {
  figure: RefObject<HTMLElement | null>
  /** The figure's width in px, 0 until it is measured. */
  width: number
  /** The width in px below which the stops run down the page. */
  turn: number
  /** The stops run down the page. */
  down: boolean
  /** What the chart behind the layers is made with, beside its marks and its entrance. */
  chart: Pick<CartesianChartOptions, 'picks' | 'orientation' | 'y' | 'gaps'>
}

interface LayersValue extends Pick<
  LayersLayout,
  'variant' | 'figure' | 'width' | 'turn' | 'down'
> {
  entrance: LayerEntrance
  /** What moves the layers now: a new variant morphs them, the entrance draws them in, the rest is layout. */
  role: MoveRole
  /** So many stops that the lines between the parts thin. */
  thin: boolean
  /** A layer's points; on the centre line when `rising`. */
  pointsOf: (key: string, rising: boolean) => LinePoint[]
  /** The outline of every shown layer together. */
  outline: (rising: boolean) => LinePoint[]
  /** How a layer's column ends at the stop at `index`. */
  endsAt: (key: string, index: number) => { top: LayerEnd; bottom: LayerEnd }
  /** The stops whose callouts show at rest, by key. */
  resting: ReadonlySet<string>
  /** Those stops, by index, on a plot `length` px long. */
  restingAt: (length: number) => number[]
  /** Every stop's callout shows at rest. */
  restsAll: boolean
  /** The callouts at rest stay as a stop is lit, rather than give way to its own. */
  keepsRest: boolean
  callouts: CalloutSides
}

const LayersContext = createContext<LayersValue | null>(null)

function useLayersContext() {
  const layers = use(LayersContext)
  if (!layers) throw new Error('The layers and their callouts go inside their chart.')
  return layers
}

/** A width no chart reaches, for stops that run down the page at any. */
const ANY_WIDTH = 99_999

/**
 * Lays a chart of layers out before the chart behind it is made: which way
 * its stops run, and the room between them. The chart makes that one with
 * `layout.chart` and its own marks, and hands both to `useLayers`.
 */
function useLayersLayout(options: LayersLayoutOptions): LayersLayout {
  const { variant, count, orientation, widest } = options
  const figure = useRef<HTMLElement>(null)
  const { width } = useSize(figure)
  const narrowest = count * Math.max(NARROWEST_STEP, widest + CALLOUT_GAP)
  const turn =
    orientation === undefined ? narrowest : orientation === 'horizontal' ? ANY_WIDTH : 0
  const down = orientation === undefined ? width > 0 && width < turn : turn > 0
  return {
    ...options,
    figure,
    width,
    turn,
    down,
    chart: {
      picks: everyStop,
      orientation: down ? 'horizontal' : 'vertical',
      // The layers fill the plot around their centre line, so there is no zero to keep.
      y: { nice: false, zero: false },
      gaps: layerGaps(variant, count, width, down),
    },
  }
}

interface LayersOptions {
  /** The chart's data, as it was given. */
  data: CartesianChartProps['data']
  entrance: LayerEntrance
  callouts: CalloutSides
  /**
   * Whether the callouts, when every stop shows one at rest, stay as a stop
   * is lit: where the lit one says nothing more than it does at rest.
   */
  keepsRest: boolean
}

/** What the layers of the chart `made` read, and that chart as they draw it. */
function useLayers(
  made: CartesianChart,
  layout: LayersLayout,
  { data, entrance, callouts, keepsRest }: LayersOptions,
): { made: CartesianChart; layers: LayersValue } {
  const { variant, count, orientation, widest, figure, width, turn, down } = layout
  const measured = width > 0
  const { model, phase } = made
  // A new variant morphs the layers, until new data or a hidden layer moves them again.
  const hiddenList = made.chart.hidden.join('\u0000')
  const [shape, setShape] = useState({
    variant,
    data,
    hidden: hiddenList,
    morph: false,
  })
  if (shape.variant !== variant) {
    setShape({ variant, data, hidden: hiddenList, morph: true })
  } else if (shape.morph && (shape.data !== data || shape.hidden !== hiddenList)) {
    setShape({ variant, data, hidden: hiddenList, morph: false })
  }
  // What depends on the width in px holds its place unseen until there is one.
  const waits = orientation === undefined || variant === 'bridges'
  const chart = {
    ...made.chart,
    // A layer is one colour on a unit frame, which a pattern's tiles would stretch.
    patternOf: () => 'solid' as const,
    frame: {
      ...made.chart.frame,
      measuring: made.chart.frame.measuring || (waits && count > 0 && !measured),
    },
  }
  const shown = chart.series.filter((key) => !chart.hidden.includes(key))
  const scale = model.y.value
  const pointsOf = (key: string, rising: boolean) => {
    const points = layerPoints(
      chart.current,
      model.spans[key] ?? [],
      scale,
      variant === 'terraces',
    )
    return rising ? points.map((point) => ({ ...point, y: 0.5, base: 0.5 })) : points
  }
  const endsAt = (key: string, index: number): { top: LayerEnd; bottom: LayerEnd } => {
    const standing = (keys: readonly string[]) =>
      keys.flatMap((layer) => {
        const span = model.spans[layer]?.[index]
        return span && span[1] > span[0] ? [span] : []
      })
    const own = model.spans[key]?.[index]
    if (!own) return { top: { kind: 'outer' }, bottom: { kind: 'outer' } }
    const at = shown.indexOf(key)
    return layerEnds(
      own,
      standing(shown.slice(0, Math.max(0, at))),
      standing(shown.slice(at + 1)),
      scale,
    )
  }
  const restingAt = (length: number) =>
    down
      ? chart.current.map((_, at) => at)
      : restingStops(
          chart.current.map((stop) => bandCentre(stop.band) * length),
          length,
          widest,
        )
  const resting = restingAt(width)
  const restsAll = resting.length > 0 && resting.length === chart.current.length
  return {
    made: { ...made, chart },
    layers: {
      variant,
      figure,
      width,
      turn,
      down,
      entrance,
      role: phase === 'entering' ? 'draw' : shape.morph ? 'morph' : 'layout',
      thin: isCrowded(count),
      pointsOf,
      outline: (rising) => outlineOf(shown.map((key) => pointsOf(key, rising))),
      endsAt,
      restingAt,
      resting: new Set(resting.flatMap((at) => chart.current[at]?.key ?? [])),
      restsAll,
      keepsRest: restsAll && keepsRest,
      callouts,
    },
  }
}

/**
 * Holds a row of the frame open, `height` tall, only `across` or only `down`
 * the page. It reads the width in CSS, as a percentage of padding, so the
 * server's first paint already has the height the chart ends at, and nothing
 * under it moves once it is measured.
 */
function LayersRow({
  row,
  when,
  height,
}: {
  row: 'layers-above' | 'plot' | 'layers-below'
  when: 'across' | 'down'
  height: string
}) {
  const { turn } = useLayersContext()
  const over = when === 'down' ? `${turn}px - 100%` : `100% - ${turn}px`
  return (
    <div
      aria-hidden
      data-slot='chart-layers-row'
      className='pointer-events-none invisible h-0 [grid-column:1/-1]'
      style={{
        gridRow: row,
        // All or nothing: a hair past the turn is already the whole height.
        paddingTop: `clamp(0px, (${over}) * 9999, ${height})`,
      }}
    />
  )
}

/** The frame of a chart of layers: the plot, with a row over it and one under it for the callouts, and the guides. */
function LayersFrame({
  layers,
  chart,
  className,
  children,
  ref,
  ...props
}: Omit<CartesianChartFrameProps, 'ref'> &
  Pick<CategoryChartProps, 'ref'> & { layers: LayersValue }) {
  const { figure, variant } = layers
  const merged = useMemo(() => mergeRefs(figure, ref), [figure, ref])
  return (
    <LayersContext value={layers}>
      <CartesianChartFrame
        chart={chart}
        ref={merged}
        className={cn(
          'min-h-min grid-rows-[auto_auto_auto_auto_minmax(min-content,1fr)_auto_auto_auto_auto] [--axis-inset:var(--callout-inset)] [--callout-inset:min(0.5rem,var(--layers-inset,0px))] [grid-template-areas:"top_top_top"_"._lane_."_"._top-axis_."_"._layers-above_."_"start-axis_plot_end-axis"_"._layers-below_."_"._bottom-axis_."_"._range_."_"bottom_bottom_bottom"]',
          // The terraces run to the plot's edges, where a card would cut a ring drawn outside them.
          variant === 'terraces' &&
            '**:data-chart-plot:focus-visible:ring-inset forced-colors:**:data-chart-plot:focus-visible:-outline-offset-2',
          className,
        )}
        {...props}
      >
        <LayersRow
          row='plot'
          when='down'
          height={`${STEP_HEIGHT * chart.chart.current.length}rem`}
        />
        <RestingNames>{children}</RestingNames>
        {variant === 'terraces' && <LayerGuides />}
      </CartesianChartFrame>
    </LayersContext>
  )
}

/** Has an axis with no room for every name show those of the stops that keep a callout. */
function RestingNames({ children }: { children: ReactNode }) {
  const axes = useChartAxes()
  const { restingAt } = useLayersContext()
  const { x } = axes.names
  if (!x) return children
  const standing = (length: number): AxisStride | null => {
    const [from, next] = restingAt(length)
    return from === undefined || next === undefined ? null : { every: next - from, from }
  }
  return (
    <ChartAxesContext
      value={{ ...axes, names: { ...axes.names, x: { ...x, standing } } }}
    >
      {children}
    </ChartAxesContext>
  )
}

/** Where the layers wait while the data loads: flat along the placeholder's centre line, which they grow out of. */
const LOADING_POINTS: readonly LinePoint[] = [0, 0.25, 0.5, 0.75, 1].map((x) => ({
  key: null,
  x,
  y: 0.5,
  base: 0.5,
  defined: true,
}))

const NO_POINTS: readonly LinePoint[] = []

/** A layer's points as one string, so the same points from a new render move nothing. */
function pointsSignature(points: readonly LinePoint[]) {
  return points
    .map(
      (point) =>
        `${point.key}:${point.x.toFixed(5)}:${point.y.toFixed(5)}:${point.base?.toFixed(5)}`,
    )
    .join('|')
}

/**
 * Moves a set of the layers' points on the chart's clock and draws them on
 * every frame. Returns the points at rest, which the render draws, so the
 * server and the first frame show them.
 */
function useLayerMove(
  pointsOf: (rising: boolean) => LinePoint[],
  draw: (points: readonly LinePoint[], moving: boolean) => void,
): readonly LinePoint[] {
  const chart = useCartesian()
  const { role, entrance, variant, down } = useLayersContext()
  const drawn = chart.status === 'ready' || chart.status === 'hidden'
  const next =
    chart.status === 'loading'
      ? LOADING_POINTS
      : drawn
        ? pointsOf(!chart.entered && entrance === 'rise')
        : NO_POINTS
  const signature = pointsSignature(next)
  // The same points from a new render stay one array, so nothing they draw is written again.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const to = useMemo(() => next, [signature])
  // A layer that arrives on an empty chart grows out of the centre line.
  const start = drawn ? pointsOf(true) : NO_POINTS
  usePointsMove(role, to, signature, start, `${variant}:${down}`, {
    align: (from, target) => alignLines(from, target, 'bump'),
    at: pointsAt,
    draw,
  })
  return to
}

/** Elements by the stop each is at, for a move to write into. */
type StopElements = RefObject<Map<string, HTMLElement>>

/** Keeps an element in `map` under `key` while it is mounted. */
function keep(map: StopElements, key: string) {
  return (element: HTMLElement | null) => {
    if (!element) return
    map.current.set(key, element)
    return () => {
      if (map.current.get(key) === element) map.current.delete(key)
    }
  }
}

/**
 * A bridge's colour, the layer's own mixed into the card by the chart's
 * `--layers-bridge`. In dark, where the light end of a ramp has little colour
 * to give and its mix would turn grey, its colour is made stronger first.
 */
const bridgeInk = [
  'text-[color-mix(in_oklab,var(--mark-ink)_var(--layers-bridge),var(--chart-surface,var(--card)))]',
  'dark:text-[color-mix(in_oklab,oklab(from_var(--mark-ink)_l_calc(min(2.7,1_+_14*max(0,l_-_0.7))*a)_calc(min(2.7,1_+_14*max(0,l_-_0.7))*b))_var(--layers-bridge),var(--chart-surface,var(--card)))]',
]

/** How a layer's colour changes: with its shape as the chart takes another look, else as the rest of the layout does. */
const inkMove = {
  morph:
    'transition-[color,background-color] duration-(--motion-morph-duration) ease-(--motion-morph-fade-easing)',
  layout:
    'transition-[color,background-color] duration-(--motion-layout-duration) ease-(--motion-layout-fade-easing)',
} as const

type ChartLayerProps = Omit<ComponentProps<'div'>, 'children' | 'color'> & {
  /** The key of this series' values in the data, and of its entry in the config. */
  dataKey: string
}

/**
 * One series' layer, in its colour. While another layer is brought forward,
 * it steps back. A hidden layer thins to nothing where it sits.
 */
function ChartLayer({
  part,
  slot,
  dataKey,
  className,
  style,
  ...props
}: ChartLayerProps & {
  /** The component's name, for the error when its chart can't see it. */
  part: string
  slot: string
}) {
  useDeclared(part, declareLayer({ dataKey }), cartesianSignature)
  const chart = useCartesian()
  const layers = useLayersContext()
  const { variant, down, thin } = layers
  const fill = useRef<SVGPathElement>(null)
  const seam = useRef<SVGPathElement>(null)
  const columns = useRef(new Map<string, HTMLElement>())
  const airs = useRef(new Map<string, HTMLElement>())
  // Columns once drawn stay, so a morph to terraces can fade them out into the band.
  const [bridged, setBridged] = useState(variant === 'bridges')
  if (variant === 'bridges' && !bridged) setBridged(true)
  const clipsAt = (points: readonly LinePoint[], stop: CartesianStop) => {
    const level = levelAt(points, stop.key)
    if (!level) return { column: 'inset(50%)', air: 'inset(50%)' }
    return columnClips(
      { level, ...layers.endsAt(dataKey, stop.index) },
      {
        down,
        rtl: chart.direction === 'rtl',
        radius: barRadius(`${stop.band.size * 50}${down ? 'cqh' : 'cqw'}`),
      },
    )
  }
  const points = useLayerMove(
    (rising) => layers.pointsOf(dataKey, rising),
    (now) => {
      fill.current?.setAttribute('d', areaPathThrough(now, 'bump', 1, 1))
      seam.current?.setAttribute('d', pathThrough(now, 'bump', 1, 1))
      for (const stop of chart.current) {
        const column = columns.current.get(stop.key)
        const air = airs.current.get(stop.key)
        if (!column && !air) continue
        const clips = clipsAt(now, stop)
        if (column) column.style.clipPath = clips.column
        if (air) air.style.clipPath = clips.air
      }
    },
  )
  // Drawn as it renders, so the server and the first frame show it; moves write it after.
  const area = useMemo(() => areaPathThrough(points, 'bump', 1, 1), [points])
  const edge = useMemo(() => pathThrough(points, 'bump', 1, 1), [points])
  const loading = chart.status === 'loading'
  if (chart.status !== 'ready' && chart.status !== 'hidden' && !loading) return null
  const hidden = chart.hidden.includes(dataKey)
  const at = chart.series.indexOf(dataKey)
  const recolours = inkMove[layers.role === 'morph' ? 'morph' : 'layout']
  // A layer that sits on another anywhere is parted from it by a line of the card.
  const seamed = chart.current.some(
    (stop) => layers.endsAt(dataKey, stop.index).top.kind === 'touching',
  )
  const stepsBack = chart.emphasis !== null && chart.emphasis !== dataKey
  return (
    <div
      data-slot={slot}
      data-series={dataKey}
      data-hidden={hidden || loading ? '' : undefined}
      aria-hidden
      className={cn(
        plotLayerClassName,
        markLayer.area,
        'transition-opacity duration-(--motion-layout-duration) ease-(--motion-layout-easing) data-hidden:opacity-0',
        className,
      )}
      // Painted in the config's order, whatever order they are written in: a part over its whole.
      style={
        {
          order: at,
          '--mark-color': seriesColor(dataKey),
          ...style,
        } as CSSProperties
      }
      {...props}
    >
      <EntranceWipe draws={layers.entrance === 'draw'}>
        <div
          data-dim={stepsBack ? '' : undefined}
          className={cn('absolute inset-0', stepBackInkClassName)}
        >
          <svg
            {...unitFrame}
            className={cn(
              'absolute inset-0 size-full overflow-visible',
              recolours,
              variant === 'terraces' ? 'text-(--mark-ink)' : bridgeInk,
              forcedSeriesTextColor(at),
            )}
          >
            <g transform={down ? 'matrix(0 1 1 0 0 0)' : mirror(chart.direction)}>
              <path ref={fill} d={area} className='fill-current' />
              {/* A line of the card along the top edge, so neighbours read apart whatever their colours. */}
              <path
                ref={seam}
                d={edge}
                data-thin={thin ? '' : undefined}
                data-hidden={seamed ? undefined : ''}
                className='fill-none stroke-(--chart-surface,var(--card)) transition-opacity duration-(--motion-layout-duration) ease-(--motion-layout-fade-easing) [stroke-width:1.5px] [vector-effect:non-scaling-stroke] data-hidden:opacity-0 data-thin:[stroke-width:1px] forced-colors:stroke-[Canvas]'
              />
            </g>
          </svg>
          {bridged && (
            <div
              data-hidden={variant === 'bridges' ? undefined : ''}
              className='absolute inset-0 transition-opacity duration-(--motion-morph-duration) ease-(--motion-morph-fade-easing) group-data-mounted/chart:starting:opacity-0 data-hidden:opacity-0'
            >
              {chart.current.map((stop) => {
                const clips = clipsAt(points, stop)
                return (
                  <Fragment key={stop.key}>
                    {!thin && (
                      <div
                        ref={keep(airs, stop.key)}
                        className='absolute inset-0 bg-(--chart-surface,var(--card)) forced-colors:bg-[Canvas]'
                        style={{ clipPath: clips.air }}
                      />
                    )}
                    <div
                      ref={keep(columns, stop.key)}
                      className={cn(
                        'absolute inset-0 bg-(--mark-ink)',
                        recolours,
                        forcedSeriesColor(at),
                      )}
                      style={{ clipPath: clips.column }}
                    />
                  </Fragment>
                )
              })}
            </div>
          )}
        </div>
      </EntranceWipe>
    </div>
  )
}

/** What a layer tells its chart before it draws: its series. */
function declareLayer({
  dataKey,
}: Pick<ChartLayerProps, 'dataKey'>): ChartPartDeclaration {
  return { series: [{ key: dataKey, mark: 'area' }] }
}

/**
 * The stop lit now, or the last one while what marks it fades; whether that
 * shows; its place along the plot from the physical start, as a fraction;
 * and whether it was lit from rest, so what marks it appears in place.
 */
function useLitStop() {
  const chart = useCartesian()
  const { down } = useLayersContext()
  const at = useChartActive().spotlit
  const snap = useFromRest(at)
  const [last, setLast] = useState(at)
  if (at !== null && at !== last) setLast(at)
  const shownAt = at ?? last
  const stop = shownAt === null ? undefined : chart.current[shownAt]
  const ready = chart.status === 'ready' && chart.entered && stop !== undefined
  return {
    stop,
    ready,
    shown: ready && at !== null,
    at: stop ? stopPlace(stop, down, chart.direction === 'rtl') : 0,
    snap,
  }
}

/** The centre of a stop along the plot, from its left or its top, as a fraction. */
function stopPlace(stop: CartesianStop, down: boolean, rtl: boolean) {
  const centre = bandCentre(stop.band)
  return rtl && !down ? 1 - centre : centre
}

/**
 * What a stop's tooltip opens from, `y` down the plot: the guide through its
 * middle, or the whole of its column, on whichever side has the room.
 */
function besideStop(
  stop: CartesianStop,
  guided: boolean,
  y: number,
  direction: ReadingDirection,
): ChartAnchor {
  const across = guided
    ? { x: stopPlace(stop, false, direction === 'rtl'), width: 0 }
    : { x: physicalStart(stop.band, 'inline', direction), width: stop.band.size }
  return { ...across, y, height: 0, side: 'inline-end' }
}

/** How what marks the lit stop glides from stop to stop, and appears in place from rest. */
const litGlide =
  'transition-[translate] duration-(--motion-layout-duration) ease-(--motion-layout-easing) data-snap:transition-none motion-reduce:transition-none'

/** How what marks a stop fades in, and out where it is. */
const markFade =
  'transition-opacity duration-(--motion-enter-duration) ease-(--motion-enter-easing) data-hidden:opacity-0 data-hidden:duration-(--motion-exit-duration) data-hidden:ease-(--motion-exit-easing)'

/** The top and the bottom of the layers at a stop, as the variables what stands there is placed by. */
function levelVariables(points: readonly LinePoint[], key: string) {
  const level = levelAt(points, key)
  return {
    '--top': String(level?.top ?? 0.5),
    '--bottom': String(level?.bottom ?? 0.5),
  }
}

/** Keeps the elements at the stops on the layers' outline as it moves. */
function useOutline(elements: StopElements, above: 'own' | 'neighbours') {
  const layers = useLayersContext()
  const outline = (rising: boolean) =>
    above === 'own' ? layers.outline(rising) : roofOf(layers.outline(rising))
  return useLayerMove(outline, (points, moving) => {
    for (const element of elements.current.values()) {
      const variables = levelVariables(points, element.dataset.stop ?? '')
      element.toggleAttribute('data-moving', moving)
      for (const [name, value] of Object.entries(variables))
        element.style.setProperty(name, value)
    }
  })
}

/** How far a guide runs past the plot's edges, to the callouts there: `before` it and `after` it. */
function guideReach(down: boolean, callouts: CalloutSides) {
  if (down) {
    return {
      '--before': callouts.start ? '6rem' : '0px',
      '--after': callouts.end ? '3.5rem' : '0px',
    }
  }
  return {
    '--before': callouts.start ? '0.5rem' : '0px',
    '--after': callouts.end ? '0.5rem' : '0px',
  }
}

/** The guides of the terraces: a faint one at each stop with a callout at rest, and the lit stop's own. */
function LayerGuides() {
  const chart = useCartesian()
  const { resting, keepsRest, callouts, down } = useLayersContext()
  const lit = useLitStop()
  const elements = useRef(new Map<string, HTMLElement>())
  const outline = useOutline(elements, 'own')
  if (chart.status !== 'ready') return null
  const rtl = chart.direction === 'rtl'
  const reach = guideReach(down, callouts)
  const guide = (stop: CartesianStop, mark: 'rest' | 'lit') => (
    <LayerGuide
      ref={keep(elements, mark === 'lit' ? 'lit' : `rest ${stop.key}`)}
      stop={stop}
      down={down}
      rtl={rtl}
      lit={mark === 'lit'}
      snap={mark === 'lit' && lit.snap}
      style={{ ...reach, ...levelVariables(outline, stop.key) } as CSSProperties}
    />
  )
  return (
    <div
      aria-hidden
      data-slot='chart-guides'
      className={cn(plotLayerClassName, markLayer.bar)}
    >
      {(callouts.start || callouts.end) &&
        chart.current.map(
          (stop) =>
            resting.has(stop.key) && (
              <div
                key={stop.key}
                data-hidden={!chart.entered || (lit.shown && !keepsRest) ? '' : undefined}
                className={cn('absolute inset-0', markFade)}
              >
                {guide(stop, 'rest')}
              </div>
            ),
        )}
      {lit.ready && lit.stop && (
        <div
          data-hidden={lit.shown ? undefined : ''}
          className={cn('absolute inset-0', markFade)}
        >
          {guide(lit.stop, 'lit')}
        </div>
      )}
    </div>
  )
}

/** Both lines of a guide and the cut between them glide as one, by their clips. */
const guideClip =
  'absolute transition-[clip-path] duration-(--motion-layout-duration) ease-(--motion-layout-easing) in-data-snap:transition-none in-data-moving:transition-none motion-reduce:transition-none'

/**
 * One guide: a line from the callout before the plot up to the layers, a cut
 * in the card's colour through them, and a line on to the callout after.
 */
function LayerGuide({
  stop,
  down,
  rtl,
  lit,
  snap,
  ...props
}: Omit<ComponentProps<'div'>, 'children'> & {
  stop: CartesianStop
  down: boolean
  rtl: boolean
  lit: boolean
  snap: boolean
}) {
  const at = `${stopPlace(stop, down, rtl) * 100}`
  // Down the page a guide runs across, from the reading start.
  const line = lit
    ? 'bg-foreground forced-colors:bg-[Highlight]'
    : 'bg-border forced-colors:bg-[CanvasText]'
  const before = 'calc((1 - var(--top)) * (100% - var(--before)) + 3px)'
  const after = 'calc(var(--bottom) * (100% - var(--after)) + 3px)'
  const across = 'inset-x-0 h-px -translate-y-1/2'
  const upright = 'inset-y-0 w-px -translate-x-1/2'
  const place = (top: string, bottom: string): CSSProperties =>
    down ? { insetInlineStart: top, insetInlineEnd: bottom } : { top, bottom }
  // The layers are symmetric about the centre, so a clip from the reading start mirrors.
  const clip = (top: string, bottom: string) =>
    down
      ? rtl
        ? `inset(-2px ${top} -2px ${bottom})`
        : `inset(-2px ${bottom} -2px ${top})`
      : `inset(${top} -2px ${bottom} -2px)`
  return (
    <div
      data-stop={stop.key}
      data-snap={snap ? '' : undefined}
      className={cn('absolute inset-0', lit && litGlide)}
      {...props}
      style={{ translate: down ? `0 ${at}cqh` : `${at}cqw 0`, ...props.style }}
    >
      <div
        className={cn('absolute', down ? 'inset-x-0 top-0 h-0' : 'inset-y-0 left-0 w-0')}
      >
        <div
          className={cn(guideClip, down ? across : upright, line)}
          style={{
            ...place('calc(-1 * var(--before))', '0px'),
            clipPath: clip('0px', before),
          }}
        />
        <div
          className={cn(
            guideClip,
            down ? across : upright,
            down ? (lit ? 'h-0.75' : 'h-0.5') : lit ? 'w-0.75' : 'w-0.5',
            'bg-(--chart-surface,var(--card)) forced-colors:bg-[Canvas]',
          )}
          style={{
            ...place('0px', '0px'),
            clipPath: clip('calc(var(--top) * 100%)', 'calc((1 - var(--bottom)) * 100%)'),
          }}
        />
        <div
          className={cn(guideClip, down ? across : upright, line)}
          style={{
            ...place('0px', 'calc(-1 * var(--after))'),
            clipPath: clip(after, '0px'),
          }}
        />
      </div>
    </div>
  )
}

/**
 * How a stop's callout shows: at `rest`; `lit` in its own place, among the
 * rest's, so it keeps to its size; or `alone`, in place of the rest's.
 */
type CalloutState = 'rest' | 'lit' | 'alone'

/** What a callout says at a stop; null leaves it out. */
type StopContent = (stop: CartesianStop, state: CalloutState) => ReactNode

/** Where a callout at a stop sits, held inside the plot's width at either end. */
const calloutPlace = {
  across:
    'absolute left-0 [translate:clamp(var(--callout-inset),calc(var(--at)*100cqw_-_50%),calc(100cqw_-_100%_-_var(--callout-inset)))_0]',
  down: 'absolute top-0 [translate:0_calc(var(--at)*100cqh_-_50%)]',
} as const

/** The room a callout's text has either side of it, and its swatch with the gap after it, in px. */
const CALLOUT_PADDING = 16
const CALLOUT_SWATCH = 14

/** How far what is beside a plot that runs down the page keeps from the chart's edge. */
const sideInset = {
  start: 'start-(--layers-inset,0px)',
  end: 'end-(--layers-inset,0px)',
} as const

/** The column before a plot that runs down the page, for its names and its values. */
const sideColumnClassName =
  'w-[calc(min(--spacing(24),38cqw)_+_var(--layers-inset,0px))] [grid-area:start-axis]'

/** A callout's box: a small label on the page's colour, over the layers and their guides. */
const calloutClassName =
  'bg-background text-foreground flex h-6 items-center gap-1.5 rounded-(--control-radius-xs) px-2 whitespace-nowrap shadow-xs ring-1 ring-foreground/15 forced-colors:outline forced-colors:outline-1'

type LayerCalloutsProps = Omit<ComponentProps<'div'>, 'children'> & {
  slot: string
  /** Over the plot, or under it; where the stops run down the page, before it or after it. */
  side: 'start' | 'end'
  children: StopContent
}

/**
 * The callouts on one side of the plot, on its guides: one at each stop that
 * keeps one at rest, and while they don't all fit, one that glides to the
 * lit stop in their place.
 */
function LayerCallouts({
  slot,
  side,
  children,
  className,
  ...props
}: LayerCalloutsProps) {
  const chart = useCartesian()
  const { resting, keepsRest, down } = useLayersContext()
  const lit = useLitStop()
  const rtl = chart.direction === 'rtl'
  const pill = (content: ReactNode, hidden: boolean) => (
    <div
      data-hidden={hidden || content === null ? '' : undefined}
      className={cn(calloutClassName, markFade)}
    >
      {content}
    </div>
  )
  const above = side === 'start'
  const placed = cn(
    down ? calloutPlace.down : calloutPlace.across,
    down ? sideInset[side] : above ? 'top-0' : 'bottom-0',
  )
  const column = (
    <div
      aria-hidden
      data-slot={slot}
      className={cn(
        'pointer-events-none relative z-9 [container-type:size]',
        down
          ? above
            ? sideColumnClassName
            : 'w-[calc(min(--spacing(17),30cqw)_+_var(--layers-inset,0px))] [grid-area:end-axis]'
          : above
            ? '[grid-area:layers-above]'
            : '[grid-area:layers-below]',
        className,
      )}
      {...props}
    >
      {chart.status === 'ready' &&
        chart.current.map((stop) => {
          if (!resting.has(stop.key)) return null
          const isLit = lit.shown && lit.stop?.key === stop.key
          return (
            <div
              key={stop.key}
              className={placed}
              style={{ '--at': stopPlace(stop, down, rtl) } as CSSProperties}
            >
              {pill(
                children(stop, isLit && keepsRest ? 'lit' : 'rest'),
                !chart.entered || (lit.shown && !keepsRest),
              )}
            </div>
          )
        })}
      {!keepsRest && lit.ready && lit.stop && (
        <div
          data-snap={lit.snap ? '' : undefined}
          className={cn(placed, litGlide)}
          style={{ '--at': lit.at } as CSSProperties}
        >
          {pill(children(lit.stop, 'alone'), !lit.shown)}
        </div>
      )}
    </div>
  )
  return (
    <>
      <LayersRow
        row={above ? 'layers-above' : 'layers-below'}
        when='across'
        height='2.25rem'
      />
      {column}
    </>
  )
}

/**
 * What each stop comes to, over its column, in the bridges: at each stop
 * that has room for it at rest, and at the lit one. Down the page, before
 * the plot, on the line its name is under.
 */
function LayerHeads({
  slot,
  children,
  className,
  ...props
}: Omit<ComponentProps<'div'>, 'children'> & {
  slot: string
  children: StopContent
}) {
  const chart = useCartesian()
  const { resting, restsAll, down } = useLayersContext()
  const lit = useLitStop()
  const elements = useRef(new Map<string, HTMLElement>())
  // Where only some stops have one, it is wider than its column, so it clears the ones beside it.
  const outline = useOutline(elements, restsAll ? 'own' : 'neighbours')
  const rtl = chart.direction === 'rtl'
  const heads =
    chart.status === 'ready' &&
    chart.current.map((stop) => {
      const isLit = lit.shown && lit.stop?.key === stop.key
      const shown = isLit || (resting.has(stop.key) && (restsAll || !lit.shown))
      return (
        <div
          key={stop.key}
          ref={keep(elements, stop.key)}
          data-stop={stop.key}
          className={cn(
            down
              ? [
                  sideInset.start,
                  'absolute top-0 [translate:0_calc(var(--at)*100cqh_-_100%)]',
                ]
              : 'absolute top-0 left-0 [translate:clamp(0px,calc(var(--at)*100cqw_-_50%),calc(100cqw_-_100%))_calc(var(--top)*100cqh_-_100%_-_4px)]',
          )}
          style={
            {
              '--at': stopPlace(stop, down, rtl),
              ...levelVariables(outline, stop.key),
            } as CSSProperties
          }
        >
          <div
            data-hidden={chart.entered && shown ? undefined : ''}
            data-lit={isLit ? '' : undefined}
            className={cn('whitespace-nowrap', markFade)}
          >
            {children(stop, isLit ? (restsAll ? 'lit' : 'alone') : 'rest')}
          </div>
        </div>
      )
    })
  if (down) {
    return (
      <div
        aria-hidden
        data-slot={slot}
        className={cn(
          'pointer-events-none relative z-9 [container-type:size]',
          sideColumnClassName,
          className,
        )}
        {...props}
      >
        {heads}
      </div>
    )
  }
  return (
    <>
      <LayersRow row='layers-above' when='across' height='1.75rem' />
      <div
        aria-hidden
        data-slot={slot}
        className={cn(plotLayerClassName, 'z-9', className)}
        {...props}
      >
        {heads}
      </div>
    </>
  )
}

/**
 * The placeholder while the data loads: soft layers breathing slowly, as
 * thick as `swells` at even stops, which the layers grow out of.
 */
function LayersPlaceholder({ swells }: { swells: readonly number[] }) {
  const { down } = useLayersContext()
  const { direction } = useCartesian()
  const bands = [1, 0.64, 0.28].map((depth) =>
    swells.map((swell, at): LinePoint => ({
      key: null,
      x: at / (swells.length - 1),
      y: 0.5 - (swell * depth) / 2,
      base: 0.5 + (swell * depth) / 2,
      defined: true,
    })),
  )
  return (
    <div
      data-slot='chart-layers-placeholder'
      aria-hidden
      className={cn(
        plotLayerClassName,
        'z-10 transition-opacity duration-(--motion-enter-duration) ease-(--motion-enter-easing) group-data-mounted/chart:starting:opacity-0',
      )}
    >
      <div
        className={cn(
          'absolute inset-0',
          placeholderInkClassName,
          placeholderBreatheClassName,
        )}
      >
        <svg {...unitFrame} className='absolute inset-0 size-full overflow-visible'>
          <g transform={down ? 'matrix(0 1 1 0 0 0)' : mirror(direction)}>
            {bands.map((points, at) => (
              <path
                key={at}
                d={areaPathThrough(points, 'bump', 1, 1)}
                className='fill-current'
              />
            ))}
          </g>
        </svg>
      </div>
    </div>
  )
}

export {
  besideStop,
  CALLOUT_PADDING,
  CALLOUT_SWATCH,
  calloutClassName,
  type CalloutSides,
  type CalloutState,
  ChartLayer,
  type ChartLayerProps,
  declareLayer,
  LayerCallouts,
  type LayerEntrance,
  LayerHeads,
  LayersFrame,
  LayersPlaceholder,
  sideColumnClassName,
  sideInset,
  stopPlace,
  useLayers,
  useLayersContext,
  useLayersLayout,
  useLitStop,
}
