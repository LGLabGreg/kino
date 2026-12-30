import { labelBox, labelsMeet, type Span } from '@/registry/lib/chart-math'
import type { RangeStop, RowEdges, RowSpan } from '@/registry/lib/chart-range'
import {
  type Band,
  bandCentre,
  labelsLength,
  type NumberScale,
  type TimeScale,
} from '@/registry/lib/chart-scale'
import {
  dayOf,
  formatInstant,
  timeIntervals,
  timeTickLabel,
  timeTicks,
  type TimeUnit,
  type Weekday,
} from '@/registry/lib/dates'
import type { LinePoint } from '@/registry/lib/line-path'

/*
 * What a range brush's strip draws: a small copy of a chart's whole period,
 * as points and bars in fractions of the strip, and the names under it that
 * a press shows. Where rows stand closer than a few pixels, the strip draws
 * their averages by week, month or longer instead. Every function here is
 * pure.
 */

/** Rows drawn as one mark: a single row, or a week's, a month's or longer. */
interface StripBin extends RowSpan {
  key: string
}

/** A bar on the strip, as fractions of it from the reading start and the top. */
interface StripBar {
  key: string
  start: number
  size: number
  top: number
  base: number
  /** Whether it has a value; without one it lies on the baseline. */
  defined: boolean
}

/** A name under the strip, and the rows a press on it shows. */
interface StripName {
  key: string
  text: string
  /** Its place along the strip, from the reading start. */
  place: number
  rows: RowSpan
}

/** The least room, in px, a row's own mark takes; closer rows are averaged. */
const MIN_MARK_PX = 3

/** The clearance between two names, in px. */
const NAME_GAP_PX = 22

/** Units from the finest, to compare two. */
const UNITS: readonly TimeUnit[] = [
  'second',
  'minute',
  'hour',
  'day',
  'week',
  'month',
  'year',
]

/** The calendar a strip of times is averaged and named by. */
interface StripCalendar {
  timeZone: string
  /** The finest unit its times hold. */
  unit: TimeUnit
  firstDay: Weekday
}

/**
 * The bins of `stops` on a strip `width` px long: every row its own while
 * each has `MIN_MARK_PX`, then the finest calendar step that gives each bin
 * that room, or along categories as many rows in turn as it takes. Days are
 * averaged by whole weeks, months, quarters or years, never by pairs of days.
 */
function stripBins(
  stops: readonly RangeStop[],
  width: number,
  calendar: StripCalendar | null,
): StripBin[] {
  const single = () =>
    stops.map((_, at) => ({ key: binKey(stops, at), first: at, last: at }))
  if (stops.length === 0 || width / stops.length >= MIN_MARK_PX) return single()
  if (!calendar) {
    const size = Math.ceil((MIN_MARK_PX * stops.length) / width)
    return Array.from({ length: Math.ceil(stops.length / size) }, (_, at) => ({
      key: binKey(stops, at * size),
      first: at * size,
      last: Math.min(stops.length, (at + 1) * size) - 1,
    }))
  }
  const times = stops.map((stop) => stop.time ?? 0)
  const domain = [times[0]!, times.at(-1)!] as const
  const interval = timeIntervals(domain[1] - domain[0], width / MIN_MARK_PX)
    .filter(({ unit }) => calendar.unit !== 'day' || unit !== 'day')
    .at(-1)
  if (!interval) return single()
  const boundaries = timeTicks(domain, interval, calendar.timeZone, calendar.firstDay)
  const bins: StripBin[] = []
  let next = 0
  times.forEach((time, at) => {
    const isPast = next < boundaries.length && time >= boundaries[next]!
    while (next < boundaries.length && time >= boundaries[next]!) next += 1
    const open = bins.at(-1)
    if (open && !isPast) open.last = at
    else bins.push({ key: binKey(stops, at), first: at, last: at })
  })
  return bins
}

function binKey(stops: readonly RangeStop[], at: number) {
  const { name, time } = stops[at]!
  return String(time ?? name)
}

/** The mean of a bin's spans, its low ends and its high ends apart; null where no row has a value. */
function meanSpan(
  spans: readonly (Span | null)[],
  { first, last }: RowSpan,
): Span | null {
  const held = spans.slice(first, last + 1).filter((span) => span !== null)
  if (held.length === 0) return null
  const mean = (end: 0 | 1) =>
    held.reduce((sum, span) => sum + span[end], 0) / held.length
  return [mean(0), mean(1)]
}

interface StripSeries {
  /** Its span in every row. */
  spans: readonly (Span | null)[]
  scale: NumberScale
  baseline: number
  /** Whether it lies on the baseline, as a hidden one does. */
  flat: boolean
}

/**
 * A line's or an area's points along the strip, one for each bin at the
 * middle of its rows, the first and the last at the series' own first and
 * last row, so it reaches as far as it does on the plot. `has` says whether
 * the series has a row at a stop: a bin with none gives no point, which a
 * line runs past, where a row with no value breaks it.
 */
function stripPoints(
  bins: readonly StripBin[],
  bands: readonly Band[],
  has: (row: number) => boolean,
  { spans, scale, baseline, flat }: StripSeries,
  withBase: boolean,
): LinePoint[] {
  const held = bins.flatMap((bin) => {
    const centres: number[] = []
    for (let row = bin.first; row <= bin.last; row += 1) {
      if (has(row)) centres.push(bandCentre(bands[row]!))
    }
    return centres.length > 0 ? [{ bin, centres }] : []
  })
  return held.map(({ bin, centres }, at) => {
    const mean = meanSpan(spans, bin)
    const { top, base } = heightsOf(mean, scale, baseline, flat)
    const middle = centres.reduce((sum, centre) => sum + centre, 0) / centres.length
    const isAlone = held.length === 1
    const x = isAlone
      ? middle
      : at === 0
        ? centres[0]!
        : at === held.length - 1
          ? centres.at(-1)!
          : middle
    return {
      key: bin.key,
      x,
      y: top,
      ...(withBase ? { base } : {}),
      defined: mean !== null,
    }
  })
}

/** The highest of `heights`, fractions from the top, which the strip is stretched to: means fall short of the highest row. */
function highestOf(heights: readonly number[]): number {
  return Math.min(1, ...heights)
}

/** A height stretched so that `highest` reaches the top of `band`, the stretch of the strip its axis draws in from its foot, and the band's bottom stays. */
function stretched(height: number, highest: number, [foot, head]: Span): number {
  const bottom = 1 - foot
  return highest < bottom
    ? bottom - ((bottom - height) * (head - foot)) / (bottom - highest)
    : height
}

/** A series' bars along the strip, one for each bin as wide as its rows' bars together; `slot` is the series' own part of a band. */
function stripBars(
  bins: readonly StripBin[],
  bands: readonly Band[],
  slot: (band: Band) => Band,
  { spans, scale, baseline, flat }: StripSeries,
): StripBar[] {
  return bins.map((bin) => {
    const start = bands[bin.first]!.start
    const last = bands[bin.last]!
    const own = slot({ start, size: last.start + last.size - start })
    const mean = meanSpan(spans, bin)
    return {
      key: bin.key,
      start: own.start,
      size: own.size,
      ...heightsOf(mean, scale, baseline, flat),
      defined: mean !== null,
    }
  })
}

function heightsOf(
  span: Span | null,
  scale: NumberScale,
  baseline: number,
  flat: boolean,
): { top: number; base: number } {
  const rest = 1 - baseline
  if (!span || flat) return { top: rest, base: rest }
  return { top: 1 - scale.place(span[1]), base: 1 - scale.place(span[0]) }
}

/** Ticks the names under a strip may stand at, and where the rows each shows end: at the next of `ends`. */
interface NameStep {
  unit: TimeUnit
  ticks: readonly number[]
  ends: readonly number[]
}

/**
 * The steps the names under a strip of times may take, the finest first: the
 * axis's own down to months, then every second month, quarters, half years
 * and years. Every second month and every second year name themselves alone.
 */
function nameSteps(scale: TimeScale): NameStep[] {
  const sets = scale.tickSets.map((ticks, at) => ({
    ticks,
    unit: stepUnit(ticks, scale.tickSets.slice(at + 1), scale),
  }))
  const finer = sets
    .filter(({ unit }) => unit !== 'month' && unit !== 'year')
    .map(({ ticks, unit }): NameStep => ({ ticks, unit, ends: ticks }))
    .reverse()
  const months = sets.filter(({ unit }) => unit === 'month').at(-1)?.ticks ?? []
  const years = sets.filter(({ unit }) => unit === 'year').map(({ ticks }) => ticks)
  const startsOf = (length: number) =>
    months.filter((tick) => (monthOf(tick, scale) - 1) % length === 0)
  const quarters = startsOf(3)
  const halves = startsOf(6)
  const byMonth: { ticks: readonly number[]; ends: readonly number[] }[] =
    quarters.length === months.length
      ? []
      : [
          { ticks: months, ends: months },
          { ticks: startsOf(2), ends: months },
        ]
  return [
    ...finer,
    ...[
      ...byMonth,
      { ticks: quarters, ends: quarters },
      { ticks: halves, ends: halves },
    ].map((step): NameStep => ({ ...step, unit: 'month' })),
    ...years
      .map((ticks): NameStep => ({ ticks, unit: 'year', ends: years.at(-1)! }))
      .reverse(),
  ]
}

function monthOf(tick: number, { timeZone }: TimeScale) {
  return Number(dayOf(tick, timeZone).slice(5, 7))
}

/**
 * How a step's names write the first tick of a year among its months, the
 * fullest first: "Jan 2026", "Jan" where no month is named twice, or "2026",
 * which then shows the whole year.
 */
const JANUARY_STYLES = ['month-and-year', 'month', 'year'] as const

/**
 * The names under a strip of times `width` px long: the ticks of the finest
 * calendar step whose names fit it, each naming the rows up to the step's
 * next tick, so "Oct" shows October among months and October to December
 * among quarters. A tick with no row before the next one gets no name.
 */
function timeNames(
  stops: readonly RangeStop[],
  scale: TimeScale,
  width: number,
  textWidth: (text: string) => number,
  locale: Intl.LocalesArgument,
): StripName[] {
  const isInside = (tick: number) => scale.place(tick) > 0 && scale.place(tick) < 1
  const fits = (named: readonly { tick: number; text: string }[]) =>
    named.length > 0 &&
    labelsLength(
      named.map(({ tick }) => scale.place(tick)),
      named.map(({ text }) => textWidth(text)),
      NAME_GAP_PX,
    ) <= width
  for (const { unit, ticks, ends } of nameSteps(scale)) {
    for (const january of unit === 'month'
      ? JANUARY_STYLES
      : JANUARY_STYLES.slice(0, 1)) {
      const all = ticks.map((tick) => {
        const isYear = scale.boundaryAt(tick) === 'year'
        if (!isYear || january === 'month-and-year')
          return { tick, text: stepLabel(tick, unit, scale, locale), ends }
        const text = timeTickLabel(tick, locale, scale.timeZone, january)
        if (january === 'month') return { tick, text, ends }
        return {
          tick,
          text,
          ends: ends.filter((end) => scale.boundaryAt(end) === 'year'),
        }
      })
      // A name at either end is kept inside the strip, so the step may fit without those.
      const named = [all, all.filter(({ tick }) => isInside(tick))].find(fits)
      if (!named) continue
      const isRepeated = new Set(named.map(({ text }) => text)).size < named.length
      if (january === 'month' && isRepeated) continue
      return named.flatMap(({ tick, text, ends }) => {
        const next = ends[ends.indexOf(tick) + 1] ?? Number.POSITIVE_INFINITY
        const first = stops.findIndex(({ time }) => time !== null && time >= tick)
        const last = stops
          .map(({ time }) => time !== null && time < next)
          .lastIndexOf(true)
        if (first < 0 || last < first) return []
        const place = scale.place(tick)
        return [{ key: String(tick), text, place, rows: { first, last } }]
      })
    }
  }
  return []
}

/** The unit a calendar step counts in: the finest boundary among its ticks. `finer` are the steps below it, the coarsest first. */
function stepUnit(
  ticks: readonly number[],
  finer: readonly (readonly number[])[],
  scale: TimeScale,
): TimeUnit {
  const units = ticks.map((tick) => UNITS.indexOf(scale.boundaryAt(tick)))
  const unit = UNITS[Math.min(...units)] ?? 'year'
  if (unit !== 'year' || ticks.length > 1) return unit
  // A January alone can't say whether its step is a year or a quarter; a step below it can.
  const below = finer.find((set) => set.length > 1)
  return below?.every((tick) => scale.boundaryAt(tick) === 'year') ? 'year' : 'month'
}

/**
 * A tick as a name that says no more than a press on it shows. An axis
 * writes only what changed at a tick, so its January reads "2026" and the
 * first of a month "Nov"; under a strip those read "Jan 2026" and "1 Nov".
 */
function stepLabel(
  tick: number,
  unit: TimeUnit,
  scale: TimeScale,
  locale: Intl.LocalesArgument,
): string {
  const { timeZone } = scale
  const boundary = scale.boundaryAt(tick)
  if (boundary === unit) return timeTickLabel(tick, locale, timeZone, unit)
  if (unit === 'month') {
    return formatInstant(tick, locale, { month: 'short', year: 'numeric' }, timeZone)
  }
  if (unit === 'day') return timeTickLabel(tick, locale, timeZone, 'day')
  return formatInstant(
    tick,
    locale,
    { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' },
    timeZone,
  )
}

/** The names under a strip of categories: as many of the rows', evenly apart, as `width` px has room for, each naming the rows up to the next. */
function categoryNames(
  stops: readonly RangeStop[],
  bands: readonly Band[],
  width: number,
  textWidth: (text: string) => number,
): StripName[] {
  if (stops.length === 0 || width <= 0) return []
  const widest = Math.max(...stops.map(({ name }) => textWidth(name))) + NAME_GAP_PX
  const step = Math.max(1, Math.ceil((widest * stops.length) / width))
  return stops.flatMap(({ name }, at) =>
    at % step === 0
      ? [
          {
            key: name,
            text: name,
            place: bandCentre(bands[at]!),
            rows: { first: at, last: Math.min(stops.length, at + step) - 1 },
          },
        ]
      : [],
  )
}

/** The least room between a date and what is beside it, in px. */
const DATE_GAP_PX = 6

/** What a date's box takes past its text on either side, and the grip of two that joined with its gap, in px. */
const DATE_PADDING_PX = 6
const DATE_GRIP_PX = 16

/** A date under the window: at either end, or the two joined. */
type StripDate = 'start' | 'end' | 'joined'

/**
 * The dates under the window, and the boxes of those that show: one at each
 * end, or the two joined where they would meet, without the time of day on a
 * strip too short for it. A box is in px from the reading start, and its
 * text, not its padding, is kept inside the strip.
 */
function datesOf(
  { first, last }: RowSpan,
  edges: RowEdges,
  width: number,
  wordsOf: (rows: RowSpan, short?: boolean) => string,
  textWidth: (text: string) => number,
): { texts: Record<StripDate, string>; boxes: Partial<Record<StripDate, Span>> } {
  const from = edges.starts[first] ?? 0
  const to = edges.ends[last] ?? 1
  const start = wordsOf({ first, last: first })
  const end = wordsOf({ first: last, last })
  const boxOf = (length: number, place: number): Span => {
    const [low, high] = labelBox(place, length, width)
    return [low - DATE_PADDING_PX, high + DATE_PADDING_PX]
  }
  const joinedLength = (text: string) => textWidth(text) + DATE_GRIP_PX
  const whole = wordsOf({ first, last })
  const joined = joinedLength(whole) > width ? wordsOf({ first, last }, true) : whole
  const texts = { start, end, joined }
  const apart = {
    start: boxOf(textWidth(start), from),
    end: boxOf(textWidth(end), to),
  }
  return labelsMeet(apart.start, apart.end, DATE_GAP_PX)
    ? { texts, boxes: { joined: boxOf(joinedLength(joined), (from + to) / 2) } }
    : { texts, boxes: apart }
}

export {
  categoryNames,
  DATE_GAP_PX,
  datesOf,
  highestOf,
  meanSpan,
  stretched,
  type StripBar,
  type StripBin,
  stripBars,
  stripBins,
  type StripDate,
  type StripName,
  stripPoints,
  timeNames,
}
