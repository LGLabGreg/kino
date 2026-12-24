'use client'

import { ChartYAxis } from '@/registry/components/kino/chart'
import {
  type CategoryChartProps,
  figureProps,
  partsIn,
  seriesName,
  seriesWords,
} from '@/registry/lib/chart-base'
import {
  cartesianChartKeys,
  type CartesianChartProps,
  type CartesianStop,
  cartesianWords,
  useCartesian,
  useCartesianChart,
} from '@/registry/lib/chart-cartesian'
import { stackedMarks } from '@/registry/lib/chart-layer-marks'
import {
  CALLOUT_PADDING,
  CALLOUT_SWATCH,
  ChartLayer,
  type ChartLayerProps,
  declareLayer,
  LayerCallouts,
  type LayerEntrance,
  LayerHeads,
  LayersFrame,
  LayersPlaceholder,
  stopPlace,
  useLayers,
  useLayersContext,
  useLayersLayout,
} from '@/registry/lib/chart-layers'
import { registerLineProperties } from '@/registry/lib/chart-line'
import { numberOf, stepThrough, sumOf, textLength } from '@/registry/lib/chart-math'
import {
  type ChartItem,
  ChartNumber,
  type ChartPoint,
  formatterOf,
  seriesColor,
  Swatch,
} from '@/registry/lib/chart-root'
import { type LayerVariant, levelAt } from '@/registry/lib/layer-path'
import { type LinePoint, sampleLine } from '@/registry/lib/line-path'
import { numberFormatter } from '@/registry/lib/number-format'
import { Swap } from '@/registry/lib/swap'
import { type ComponentProps, useLayoutEffect } from 'react'

import { cn } from '@/lib/utils'

/*
 * The Stream chart: every series stacked into one stream, first on top, that
 * swells and thins around a centre line, such as income by region over
 * months. It is drawn in one of two looks: `terraces`, level at each stop
 * with an S between, whose guides carry the total above and one layer's
 * value below; or `bridges`, a solid column at each stop joined to the next
 * by pale curves, with the total over it.
 *
 * The layer under the pointer, or the one Up and Down reach, stays bright
 * while the rest step back. Where the layers sit and how they move is the
 * chart layers lib's; this holds what the chart says.
 */

interface StreamChartProps extends Omit<CategoryChartProps, 'domain' | 'patterns'> {
  indexType?: CartesianChartProps['indexType']
  timeZone?: CartesianChartProps['timeZone']
  /**
   * How the layers are drawn: level `terraces` with an S between two stops,
   * the default, or a solid column at each stop with pale `bridges` between.
   */
  variant?: LayerVariant
  /**
   * How the layers arrive the first time the chart comes into view: growing
   * out of the stream's centre line, drawn along from the reading start, or
   * simply there, the default, since a page that loads doesn't animate into
   * place.
   */
  entrance?: LayerEntrance
}

const streamChartKeys = [...cartesianChartKeys, 'variant', 'entrance']

/** The legend's keys are plain swatches. */
function noMarker() {
  return null
}

/** The placeholder's swell while the data loads, as fractions of the plot's height. */
const PLACEHOLDER_SWELL = [0.3, 0.47, 0.42, 0.64, 0.52, 0.72, 0.59] as const

/**
 * The chart's root: it stacks the layers into one stream that fills the
 * plot's height, places the stops along it, and lays out the frame its parts
 * draw in.
 */
function StreamChart(props: StreamChartProps) {
  const {
    data,
    config,
    variant = 'terraces',
    entrance = 'none',
    format,
    locale,
    description,
    empty,
    className,
    children,
    ref,
  } = props
  const parts = partsIn(children)
  // A stream's centre means nothing, so a value axis would mislead.
  if (parts.some((part) => part.type === ChartYAxis)) {
    throw new Error(
      'A stream sits around its centre, so it has no value axis. Give its values with `StreamTotal`, `StreamValue` or a `ChartTooltip`.',
    )
  }
  useLayoutEffect(registerLineProperties, [])
  const keys = Object.keys(config)
  const totals = parts.some((part) => part.type === StreamTotal)
  const valued = parts.find((part) => part.type === StreamValue)?.props as
    | StreamValueProps
    | undefined
  const write = formatterOf(locale, format)
  const longest = (values: readonly (number | null)[]) =>
    Math.max(0, ...values.map((value) => (value === null ? 0 : textLength(write(value)))))
  const terraced = variant === 'terraces'
  // A callout's room is worked out from its text, so the server lays the chart out as the browser does.
  const widest = Math.max(
    totals
      ? longest(data.map((datum) => sumOf(keys.map((key) => datum[key])))) +
          (terraced ? CALLOUT_PADDING : 0)
      : 0,
    terraced && valued
      ? longest(data.map((datum) => numberOf(datum[valued.dataKey]))) +
          CALLOUT_PADDING +
          CALLOUT_SWATCH
      : 0,
  )
  const layout = useLayersLayout({
    variant,
    count: data.length,
    orientation: 'vertical',
    widest,
  })
  const { made, layers } = useLayers(
    useCartesianChart(props, {
      ...layout.chart,
      kinds: [stackedMarks],
      stack: 'stacked',
      entrance: entrance !== 'none',
    }),
    layout,
    {
      data,
      entrance,
      callouts: {
        start: terraced && totals,
        end: terraced && valued !== undefined,
      },
      // The lit stop's callouts name the layer they give, so they stand alone.
      keepsRest: false,
    },
  )
  const { chart, placeholder } = made
  const shown = chart.series.filter((key) => !chart.hidden.includes(key))
  const totalOf = (stop: ChartItem) => sumOf(shown.map((key) => chart.valueOf(key, stop)))
  const totalText = (total: number | null) =>
    total === null ? chart.messages.noValue : chart.valueText(total)
  const percent = numberFormatter(chart.locale, {
    style: 'percent',
    maximumFractionDigits: 0,
  })
  const labelOf = (key: string) => seriesName(config, key)
  // What a stop says: the lit layer alone, with its share of the total, so Up and Down are heard
  // to move; with none lit, every layer and the total.
  const stopText = (item: ChartItem) => {
    const total = totalOf(item)
    const lit = chart.emphasis
    if (lit !== null && shown.includes(lit)) {
      const value = numberOf(chart.valueOf(lit, item))
      const share =
        value === null || !total
          ? ''
          : `, ${chart.messages.outOf(percent.format(value / total), chart.valueText(total))}`
      return `${labelOf(lit)} ${chart.seriesText(item, lit)}${share}`
    }
    return [
      ...shown.map((key) => `${labelOf(key)} ${chart.seriesText(item, key)}`),
      `${chart.messages.total} ${totalText(total)}`,
    ].join(', ')
  }
  const written = seriesWords(chart, cartesianWords(chart, null))
  const spoken = seriesWords(chart, cartesianWords(chart, { name: '', text: stopText }))
  const byKey = new Map(chart.current.map((stop) => [stop.key, stop]))
  const words = {
    describe: spoken.describe,
    tooltip: written.tooltip,
    // One column a layer, and the total.
    table: {
      ...written.table,
      columns: [...written.table.columns, chart.messages.total],
      rows: written.table.rows.map((row) => {
        const stop = byKey.get(row.key)
        return {
          ...row,
          cells: [...row.cells, stop ? totalText(totalOf(stop)) : ''],
        }
      }),
    },
  }
  // Beside the guide or the column, at the lit layer's middle, or the stream's.
  const anchor = (stop: CartesianStop, series: string | null): ChartPoint => {
    const rtl = chart.direction === 'rtl'
    const level =
      series === null ? null : levelAt(layers.pointsOf(series, false), stop.key)
    const end = stop.band.start + stop.band.size
    return {
      x: terraced ? stopPlace(stop, false, rtl) : rtl ? 1 - end : end,
      y: level ? (level.top + level.bottom) / 2 : 0.5,
      side: 'inline-end',
    }
  }
  return (
    <LayersFrame
      layers={layers}
      chart={{ ...made, chart }}
      slot='stream-chart'
      markerOf={noMarker}
      anchor={anchor}
      words={words}
      // The pointer lights the layer it is over, and Up and Down step through them, top first.
      browse={{
        kind: 'x-series',
        seriesAt: (point) =>
          layerAt(
            shown.map((key) => ({ key, points: layers.pointsOf(key, false) })),
            point,
          ),
        step: (_at, from, step) => stepThrough(shown, from, step),
      }}
      description={description}
      empty={empty}
      placeholder={placeholder && <LayersPlaceholder swells={PLACEHOLDER_SWELL} />}
      className={cn('[--layers-bridge:32%]', className)}
      ref={ref}
      {...figureProps(props, streamChartKeys)}
    >
      {children}
    </LayersFrame>
  )
}

/**
 * The layer whose shape holds `point`, as fractions of the plot from its
 * reading start and its top, among `layers` drawn through points along the
 * same stops; null over none, such as above or below the stream, or past a
 * layer with nothing in it.
 */
function layerAt(
  layers: readonly { key: string; points: readonly LinePoint[] }[],
  point: { x: number; y: number },
): string | null {
  const stops = layers[0]?.points ?? []
  if (stops.length === 0) return null
  const after = stops.findIndex((stop) => stop.x >= point.x)
  // The place along the points, fractional between two, as `sampleLine` reads it.
  const place = () => {
    if (after === -1) return stops.length - 1
    if (after === 0) return 0
    const low = stops[after - 1]!
    const high = stops[after]!
    return after - 1 + (high.x === low.x ? 1 : (point.x - low.x) / (high.x - low.x))
  }
  const at = place()
  for (const layer of layers) {
    const edge = sampleLine(layer.points, 'bump')(at)
    const bottom = edge.base ?? edge.y
    if (bottom - edge.y > 0 && point.y >= edge.y && point.y <= bottom) return layer.key
  }
  return null
}

type StreamLayerProps = ChartLayerProps

/** One series' layer of the stream, in its colour, under the one before it. */
function StreamLayer(props: StreamLayerProps) {
  return <ChartLayer part='StreamLayer' slot='stream-chart-layer' {...props} />
}

StreamLayer.declare = declareLayer

type StreamTotalProps = Omit<ComponentProps<'div'>, 'children'>

/**
 * The stream's total at each stop: on the guides above the terraces, or over
 * each column of the bridges. Where they don't all fit, every few stops show
 * theirs, and the stop under the pointer or the keys shows its own instead.
 */
function StreamTotal(props: StreamTotalProps) {
  const chart = useCartesian()
  const { variant } = useLayersContext()
  const shown = chart.series.filter((key) => !chart.hidden.includes(key))
  const totalOf = (stop: CartesianStop) =>
    sumOf(shown.map((key) => chart.valueOf(key, stop)))
  const total = (stop: CartesianStop) => {
    const value = totalOf(stop)
    return (
      value !== null && (
        <ChartNumber value={value} format={chart.format} locale={chart.locale} />
      )
    )
  }
  if (variant === 'bridges') {
    return (
      <LayerHeads slot='stream-chart-total' {...props}>
        {(stop, state) => (
          <span
            className={cn(
              'grid justify-items-center text-xs tabular-nums transition-[color] duration-(--motion-layout-duration) ease-(--motion-layout-fade-easing)',
              state === 'rest'
                ? 'text-muted-foreground forced-colors:text-[CanvasText]'
                : 'text-foreground font-medium',
            )}
          >
            <span className='[grid-area:1/1]'>{total(stop)}</span>
            {/* As wide lit as at rest. */}
            <span className='invisible font-medium [grid-area:1/1]'>
              {chart.valueText(totalOf(stop) ?? 0)}
            </span>
          </span>
        )}
      </LayerHeads>
    )
  }
  return (
    <LayerCallouts slot='stream-chart-total' side='start' {...props}>
      {(stop, state) => {
        const value = total(stop)
        if (!value) return null
        return (
          <>
            {state === 'alone' && (
              <span className='text-muted-foreground forced-colors:text-[CanvasText]'>
                {chart.messages.total}
              </span>
            )}
            <span className='font-medium tabular-nums'>{value}</span>
          </>
        )
      }}
    </LayerCallouts>
  )
}

type StreamValueProps = Omit<ComponentProps<'div'>, 'children'> & {
  /** The series whose value shows until another layer is brought forward. */
  dataKey: string
}

/**
 * One layer's value under the terraces, on the guides: `dataKey`'s, or the
 * layer brought forward's. The bridges have no room below for it, so there
 * the tooltip gives the values.
 */
function StreamValue({ dataKey, ...props }: StreamValueProps) {
  const chart = useCartesian()
  const { variant } = useLayersContext()
  if (variant === 'bridges') return null
  const forward =
    chart.emphasis !== null && !chart.hidden.includes(chart.emphasis)
      ? chart.emphasis
      : null
  return (
    <LayerCallouts slot='stream-chart-value' side='end' {...props}>
      {(stop, state) => {
        const key = state === 'rest' ? dataKey : (forward ?? dataKey)
        const value = chart.hidden.includes(key)
          ? null
          : numberOf(chart.valueOf(key, stop))
        // A layer with nothing at a stop has no band there to give the value of.
        if (value === null || value === 0) return null
        return (
          <>
            <Swatch
              color={seriesColor(key)}
              slot={chart.series.indexOf(key)}
              className='transition-[background-color] duration-(--motion-layout-duration) ease-(--motion-layout-fade-easing)'
            />
            {state === 'alone' && (
              // Two fifths of the plot's width, so a long name leaves the value room in a narrow chart.
              <span className='text-muted-foreground flex max-w-[40cqw] min-w-0 forced-colors:text-[CanvasText]'>
                <Swap align='start' className='max-w-full'>
                  <span data-cut className='block truncate'>
                    {chart.config[key]?.label ?? key}
                  </span>
                </Swap>
              </span>
            )}
            <span className='font-medium tabular-nums'>
              <ChartNumber value={value} format={chart.format} locale={chart.locale} />
            </span>
          </>
        )
      }}
    </LayerCallouts>
  )
}

export {
  layerAt,
  StreamChart,
  type StreamChartProps,
  StreamLayer,
  type StreamLayerProps,
  StreamTotal,
  type StreamTotalProps,
  StreamValue,
  type StreamValueProps,
}
