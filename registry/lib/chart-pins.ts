import { labelBox, labelsMeet, type Span } from '@/registry/lib/chart-math'
import type { NoteAxis, PlacedNote } from '@/registry/lib/chart-notes'
import { placeInView, showsPlace, type ViewSpan } from '@/registry/lib/chart-range'
import type { TimeScale } from '@/registry/lib/chart-scale'
import { unitLength } from '@/registry/lib/dates'

/*
 * Where the pins over a chart's plot stand: each event on the axis, the
 * pins too close to stand apart joined into one, and the titles that fit
 * beside those that stand alone. Every place is a fraction of the whole
 * axis from its reading start.
 */

/** The stretch of the axis an event takes: its start and end the same for one that doesn't last. */
interface PinSpan {
  start: number
  end: number
}

/** A pin: the events it stands for, earliest first, and the stretch they take together. */
interface Pin<T extends PinSpan> extends PinSpan {
  events: readonly T[]
}

/** The plot pins stand over. */
interface PinPlot {
  /** Its width in px. */
  width: number
  /** The stretch of the axis it shows. */
  view: ViewSpan
  /** Whether a pin near an edge is held inside the plot, rather than going past it as on a chart that scrolls. */
  held: boolean
}

/** The least room between two pins, and between a title and the next pin, in px. */
const PIN_GAP = 4

const DAY = unitLength('day')

const centreOf = ({ start, end }: PinSpan) => (start + end) / 2

/**
 * Where a note's event stands on `scale`, or null for one the axis doesn't
 * reach. Over bars it stands on the bars it belongs to, as a launch in
 * December does on December's, and on an axis of rows on its rows. Along
 * points a day or more apart, one that lasts takes the whole of its days,
 * each a day wide around its point.
 */
function pinSpan(
  { start, end, stops }: Pick<PlacedNote, 'start' | 'end' | 'stops'>,
  { times, gap }: Pick<NoteAxis, 'times' | 'gap'>,
  scale: Pick<TimeScale, 'domain' | 'place' | 'bandOf' | 'window' | 'rows'>,
): PinSpan | null {
  const first = stops && times[stops[0]]
  const last = stops && times[stops[1]]
  if (typeof first === 'number' && typeof last === 'number') {
    const from = scale.bandOf(first)
    const to = scale.bandOf(last)
    if (from.size > 0 || scale.rows) {
      if (end !== null) return { start: from.start, end: to.start + to.size }
      const centre = from.start + from.size / 2
      return { start: centre, end: centre }
    }
  } else if (scale.rows) return null
  const [low, high] = scale.domain
  const until = end ?? start
  // A window's rows run on past its ends, and so do its pins.
  if (scale.window === null && stops === null && (until < low || start > high))
    return null
  const around = end !== null && !scale.rows && (gap === null || gap >= DAY) ? DAY / 2 : 0
  return { start: scale.place(start - around), end: scale.place(until + around) }
}

/** The px a pin `width` px wide takes on the plot, from its reading start. One out of view is held by neither edge. */
function pinBox(
  pin: PinSpan,
  width: number,
  { width: length, view, held }: PinPlot,
): Span {
  const centre = centreOf(pin)
  const place = placeInView(centre, view)
  if (held && showsPlace(centre, view)) return labelBox(place, width, length)
  return [place * length - width / 2, place * length + width / 2]
}

/** Pins in order, any two that come within `PIN_GAP` px joined into one, which may then reach the one before. */
function joined<T extends PinSpan>(
  events: readonly T[],
  widthOf: (events: readonly T[]) => number,
  plot: PinPlot,
): Pin<T>[] {
  const boxOf = (pin: Pin<T>) => pinBox(pin, widthOf(pin.events), plot)
  const pins: Pin<T>[] = []
  for (const event of events) {
    let pin: Pin<T> = { start: event.start, end: event.end, events: [event] }
    for (let before = pins.at(-1); before; before = pins.at(-1)) {
      // One that lasts may stand past an event inside it, so order alone doesn't say they are apart.
      if (!labelsMeet(boxOf(before), boxOf(pin), PIN_GAP)) break
      pins.pop()
      pin = {
        start: Math.min(before.start, pin.start),
        end: Math.max(before.end, pin.end),
        events: [...before.events, ...pin.events].toSorted((a, b) => a.start - b.start),
      }
    }
    pins.push(pin)
  }
  return pins
}

/**
 * The pins of `events` over `plot`, in order along it: those that would come
 * within 4px of each other are one. On a chart that shows a range, what is in
 * view never joins what isn't, so a pin's count is of what the plot shows.
 * `widthOf` is how wide a pin of those events is, in px. None before the
 * plot has a width.
 */
function groupPins<T extends PinSpan>(
  events: readonly T[],
  widthOf: (events: readonly T[]) => number,
  plot: PinPlot,
): Pin<T>[] {
  if (plot.width <= 0) return []
  const inOrder = events.toSorted((a, b) => centreOf(a) - centreOf(b))
  if (!plot.held) return joined(inOrder, widthOf, plot)
  const { start } = plot.view
  const shown = inOrder.filter((event) => showsPlace(centreOf(event), plot.view))
  const rest = inOrder.filter((event) => !shown.includes(event))
  const before = rest.filter((event) => centreOf(event) < start)
  const after = rest.filter((event) => centreOf(event) >= start)
  return [before, shown, after].flatMap((part) => joined(part, widthOf, plot))
}

/**
 * Which of `pins`, in order, have their title beside them: a lone one, where
 * the whole title ends before the next pin and, on a plot that holds its
 * pins, before the plot does. `titleOf` is a title's length in px, its
 * padding included.
 */
function titledPins<T extends PinSpan>(
  pins: readonly Pin<T>[],
  {
    widthOf,
    titleOf,
    ...plot
  }: PinPlot & {
    widthOf: (events: readonly T[]) => number
    titleOf: (event: T) => number
  },
): boolean[] {
  const boxes = pins.map((pin) => pinBox(pin, widthOf(pin.events), plot))
  return pins.map(({ events }, at) => {
    const [event] = events
    if (!event || events.length > 1) return false
    const end = boxes[at]![1] + titleOf(event)
    const next = boxes[at + 1]
    return (!plot.held || end <= plot.width) && (!next || end + PIN_GAP <= next[0])
  })
}

/** How far what opens stands from its pin's marks on the plot, and the furthest it stands from the pin, in px. */
const ASIDE_GAP = 8
const ASIDE_MOST = 64
/** The room what opens needs on one side of its pin: the widest of them, and as far as it may stand from it. */
const ASIDE_ROOM = 320 + ASIDE_MOST

/**
 * Where what a pin opens stands, so it leaves the pin's line or shade on the
 * plot in sight: after it in the plot's first half and before it in the
 * second, which side of the pin it lines up with, and how many px in from
 * there. `beyond` is the screen's room before and after the plot, in px: where
 * that side has too little, the edge would push it back over the line, so it
 * takes the roomier one. A long stretch it covers in part rather than stand far
 * from its pin.
 */
function pinAside(
  pin: PinSpan,
  width: number,
  plot: PinPlot,
  beyond: { before: number; after: number },
): { align: 'start' | 'end'; alignOffset: number } {
  const [from, to] = pinBox(pin, width, plot)
  const px = (place: number) => placeInView(place, plot.view) * plot.width
  const centre = px(centreOf(pin))
  const before = centre + beyond.before
  const after = plot.width - centre + beyond.after
  const isFirstHalf = centre <= plot.width / 2
  const isTight = (isFirstHalf ? after : before) < ASIDE_ROOM
  const isEarly = isTight ? after >= before : isFirstHalf
  const reach = Math.max(width / 2, isEarly ? px(pin.end) - from : to - px(pin.start))
  return {
    align: isEarly ? 'start' : 'end',
    alignOffset: Math.min(reach + ASIDE_GAP, ASIDE_MOST),
  }
}

export {
  centreOf,
  groupPins,
  pinAside,
  type Pin,
  type PinPlot,
  pinSpan,
  type PinSpan,
  titledPins,
}
