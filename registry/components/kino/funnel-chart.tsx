'use client'

import {
  type CategoryChartProps,
  type ChartWords,
  figureProps,
  partsIn,
  pickedName,
  seriesName,
  tooltipRowClassName,
  tooltipRowLabelClassName,
  tooltipRowValueClassName,
} from '@/registry/lib/chart-base'
import {
  type CartesianChartValue,
  type CartesianStop,
  cartesianTable,
  useCartesian,
  useCartesianChart,
} from '@/registry/lib/chart-cartesian'
import { nestedMarks } from '@/registry/lib/chart-layer-marks'
import {
  besideStop,
  CALLOUT_PADDING,
  CALLOUT_SWATCH,
  calloutClassName,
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
} from '@/registry/lib/chart-layers'
import { registerLineProperties } from '@/registry/lib/chart-line'
import { type ChartOrientation, numberOf, textLength } from '@/registry/lib/chart-math'
import {
  type ChartItem,
  ChartNumber,
  type ChartAnchor,
  formatterOf,
  litNameClassName,
  plotLayerClassName,
  keyColor,
  keyFadeClassName,
  seriesColor,
  Swatch,
  tooltipQuietClassName,
  tooltipStackClassName,
  TooltipTitle,
} from '@/registry/lib/chart-root'
import { bandCentre } from '@/registry/lib/chart-scale'
import type { LayerVariant } from '@/registry/lib/layer-path'
import { numberFormatter } from '@/registry/lib/number-format'
import { type ComponentProps, type CSSProperties, useLayoutEffect } from 'react'

import { cn } from '@/lib/utils'

/*
 * The Funnel chart: how many get through each step, such as sign-up to
 * paid, as one shape that narrows from step to step, with parts of each
 * step nested inside the whole. It is drawn in one of two looks:
 * `terraces`, level at each step with an S between, whose guides carry the
 * whole's value above and a part's below; or `bridges`, a solid column at
 * each step joined to the next by a pale curve, with the rate from step to
 * step on it.
 *
 * Where the steps no longer fit side by side they run down the page. Where
 * the layers sit and how they move is the chart layers lib's; this holds
 * what the chart says.
 */

interface FunnelChartProps extends Omit<
  CategoryChartProps,
  'allowDecimals' | 'domain' | 'ordered' | 'patterns' | 'tickCount' | 'tickValues'
> {
  /**
   * How the layers are drawn: level `terraces` with an S between two steps,
   * the default, or a solid column at each step with pale `bridges` between.
   */
  variant?: LayerVariant
  /**
   * Steps side by side (`vertical`) or down the page (`horizontal`). Left
   * out, they go down the page where the chart is too narrow for them.
   */
  orientation?: ChartOrientation
  /**
   * How the layers arrive the first time the chart comes into view: growing
   * out of the centre line, drawn along from the first step, or simply
   * there, the default, since a page that loads doesn't animate into place.
   */
  entrance?: LayerEntrance
}

/** One step of one series: its value, its shares of the first step and of the step before, and how many dropped off since. */
interface FunnelStep {
  value: number | null
  /** The step before's value; none for the first step. */
  previous: number | null
  ofFirst: number | null
  ofPrevious: number | null
  /** How many the step before had that this one hasn't; none when this one has more. */
  dropped: number | null
}

/** The placeholder's thickness at each step while the data loads: a typical funnel, knowing nothing of the data. */
const PLACEHOLDER_SWELL = [0.96, 0.7, 0.5, 0.34, 0.22] as const

const WHOLE_PERCENT = { style: 'percent', maximumFractionDigits: 0 } as const
const TENTH_PERCENT = { style: 'percent', maximumFractionDigits: 1 } as const

/** How a rate is written: a whole percent, with a tenth below 10%, where a whole one hides the change. */
function rateFormat(rate: number) {
  return rate < 0.1 ? TENTH_PERCENT : WHOLE_PERCENT
}

/** The gap between a value and its rate in a callout, in px. */
const RATE_GAP = 6

/** How much larger than a callout's the text over a bridge's column is: 16px against 12px. */
const HEAD_SCALE = 16 / 12

const funnelChartKeys = ['variant', 'orientation', 'entrance']

/** Every series at a step, read along the steps. */
const X_BROWSE = { kind: 'x' } as const

/** The legend's keys are plain swatches. */
function noMarker() {
  return null
}

/**
 * The chart's root: it nests the series inside each other in the config's
 * order, the whole first, places the steps, and lays out the frame its
 * parts draw in.
 */
function FunnelChart(props: FunnelChartProps) {
  const {
    data,
    config,
    variant = 'terraces',
    orientation,
    entrance = 'none',
    format,
    locale,
    description,
    empty,
    className,
    children,
    ref,
  } = props
  useLayoutEffect(registerLineProperties, [])
  const parts = partsIn(children)
  const total = parts.find((part) => part.type === FunnelTotal)?.props as
    | FunnelTotalProps
    | undefined
  const part = parts.find((each) => each.type === FunnelValue)?.props as
    | FunnelValueProps
    | undefined
  const terraced = variant === 'terraces'
  const text = formatterOf(locale, format)
  const writeRate = (rate: number) =>
    numberFormatter(locale, rateFormat(rate)).format(rate)
  const whole = Object.keys(config)[0]
  // A callout's room is worked out from its text, so the server lays the chart out as the browser does.
  const totalWidths =
    total && whole !== undefined
      ? funnelRates(data.map((datum) => numberOf(datum[whole]))).map((step) => {
          if (step.value === null) return 0
          const value = textLength(text(step.value))
          if (!terraced) return value * HEAD_SCALE
          const share = total.rate === false ? null : step.ofFirst
          return (
            CALLOUT_PADDING +
            value +
            (share === null ? 0 : RATE_GAP + textLength(writeRate(share)))
          )
        })
      : []
  const partWidths =
    terraced && part
      ? data.map((datum) => {
          const value = numberOf(datum[part.dataKey])
          return value === null
            ? 0
            : CALLOUT_PADDING + CALLOUT_SWATCH + textLength(text(value))
        })
      : []
  const layout = useLayersLayout({
    variant,
    count: data.length,
    orientation,
    widest: Math.max(0, ...totalWidths, ...partWidths),
  })
  const { made, layers } = useLayers(
    useCartesianChart(
      { ...props, ordered: false },
      {
        ...layout.chart,
        kinds: [nestedMarks],
        stack: 'none',
        entrance: entrance !== 'none',
      },
    ),
    layout,
    {
      data,
      entrance,
      callouts: {
        start: terraced && total !== undefined,
        end: terraced && part !== undefined,
      },
      // A step's own callouts say all there is, so lighting it leaves the others up.
      keepsRest: true,
    },
  )
  const { chart, placeholder } = made
  const shown = chart.series.filter((key) => !chart.hidden.includes(key))
  const steps = Object.fromEntries(shown.map((key) => [key, stepsOf(chart, key)]))
  const { messages } = chart
  const terms = [messages.ofFirst, messages.ofPrevious, messages.droppedOff] as const
  /**
   * A step's shares and its drop, as written; briefly, the first step's
   * share of itself and the second's of the first, which is its share of
   * the step before, are left out.
   */
  const rates = (key: string, at: number, brief = true) => {
    const step = steps[key]?.[at]
    if (!step) return ['', '', '']
    return [
      step.ofFirst === null || (brief && at < 2) ? '' : writeRate(step.ofFirst),
      step.ofPrevious === null ? '' : writeRate(step.ofPrevious),
      step.dropped === null ? '' : chart.valueText(step.dropped),
    ]
  }
  const nameOf = (key: string) => seriesName(config, key)
  const words: ChartWords = {
    describe: (stop) => {
      const name = pickedName(chart.stopText(stop), chart.selected === stop.key, messages)
      const said = shown
        .map((key) =>
          [
            `${nameOf(key)} ${chart.seriesText(stop, key)}`,
            ...rates(key, stop.index).flatMap((figure, at) =>
              figure ? `${terms[at]} ${figure}` : [],
            ),
          ].join(', '),
        )
        .join('; ')
      return `${name}: ${said}`
    },
    tooltip: (stop) => (
      <FunnelTooltipContent
        chart={chart}
        stop={stop}
        shown={shown}
        rates={(shown[0] === undefined ? [] : rates(shown[0], stop.index)).flatMap(
          (figure, at) => (figure ? [{ term: terms[at]!, figure }] : []),
        )}
      />
    ),
    table: cartesianTable(
      chart,
      shown.flatMap((key) =>
        shown.length === 1
          ? [nameOf(key), ...terms]
          : [nameOf(key), ...terms.map((term) => `${nameOf(key)}, ${term}`)],
      ),
      (stop) =>
        shown.flatMap((key) => [
          chart.seriesText(stop, key),
          ...rates(key, stop.index, false),
        ]),
    ),
  }
  // Beside the step's guide or its column; under it, or over it, where the steps run down the page.
  const anchor = (stop: CartesianStop): ChartAnchor => {
    if (!layers.down) return besideStop(stop, terraced, 0.5, chart.direction)
    const { start, size } = stop.band
    return { x: 0.5, y: start, width: 0, height: size, side: 'bottom' }
  }
  return (
    <LayersFrame
      layers={layers}
      chart={made}
      slot='funnel-chart'
      markerOf={noMarker}
      anchor={anchor}
      words={words}
      browse={X_BROWSE}
      description={description}
      empty={empty}
      placeholder={placeholder && <LayersPlaceholder swells={PLACEHOLDER_SWELL} />}
      className={cn('[--layers-bridge:40%]', className)}
      ref={ref}
      {...figureProps(props, funnelChartKeys)}
    >
      {children}
    </LayersFrame>
  )
}

/** A series' steps, in the data's order. */
function stepsOf(chart: CartesianChartValue, key: string) {
  return funnelRates(chart.current.map((stop) => numberOf(chart.valueOf(key, stop))))
}

/**
 * A step in the tooltip: each shown series' value, then the whole's shares
 * of the first step and of the step before, and how many dropped off.
 */
function FunnelTooltipContent({
  chart,
  stop,
  shown,
  rates,
}: {
  chart: CartesianChartValue
  stop: ChartItem
  shown: readonly string[]
  rates: readonly { term: string; figure: string }[]
}) {
  return (
    // The tooltip sits outside the chart, so it carries the chart's id for its colours.
    <div
      data-chart={chart.id}
      className={cn(tooltipStackClassName, '[--tooltip-lines:--spacing(40)]')}
    >
      <TooltipTitle>{chart.stopText(stop)}</TooltipTitle>
      {shown.map((key) => (
        <div
          key={key}
          data-lit={chart.emphasis === key ? '' : undefined}
          className={tooltipRowClassName}
        >
          <Swatch color={seriesColor(key)} slot={chart.series.indexOf(key)} />
          <span className={tooltipRowLabelClassName}>
            {chart.config[key]?.label ?? key}
          </span>
          <span dir='auto' className={tooltipRowValueClassName}>
            {chart.seriesText(stop, key)}
          </span>
        </div>
      ))}
      {rates.length > 0 && (
        <div className='border-background/20 mt-0.5 grid gap-1 border-t pt-1 forced-colors:border-[CanvasText]'>
          {rates.map(({ term, figure }) => (
            <div key={term} className='flex items-center gap-4'>
              <span className={cn(tooltipQuietClassName, 'flex-1')}>{term}</span>
              <span dir='auto' className={tooltipRowValueClassName}>
                {figure}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

type FunnelLayerProps = ChartLayerProps

/** One series' layer of the funnel, in its colour, inside the one before it in the config. */
function FunnelLayer(props: FunnelLayerProps) {
  return <ChartLayer part='FunnelLayer' slot='funnel-chart-layer' {...props} />
}

FunnelLayer.declare = declareLayer

type FunnelTotalProps = Omit<ComponentProps<'div'>, 'children'> & {
  /**
   * Gives a rate with the value, on by default: on the terraces each step's
   * share of the first, on the bridges its share of the step before.
   */
  rate?: boolean
}

/** The whole's value at each step, with its rate: on the guides of the terraces, or over the columns of the bridges. */
function FunnelTotal({ rate = true, ...props }: FunnelTotalProps) {
  const chart = useCartesian()
  const { variant } = useLayersContext()
  const whole = chart.series.find((key) => !chart.hidden.includes(key))
  if (whole === undefined) return null
  const steps = stepsOf(chart, whole)
  const number = (value: number) => (
    <ChartNumber value={value} format={chart.format} locale={chart.locale} />
  )
  if (variant === 'bridges') {
    return (
      <>
        <LayerHeads slot='funnel-chart-total' {...props}>
          {(stop) => {
            const value = steps[stop.index]?.value ?? null
            return (
              value !== null && (
                <span className='text-foreground block text-base font-medium tabular-nums'>
                  {number(value)}
                </span>
              )
            )
          }}
        </LayerHeads>
        {rate && <BridgeRates steps={steps} />}
      </>
    )
  }
  return (
    <LayerCallouts slot='funnel-chart-total' side='start' {...props}>
      {(stop) => {
        const step = steps[stop.index]
        if (!step || step.value === null) return null
        return (
          <>
            <span className='font-medium tabular-nums'>{number(step.value)}</span>
            {rate && step.ofFirst !== null && (
              <span className='text-muted-foreground tabular-nums forced-colors:text-[CanvasText]'>
                <ChartNumber
                  value={step.ofFirst}
                  format={rateFormat(step.ofFirst)}
                  locale={chart.locale}
                />
              </span>
            )}
          </>
        )
      }}
    </LayerCallouts>
  )
}

/** The share of each step that goes on to the next, on the bridge between them. */
function BridgeRates({ steps }: { steps: readonly FunnelStep[] }) {
  const chart = useCartesian()
  const { down } = useLayersContext()
  if (chart.status !== 'ready') return null
  const rtl = chart.direction === 'rtl'
  return (
    <div
      aria-hidden
      data-slot='funnel-chart-rates'
      data-hidden={chart.entered ? undefined : ''}
      className={cn(
        plotLayerClassName,
        'z-9 transition-opacity duration-(--motion-enter-duration) ease-(--motion-enter-easing) data-hidden:opacity-0',
      )}
    >
      {chart.current.map((stop, at) => {
        const before = chart.current[at - 1]
        const rate = steps[stop.index]?.ofPrevious ?? null
        if (!before || rate === null) return null
        // Halfway over the gap between the two columns.
        const middle = (before.band.start + before.band.size + stop.band.start) / 2
        const place = `${(rtl && !down ? 1 - middle : middle) * 100}%`
        return (
          <div
            key={stop.key}
            className={cn(
              calloutClassName,
              'absolute -translate-1/2 font-medium tabular-nums',
            )}
            style={down ? { left: '50%', top: place } : { left: place, top: '50%' }}
          >
            <ChartNumber value={rate} format={rateFormat(rate)} locale={chart.locale} />
          </div>
        )
      })}
    </div>
  )
}

type FunnelValueProps = Omit<ComponentProps<'div'>, 'children'> & {
  /** The series whose value it gives, a part of the whole. */
  dataKey: string
}

/**
 * One part's value at each step, under the terraces on their guides. The
 * bridges have no room below for it, so there the tooltip gives it.
 */
function FunnelValue({ dataKey, ...props }: FunnelValueProps) {
  const chart = useCartesian()
  const { variant } = useLayersContext()
  if (variant === 'bridges' || chart.hidden.includes(dataKey)) return null
  return (
    <LayerCallouts slot='funnel-chart-value' side='end' {...props}>
      {(stop) => {
        const value = numberOf(chart.valueOf(dataKey, stop))
        if (value === null) return null
        return (
          <>
            <Swatch
              color={keyColor(chart, dataKey)}
              slot={chart.series.indexOf(dataKey)}
              className={keyFadeClassName}
            />
            <span className='font-medium tabular-nums'>
              <ChartNumber value={value} format={chart.format} locale={chart.locale} />
            </span>
          </>
        )
      }}
    </LayerCallouts>
  )
}

type FunnelStepsProps = Omit<ComponentProps<'div'>, 'children'>

/**
 * The steps' names, whole: under the funnel, wrapped to their step's width,
 * or beside it where the steps run down the page.
 */
function FunnelSteps({ className, style, ...props }: FunnelStepsProps) {
  const chart = useCartesian()
  const { variant, width, turn, down } = useLayersContext()
  const lit = useLitStop()
  if (chart.status !== 'ready') return null
  const rtl = chart.direction === 'rtl'
  const [first, second] = chart.current
  // As wide as the room from one step to the next.
  const step = first && second ? bandCentre(second.band) - bandCentre(first.band) : 1
  const bridged = variant === 'bridges'
  const last = chart.current.length - 1
  const names = chart.current.map((stop, at) => {
    const isLit = lit.shown && lit.stop?.key === stop.key
    return (
      <span
        key={stop.key}
        data-lit={isLit ? '' : undefined}
        className={cn(
          'w-max rounded-(--control-radius-xs) px-1.5 py-0.5 text-balance wrap-break-word transition-[color,background-color] duration-(--motion-layout-duration) ease-(--motion-layout-fade-easing)',
          isLit && litNameClassName,
          down
            ? [
                sideInset.start,
                // Its text, not the ground it has when lit, lines up with the callouts.
                'absolute top-0 -ms-1.5 max-w-[calc(100%_-_var(--layers-inset,0px)_+_--spacing(1.5))]',
                // Over the callout on the guide, or under the value on the column's line.
                bridged
                  ? '[translate:0_calc(var(--at)*100cqh_-_--spacing(0.5))]'
                  : '[translate:0_calc(var(--at)*100cqh_-_100%_-_--spacing(3.5))]',
              ]
            : [
                'mt-2 max-w-[calc(var(--step)*100cqw_-_--spacing(1.5))] [grid-area:1/1] [justify-self:left]',
                bridged
                  ? '[translate:clamp(--spacing(-1.5),calc(var(--at)*100cqw_-_50%),calc(100cqw_-_100%_+_--spacing(1.5)))_0]'
                  : '[translate:clamp(var(--callout-inset),calc(var(--at)*100cqw_-_50%),calc(100cqw_-_100%_-_var(--callout-inset)))_0]',
                bridged && at === 0
                  ? 'text-start'
                  : bridged && at === last
                    ? 'text-end'
                    : 'text-center',
              ],
        )}
        style={{ '--at': stopPlace(stop, down, rtl) } as CSSProperties}
      >
        {chart.stopText(stop)}
      </span>
    )
  })
  return (
    <div
      aria-hidden
      data-slot='funnel-chart-steps'
      className={cn(
        'text-muted-foreground pointer-events-none relative z-9 text-xs leading-tight forced-colors:text-[CanvasText]',
        down
          ? [sideColumnClassName, '[container-type:size]']
          : '[container-type:inline-size] [grid-area:bottom-axis]',
        className,
      )}
      style={{ '--step': step, ...style } as CSSProperties}
      {...props}
    >
      {down ? (
        names
      ) : (
        <div
          className={cn('grid items-start', width === 0 && 'overflow-y-clip')}
          // Until the width is measured, CSS leaves the row out where the steps are about to turn down the page.
          style={
            width === 0
              ? { maxHeight: `clamp(0px, (100cqw - ${turn}px) * 9999, 20rem)` }
              : undefined
          }
        >
          {names}
        </div>
      )}
    </div>
  )
}

/** Each step of a series: its value, its shares of the first step and of the step before, and how many dropped off since. */
function funnelRates(values: readonly (number | null)[]): FunnelStep[] {
  const first = values[0] ?? null
  return values.map((value, at) => {
    const previous = at === 0 ? null : (values[at - 1] ?? null)
    const share = (of: number | null) =>
      value === null || of === null || of <= 0 ? null : value / of
    return {
      value,
      previous,
      ofFirst: share(first),
      ofPrevious: share(previous),
      dropped:
        value === null || previous === null || previous < value ? null : previous - value,
    }
  })
}

export {
  FunnelChart,
  type FunnelChartProps,
  FunnelLayer,
  type FunnelLayerProps,
  type FunnelStep,
  FunnelSteps,
  funnelRates,
  type FunnelStepsProps,
  FunnelTotal,
  type FunnelTotalProps,
  FunnelValue,
  type FunnelValueProps,
}
