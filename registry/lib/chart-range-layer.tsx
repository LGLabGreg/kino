'use client'

import type { ChartFrame } from '@/registry/lib/chart-base'
import type { ReadingDirection } from '@/registry/lib/chart-math'
import {
  type ChartRange,
  type ChartView,
  isWhole,
  keptSpan,
  layerStyle,
  nearestRows,
  pinOf,
  type RangeStop,
  rangeOfRows,
  type RowEdges,
  sameSpan,
  spanBetween,
  type ViewSpan,
} from '@/registry/lib/chart-range'
import type { ChartMoves } from '@/registry/lib/chart-root'
import { isCanceled, useControllable } from '@/registry/lib/controllable'
import type { ChangeDetails, CommitDetails } from '@ui-sdk/core'
import {
  type CSSProperties,
  type ReactNode,
  type RefCallback,
  type RefObject,
  startTransition,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'

import { cn } from '@/lib/utils'

/*
 * A chart that shows a range of its rows: every layer placed by x, such as a
 * series, the lit marks and the x axis's ticks, sits in a `ChartRangeLayer`,
 * which holds the whole period and is sized and moved so that the plot shows
 * the range. A drag writes every layer at once with no render, so x follows
 * the pointer; React renders only when a row comes in or goes, in a
 * transition, so a chart of many rows never holds the pointer up, and the
 * value axis eases to its new fit. Let go, or given a new range, the layers glide.
 */

/** The range a chart shows, yours to control or its own. */
interface ChartRangeProps {
  /** The first and last row the plot shows, by their `index` as the data writes it: `{ from, to }`, or null for the whole period. */
  range?: ChartRange
  /** The range it shows first, when you don't control it. */
  defaultRange?: ChartRange
  /** Each time the range takes in or lets go of a row, during a drag too, when it runs in a React transition. */
  onRangeChange?: (range: ChartRange, details: ChangeDetails) => void
  /** Once, when a drag, a press or a key ends: the time to load what the range needs. */
  onRangeCommit?: (range: ChartRange, details: CommitDetails) => void
}

/** The props of `ChartRangeProps`, which aren't a chart's `<figure>`'s. */
const chartRangeKeys = [
  'range',
  'defaultRange',
  'onRangeChange',
  'onRangeCommit',
] as const satisfies readonly (keyof ChartRangeProps)[]

/** Every layer of a chart that shows a range, and the stretch of the period they show now. */
interface RangeLayers {
  /** Keeps a layer in step with the rest; a ref. */
  layer: RefCallback<HTMLElement>
  /** The stretch shown now, mid-drag and mid-glide too. */
  drawn: () => ViewSpan
  /** Calls `draw` with the stretch each time it changes, until what it returns is called. */
  follow: (draw: (span: ViewSpan) => void) => () => void
  /** Shows `span` in every layer at once. */
  show: (span: ViewSpan, direction: ReadingDirection) => void
}

function createRangeLayers(first: ViewSpan): RangeLayers {
  let shown = first
  let way: ReadingDirection = 'ltr'
  const layers = new Set<HTMLElement>()
  const followers = new Set<(span: ViewSpan) => void>()
  const write = (element: HTMLElement) => {
    Object.assign(element.style, layerStyle(shown, way))
    if (element.dataset.pins !== undefined) {
      for (const label of element.querySelectorAll<HTMLElement>('[data-pin]'))
        label.style.setProperty(
          '--pin',
          String(pinOf(Number(label.dataset.pin), shown, way)),
        )
    }
    element.parentElement?.toggleAttribute('data-whole', isWhole(shown))
  }
  return {
    layer: (element) => {
      if (!element) return undefined
      layers.add(element)
      return () => {
        layers.delete(element)
      }
    },
    drawn: () => shown,
    follow: (draw) => {
      followers.add(draw)
      return () => {
        followers.delete(draw)
      }
    },
    show: (span, direction) => {
      shown = span
      way = direction
      for (const element of layers) write(element)
      for (const draw of followers) draw(span)
    },
  }
}

/** What a chart that shows a range hands its parts: its layers, and how a drag, a press or a key changes it. */
interface ChartRangeState extends Pick<RangeLayers, 'layer' | 'drawn' | 'follow'> {
  range: ChartRange
  /** Whether a drag holds the range now. */
  held: boolean
  /** The view as it was before a drag, until it ends. */
  settled: ChartView
  /** Moves the plot to `span` at once, and the range to the whole rows nearest it: a drag's every move. */
  hold: (span: ViewSpan, details: ChangeDetails) => void
  /** Ends a drag, in a transition as its moves are, so it lands after them: the plot settles on the range's whole rows. */
  release: (details: CommitDetails) => void
  /** Sets the range, which the plot glides to: a press, a key or an agent. False when `onRangeChange` called it off. */
  set: (range: ChartRange, details: ChangeDetails) => boolean
}

/** The range a chart shows, and whether it shows one at all: null for a chart given none. */
function useRangeValue({ range, defaultRange, onRangeChange }: ChartRangeProps) {
  // In a box, new each time: a drag back to the range shown now, before the one it asked for has
  // rendered, still takes that one back.
  const [{ value }, setBox] = useControllable(
    range === undefined ? undefined : { value: range },
    { value: defaultRange ?? null },
    (box, details: ChangeDetails) => onRangeChange?.(box.value, details),
  )
  // The view a drag started from, until it ends.
  const [heldFrom, setHeldFrom] = useState<ChartView | null>(null)
  const ranged = range !== undefined || defaultRange !== undefined
  return {
    ranged,
    value,
    setValue: (next: ChartRange, details: ChangeDetails) =>
      setBox({ value: next }, details),
    heldFrom,
    setHeldFrom,
  }
}

/**
 * Keeps a chart's layers on `view`: at once while a drag holds them, before
 * the chart has painted and when its first rows arrive; otherwise gliding
 * there on `layout`, in step with the marks and the value axis.
 */
function useChartRange(
  { ranged, value, setValue, heldFrom, setHeldFrom }: ReturnType<typeof useRangeValue>,
  {
    view,
    edges,
    stops,
    least,
    moves,
    root,
    direction,
    onRangeCommit,
  }: {
    view: ChartView
    edges: RowEdges
    stops: readonly RangeStop[]
    least: number
    moves: ChartMoves
    root: RefObject<HTMLElement | null>
    direction: ReadingDirection
    onRangeCommit: ChartRangeProps['onRangeCommit']
  },
): ChartRangeState | null {
  const { start, end } = view
  const held = heldFrom !== null
  const [layers] = useState(() => createRangeLayers({ start, end }))
  const count = stops.length
  const drew = useRef({ count: 0, direction })
  useLayoutEffect(() => {
    if (!ranged) return
    const was = drew.current
    drew.current = { count, direction }
    const from = layers.drawn()
    // React has just written where the view rests; a drag's place goes back over it.
    if (held) {
      layers.show(from, direction)
      return
    }
    const to = { start, end }
    const atOnce =
      was.count === 0 ||
      was.direction !== direction ||
      sameSpan(from, to) ||
      !root.current?.closest('[data-mounted]')
    if (atOnce) {
      layers.show(to, direction)
      return
    }
    return moves.follow(
      'layout',
      (progress) => layers.show(spanBetween(from, to, progress), direction),
      1,
    ).stop
  }, [ranged, start, end, count, held, direction, layers, moves, root])

  // A drag, a press or a key ends with the render that shows its range, so what it commits is the
  // range on the chart: the one a controlled chart was given, whatever the drag asked for.
  const [ended, setEnded] = useState<CommitDetails | null>(null)
  const committed = useRef<CommitDetails | null>(null)
  // The range asked for that no render has shown yet, so a drag asks for each once.
  const asked = useRef<{ range: ChartRange } | null>(null)
  useEffect(() => {
    if (asked.current && sameRange(asked.current.range, value)) asked.current = null
    if (ended === null || committed.current === ended) return
    committed.current = ended
    asked.current = null
    onRangeCommit?.(value, ended)
  }, [value, ended, onRangeCommit])

  if (!ranged) return null
  const set = (range: ChartRange, details: ChangeDetails) => {
    if (sameRange(range, value) && asked.current === null) return true
    setValue(range, details)
    if (isCanceled(details)) return false
    asked.current = { range }
    return true
  }
  return {
    layer: layers.layer,
    drawn: layers.drawn,
    follow: layers.follow,
    range: value,
    held,
    settled: heldFrom ?? view,
    hold: (span, details) => {
      const kept = keptSpan(span)
      setHeldFrom((from) => from ?? view)
      layers.show(kept, direction)
      startTransition(() => {
        const range = rangeOfRows(nearestRows(kept, edges, least), stops)
        if (held && asked.current && sameRange(range, asked.current.range)) return
        set(range, details)
      })
    },
    release: (details) => {
      startTransition(() => {
        setHeldFrom(null)
        setEnded(details)
      })
    },
    set,
  }
}

function sameRange(a: ChartRange, b: ChartRange) {
  return a === b || (a?.from === b?.from && a?.to === b?.to)
}

/** How far past the plot's sides a layer shows, for what stands on its edge. */
const reaches = {
  /** Not at all: a line, an area or a bar is cut at the plot's edge, but for half a stroke of the whole period's own ends. */
  plot: 'inset-x-0 data-whole:-inset-x-2 data-whole:px-2',
  /** By the room the frame keeps for a dot there. */
  room: '-inset-x-2 px-2',
}

/**
 * Holds a label at `place` along the whole period inside the plot while its
 * place is in view: centred on it, or against the edge it is near. Once its
 * place has gone past the edge, the label goes after it. For an element in a
 * layer with `pins`, around the label or the label itself, which takes
 * `pinnedClassName`. Each has a variable of its own, so a drag restyles only
 * the labels in view.
 */
function pinnedAt(place: number, view: ViewSpan, direction: ReadingDirection) {
  return {
    'data-pin': place,
    style: { '--pin': pinOf(place, view, direction) } as CSSProperties,
  }
}

const pinnedClassName =
  '[translate:clamp(-100%,clamp(-100cqw*var(--pin),-50%,100cqw*(1-var(--pin))-100%),0%)_0]'

/**
 * A layer placed by x, on a chart that shows a range of its rows: as long as
 * the whole period needs, cut at the plot's sides and as far past them as
 * `reach` says. What stands along the period is placed in percent, which a
 * drag moves with no transition starting again; `cqw` still measures the
 * plot, so the layer is no size container. With `pins`, its labels hold
 * themselves inside the plot (`pinnedAt`). Its children as they are on a
 * chart with no range.
 */
function ChartRangeLayer({
  frame: { range, view },
  direction,
  reach = 'plot',
  pins = false,
  className,
  children,
}: {
  frame: Pick<ChartFrame, 'range' | 'view'>
  direction: ReadingDirection
  reach?: keyof typeof reaches
  /** Whether labels in it are `pinnedAt` places. */
  pins?: boolean
  className?: string
  children: ReactNode
}) {
  if (!range) return children
  const { layer } = range
  return (
    <div
      data-slot='chart-range-layer'
      data-whole={isWhole(view) ? '' : undefined}
      className={cn('absolute inset-y-0 overflow-x-clip', reaches[reach], className)}
    >
      <div
        ref={layer}
        data-pins={pins ? '' : undefined}
        className='relative h-full'
        style={layerStyle(view, direction)}
      >
        {children}
      </div>
    </div>
  )
}

export {
  chartRangeKeys,
  ChartRangeLayer,
  type ChartRangeProps,
  type ChartRangeState,
  pinnedAt,
  pinnedClassName,
  useChartRange,
  useRangeValue,
}
