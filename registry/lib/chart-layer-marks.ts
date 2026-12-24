import type { MarkKind, SeriesSpans } from '@/registry/lib/chart-frame'
import { highestPlace } from '@/registry/lib/chart-line-marks'
import {
  numberOf,
  rangeOf,
  type SeriesValueOf,
  type Span,
} from '@/registry/lib/chart-math'

/*
 * Layers around a centre line, whose thickness is their value.
 *
 * Stacked: each layer sits on the one below it, the first in the config on
 * top, so the whole is as thick as their total. Nested: each layer is a part
 * of the one before it and sits inside it, the first in the config the whole.
 * Either way a hidden layer thins to nothing where it sits, and the rest
 * close over it.
 */

/** The thinnest a nested layer with anything in it is drawn, as a share of the thickest. */
const LEAST_THICKNESS = 1 / 200

/** A layer's value at a stop, null when missing; below zero and ranges throw, naming the row. */
function layerValue(value: unknown, key: string, at: number): number | null {
  if (rangeOf(value)) {
    throw new Error(
      `Row ${at} gives \`${key}\` a range: a layer is as thick as its value, so give it a single one.`,
    )
  }
  const number = numberOf(value)
  if (number !== null && number < 0) {
    throw new Error(
      `Row ${at} gives \`${key}\` ${number}: a layer is as thick as its value, so it can't show one below zero.`,
    )
  }
  return number
}

/** The spans of `series` at each of `count` stops, from what `stop` works out for one. */
function spansBy(
  count: number,
  series: readonly string[],
  stop: (at: number) => (Span | null)[],
): SeriesSpans {
  const stops = Array.from({ length: count }, (_, at) => stop(at))
  return Object.fromEntries(
    series.map((key, layer) => [key, stops.map((spans) => spans[layer] ?? null)]),
  )
}

/**
 * The thickest the whole gets, centred; null with no stops. With every layer
 * hidden, or none with anything in it, it still has a middle, which the
 * layers thin to.
 */
function centredExtent(spans: SeriesSpans, count: number): Span | null {
  if (count === 0) return null
  const reach = Math.max(
    0,
    ...Object.values(spans).flatMap((layer) => layer.map((span) => span?.[1] ?? 0)),
  )
  return reach === 0 ? [-1, 1] : [-reach, reach]
}

/** Layers on top of each other, the first on top, centred: a stream. A missing value counts as nothing. */
const stackedMarks: MarkKind = {
  mark: 'area',
  stacks: true,
  runsOn: true,
  stands: 'band',
  spans: ({ count, valueOf, series, shown }) => {
    const spans = spansBy(count, series, (at) => {
      const values = series.map((key) => {
        const value = layerValue(valueOf(key, at), key, at) ?? 0
        return shown.includes(key) ? value : 0
      })
      let top = values.reduce((sum, value) => sum + value, 0) / 2
      return values.map((value): Span => {
        const span: Span = [top - value, top]
        top -= value
        return span
      })
    })
    return { spans, extent: centredExtent(spans, count) }
  },
  reach: highestPlace,
}

/**
 * Layers inside each other, the first the whole: a funnel. A missing value
 * leaves a gap. Throws, naming the row, on a layer with more than the one it
 * is part of.
 */
const nestedMarks: MarkKind = {
  mark: 'area',
  stacks: false,
  runsOn: true,
  stands: 'band',
  spans: ({ count, valueOf, series, shown }) => {
    checkNested(count, valueOf, series)
    const thickest = Math.max(
      0,
      ...shown.flatMap((key) =>
        Array.from({ length: count }, (_, at) => numberOf(valueOf(key, at)) ?? 0),
      ),
    )
    const spans = spansBy(count, series, (at) =>
      series.map((key): Span | null => {
        const value = numberOf(valueOf(key, at))
        if (value === null) return null
        if (value === 0 || !shown.includes(key)) return [0, 0]
        const half = Math.max(value, thickest * LEAST_THICKNESS) / 2
        return [-half, half]
      }),
    )
    return { spans, extent: centredExtent(spans, count) }
  },
  reach: highestPlace,
}

/** Throws where a layer has more than the last one before it that has a value. */
function checkNested(count: number, valueOf: SeriesValueOf, series: readonly string[]) {
  for (let at = 0; at < count; at += 1) {
    let whole: { key: string; value: number } | null = null
    for (const key of series) {
      const value = layerValue(valueOf(key, at), key, at)
      if (value === null) continue
      if (whole && value > whole.value) {
        throw new Error(
          `Row ${at} gives \`${key}\` ${value}, more than \`${whole.key}\`'s ${whole.value}: each layer is a part of the one before it in the config, so put the larger one first.`,
        )
      }
      whole = { key, value }
    }
  }
}

export { nestedMarks, stackedMarks }
