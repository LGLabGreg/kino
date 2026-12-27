'use client'

import {
  IconTile,
  iconTileCornerClassName,
  iconTileInkClassName,
} from '@/registry/components/kino/icon-tile'
import {
  Item,
  ItemContent,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from '@/registry/components/kino/item'
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from '@/registry/components/kino/popover'
import { IconPlaceholder } from '@/registry/icons/icon-placeholder'
import {
  axisSlide,
  localeTag,
  plotOffset,
  slideLine,
  tickMove,
  timeAxis,
  useChartActive,
  useDeclared,
} from '@/registry/lib/chart-base'
import {
  cartesianSignature,
  type ChartPartDeclaration,
  useCartesian,
} from '@/registry/lib/chart-cartesian'
import { ChartLiveLayer } from '@/registry/lib/chart-live-clock'
import { type NoteAxis, noteDate, type PlacedNote } from '@/registry/lib/chart-notes'
import {
  centreOf,
  groupPins,
  type Pin,
  pinAside,
  type PinPlot,
  pinSpan,
  type PinSpan,
  titledPins,
} from '@/registry/lib/chart-pins'
import { showsPlace } from '@/registry/lib/chart-range'
import {
  ChartRangeLayer,
  pinnedAt,
  pinnedClassName,
} from '@/registry/lib/chart-range-layer'
import { plotLayerClassName, useChartMoves, useLeaving } from '@/registry/lib/chart-root'
import { useSize } from '@/registry/lib/element-size'
import { numberFormatter } from '@/registry/lib/number-format'
import {
  Toolbar as ToolbarPrimitive,
  ToolbarButton as ToolbarButtonPrimitive,
} from '@ui-sdk/react/toolbar'
import {
  type ComponentProps,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'

import { cn } from '@/lib/utils'

/*
 * What happened while a chart's numbers moved, such as a launch or an
 * outage: a row of pins over the plot, each at its date, which open what
 * they stand for. Pins that would touch are one, with a count. The same
 * events are the chart's notes, so its tooltip, its table and what is read
 * out name them at their stops.
 */

/** Something that happened at a date. Plain data, so it can come from a server. */
interface ChartEvent {
  /** Its day or its moment, whichever way the rows hold theirs or not. */
  at: string | number | Date
  /** The last day or moment of one that lasts, such as an outage. */
  end?: string | number | Date
  title: string
  /** A key of `kinds`. */
  kind: string
  description?: string
  link?: { href: string; label: string }
}

/** How each kind of event is named and shown. `destructive` is for what went wrong. */
type ChartEventKinds = Record<
  string,
  { label: string; icon: ReactNode; tone?: 'destructive' }
>

type ChartEventsProps = Omit<ComponentProps<'div'>, 'children'> & {
  events: readonly ChartEvent[]
  kinds: ChartEventKinds
}

/** An event on the axis. */
interface PlacedEvent extends PinSpan {
  key: string
  event: ChartEvent
  note: PlacedNote
}

/** Each event with a key of its own, the same on every render. */
function keyed(events: readonly ChartEvent[]) {
  const seen = new Map<string, number>()
  return events.map((event) => {
    const { at, kind, title } = event
    const base = `event:${kind} ${at instanceof Date ? at.getTime() : at} ${title}`
    const before = seen.get(base) ?? 0
    seen.set(base, before + 1)
    return { key: before === 0 ? base : `${base} ${before}`, event }
  })
}

/** A pin's own key is its first event's, so one that joins or splits slides there, keeping focus. */
const keyOf = (pin: Pin<PlacedEvent>) => pin.events[0]!.key

const fallbackIcon = (
  <IconPlaceholder
    lucide='FlagIcon'
    tabler='IconFlag'
    hugeicons='Flag01Icon'
    phosphor='FlagIcon'
    remixicon='RiFlagLine'
    aria-hidden
  />
)

/** How the kind `key` is shown: one `kinds` doesn't hold is a flag with no name of its own. */
function kindOf(kinds: ChartEventKinds, key: string): ChartEventKinds[string] {
  return Object.hasOwn(kinds, key) ? kinds[key]! : { label: '', icon: fallbackIcon }
}

/** The kinds a joined pin shows, what went wrong first, up to three. */
function kindsShown(events: readonly PlacedEvent[], kinds: ChartEventKinds): string[] {
  const wrong = (key: string) => Number(kindOf(kinds, key).tone === 'destructive')
  return [...new Set(events.map(({ event }) => event.kind))]
    .toSorted((a, b) => wrong(b) - wrong(a))
    .slice(0, 3)
}

/** The pin's side before it is measured, and the room its parts take, in px, as a wide Icon tile and its own classes give them. */
const PIN = { side: 24, padding: 7, icon: 14, gap: 5, titleGap: 6, titleEnd: 6 }

/** The stretch `pins` take together, as one note's. */
function spanOf(
  events: readonly PlacedEvent[],
): Pick<PlacedNote, 'start' | 'end' | 'timed'> {
  const start = Math.min(...events.map(({ note }) => note.start))
  const end = Math.max(...events.map(({ note }) => note.end ?? note.start))
  return {
    start,
    end: end === start ? null : end,
    timed: events.some(({ note }) => note.timed),
  }
}

/** The pins that matter now: the one open, under the pointer and with the keyboard's focus. */
interface HeldPins {
  open: string | null
  hovered: string | null
  focused: string | null
}

const NONE_HELD: HeldPins = { open: null, hovered: null, focused: null }

/**
 * A row of pins over the plot, one for each event at its date, written
 * inside a Line, Area, upright Bar, Composed, Stream or Candle chart whose
 * x is times. Each opens on hover, a press or Enter.
 */
function ChartEvents(props: ChartEventsProps) {
  const { events, kinds, className, ...rest } = props
  useDeclared('ChartEvents', ChartEvents.declare(props), cartesianSignature)
  const chart = useCartesian()
  const { frame, notes, status, direction, plotSize, textWidth, messages, label } = chart
  const locale = localeTag(chart.locale)
  const { live, range, view } = frame
  const lane = useRef<HTMLDivElement>(null)
  const side = useSize(lane).height || PIN.side
  const [held, setHeld] = useState(NONE_HELD)
  const [row, setRow] = useState<string | null>(null)
  const [beyond, setBeyond] = useState({ before: 0, after: 0 })
  const x = timeAxis({ frame })
  if (!x || chart.orientation !== 'vertical') {
    throw new Error(
      '`ChartEvents` goes on a chart whose x is times: give it `indexType="time"`, and stand its bars upright.',
    )
  }
  const { axis } = notes
  const placed = new Map(notes.placed.map((note) => [note.key, note]))
  // Where a live plot's layer has moved to, its pins past the ends included.
  const along = live ? live.offset() : 0
  const shown = live ? { start: along, end: along + 1 } : view
  const plot: PinPlot = { width: plotSize.width, view: shown, held: !live }
  const onAxis = keyed(events).flatMap(({ key, event }): PlacedEvent[] => {
    const note = placed.get(key)
    const span = note && axis ? pinSpan(note, axis, x.scale) : null
    if (!note || !span) return []
    const isFar = live && (span.end < along - 1 || span.start > along + 2)
    return isFar ? [] : [{ ...span, key, event, note }]
  })
  const count = numberFormatter(locale)
  const widthOf = (group: readonly PlacedEvent[]) => {
    if (group.length < 2) return side
    const icons = kindsShown(group, kinds).length
    const inside = icons * (PIN.icon + PIN.gap) + textWidth(count.format(group.length))
    return Math.max(side, PIN.padding * 2 + inside)
  }
  // While a drag holds the range, the pins stay grouped as they were, and slide with the plot.
  const pins = groupPins(onAxis, widthOf, {
    ...plot,
    view: range ? range.settled : shown,
  })
  const titled = titledPins(pins, {
    ...plot,
    widthOf,
    titleOf: ({ event }) => PIN.titleGap + textWidth(event.title) + PIN.titleEnd,
  })
  const isReady = status === 'ready' && axis !== null
  // A pin that has joined another or gone, as all do while the chart loads, lets go of what it
  // held, and one that has left the plot of the pointer, which no longer has a button to leave.
  const isHere = ({ key, by }: { key: string; by: keyof HeldPins }) =>
    isReady &&
    pins.some(
      (pin) =>
        keyOf(pin) === key && (by !== 'hovered' || showsPlace(centreOf(pin), shown)),
    )
  const kept = (by: keyof HeldPins) => {
    const key = held[by]
    return key !== null && isHere({ key, by }) ? key : null
  }
  const now: HeldPins = {
    open: kept('open'),
    hovered: kept('hovered'),
    focused: kept('focused'),
  }
  if (
    now.open !== held.open ||
    now.hovered !== held.hovered ||
    now.focused !== held.focused
  ) {
    setHeld(now)
  }
  const set = (part: keyof HeldPins, key: string, on: boolean) =>
    setHeld((was) => {
      const next = on ? key : was[part] === key ? null : was[part]
      return next === was[part] ? was : { ...was, [part]: next }
    })
  const open = (key: string, on: boolean) => {
    const box = lane.current?.getBoundingClientRect()
    if (on && box) {
      const left = box.left
      const right = document.documentElement.clientWidth - box.right
      setBeyond(
        direction === 'rtl'
          ? { before: right, after: left }
          : { before: left, after: right },
      )
    }
    setRow(null)
    set('open', key, on)
  }
  const litKey = now.open ?? now.hovered ?? now.focused
  const lit = pins.find((pin) => keyOf(pin) === litKey)
  // In an open list, the row under the pointer or with focus marks its own dates alone.
  const own = lit?.events.filter(({ key }) => key === row) ?? []
  const marked = own.length > 0 ? own : lit?.events
  // A pin that has joined another fades on its way to where its event now stands.
  const leaving = useLeaving(useChartMoves(), pins, keyOf, { fades: true }).map((pin) => {
    const { start, end } = onAxis.find(({ key }) => key === keyOf(pin)) ?? pin
    return { ...pin, start, end }
  })
  const drawn = [
    ...pins.map((pin, at) => ({ pin, titled: titled[at] === true, isLeaving: false })),
    ...leaving.map((pin) => ({ pin, titled: false, isLeaving: true })),
  ].toSorted((a, b) => centreOf(a.pin) - centreOf(b.pin))
  const isReached = ({ pin, isLeaving }: (typeof drawn)[number]) =>
    !isLeaving &&
    (keyOf(pin) === now.open ||
      keyOf(pin) === now.focused ||
      showsPlace(centreOf(pin), shown))
  return (
    <>
      {marked && <EventMarks events={marked} />}
      {live && lit && <LiveHeld hold={live.hold} />}
      <div
        data-chart-events=''
        className={cn(
          'relative h-(--chart-lane-room) min-w-0 [grid-area:lane] [container-type:inline-size]',
          className,
        )}
        {...rest}
      >
        <div ref={lane} className='absolute inset-x-0 top-0.5 h-(--control-height-xs)'>
          {isReady && pins.length > 0 && (
            <ToolbarPrimitive
              aria-label={messages.eventsOf(label)}
              // With no pin in view it holds no button.
              aria-hidden={drawn.some(isReached) ? undefined : true}
              className='absolute inset-0'
            >
              <FocusKept />
              <ChartLiveLayer live={live} direction={direction} fade='ends'>
                <ChartRangeLayer
                  frame={{ range, view }}
                  direction={direction}
                  reach='room'
                  pins
                >
                  {drawn.map((each) => {
                    const { pin, titled, isLeaving } = each
                    const key = keyOf(pin)
                    const reached = isReached(each)
                    return (
                      <PinPlace
                        key={key}
                        pin={pin}
                        // Past a range's end it would stand cut in two, over the pins in view.
                        leaving={isLeaving || (range !== null && !reached)}
                      >
                        {(place) => (
                          <EventPin
                            pin={pin}
                            kinds={kinds}
                            axis={axis}
                            locale={locale}
                            titled={titled}
                            lit={pin === lit}
                            open={key === now.open}
                            reached={reached}
                            anchor={place}
                            aside={pinAside(pin, widthOf(pin.events), plot, beyond)}
                            onHold={(part, on) =>
                              part === 'open' ? open(key, on) : set(part, key, on)
                            }
                            onRow={setRow}
                          />
                        )}
                      </PinPlace>
                    )
                  })}
                </ChartRangeLayer>
              </ChartLiveLayer>
            </ToolbarPrimitive>
          )}
        </div>
      </div>
    </>
  )
}

ChartEvents.declare = ({ events, kinds }: ChartEventsProps): ChartPartDeclaration => ({
  notes: keyed(events).map(({ key, event }) => ({
    key,
    at: event.at,
    end: event.end,
    text: event.title,
    icon: kindOf(kinds, event.kind).icon,
  })),
})

/** Holds a live plot still while a pin over it is lit, so what it opens stays at its date. */
function LiveHeld({ hold }: { hold: (holder: 'pin', held: boolean) => void }) {
  useLayoutEffect(() => {
    hold('pin', true)
    return () => hold('pin', false)
  }, [hold])
  return null
}

/** Hands the keyboard's focus on a pin to the plot as the pins go, such as when the chart loads again, rather than lose it. */
function FocusKept() {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const row = ref.current?.parentElement
    const plot = row?.closest('figure')?.querySelector<HTMLElement>('[data-chart-plot]')
    return () => {
      if (row?.contains(document.activeElement)) plot?.focus({ preventScroll: true })
    }
  }, [])
  return <span ref={ref} hidden />
}

/** Puts a pin at its date, held inside the plot, and hands it the box it stands in. */
function PinPlace({
  pin,
  leaving,
  children,
}: {
  pin: Pin<PlacedEvent>
  leaving: boolean
  children: (place: HTMLElement | null) => ReactNode
}) {
  const { frame, direction } = useCartesian()
  const { live, range, view, across } = frame
  const [box, setBox] = useState<HTMLSpanElement | null>(null)
  const place = centreOf(pin)
  const at = direction === 'rtl' ? 1 - place : place
  const pinned = range && pinnedAt(place, view, direction)
  return (
    <span
      data-leaving={leaving ? '' : undefined}
      className={cn(
        tickMove,
        'pointer-events-none',
        range ? 'absolute inset-0' : slideLine.x,
        live &&
          'group-data-mounted/chart:transition-opacity duration-(--motion-layout-duration) ease-(--motion-layout-fade-easing)',
      )}
      style={axisSlide('x', place, place, direction, across)}
    >
      <span
        ref={setBox}
        data-pin={pinned?.['data-pin']}
        className={cn(
          'absolute top-0 left-0 flex',
          // A title runs on past the box, so its pin is what stands at the date.
          pin.events.length === 1 ? 'w-(--control-height-xs)' : 'w-max',
          range
            ? pinnedClassName
            : 'transition-none group-data-mounted/chart:transition-[translate] duration-(--motion-layout-duration) ease-(--motion-layout-easing) motion-reduce:group-data-mounted/chart:transition-none',
        )}
        style={
          pinned?.style ?? {
            translate: live
              ? '-50% 0'
              : `clamp(${-at * 100}cqw, -50%, ${(1 - at) * 100}cqw - 100%) 0`,
          }
        }
      >
        {children(box)}
      </span>
    </span>
  )
}

const pinClassName = cn(
  'pointer-events-auto flex h-(--control-height-xs) w-max shrink-0 items-center text-xs font-medium whitespace-nowrap select-none [&_svg]:pointer-events-none [&_svg]:size-3.5 [&_svg]:shrink-0',
  'focus-visible:outline-hidden',
  // The ring takes the corner of the tile inside it.
  '[--icon-tile-size:var(--control-height-xs)]',
  iconTileCornerClassName,
)

/** A pin's focus ring: around it, or inside it, over its tile, along a range, whose layer cuts at the plot's side a pin is held against. */
const pinRingClassName = {
  around: 'focus-visible:ring-ring/50 focus-visible:ring-3',
  inside:
    'relative after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] focus-visible:after:ring-3 focus-visible:after:ring-ring/50 focus-visible:after:ring-inset',
}

/** A pin, a button while its date is on the plot, and what it opens. */
function EventPin({
  pin,
  kinds,
  axis,
  locale,
  titled,
  lit,
  open,
  reached,
  anchor,
  aside,
  onHold,
  onRow,
}: {
  pin: Pin<PlacedEvent>
  kinds: ChartEventKinds
  axis: NoteAxis
  locale: string | undefined
  titled: boolean
  /** Its line or shade shows on the plot. */
  lit: boolean
  open: boolean
  reached: boolean
  anchor: HTMLElement | null
  aside: ReturnType<typeof pinAside>
  onHold: (part: keyof HeldPins, on: boolean) => void
  /** The event of the list's row under the pointer or with focus, by its key. */
  onRow: (key: string | null) => void
}) {
  const { messages, current, browsed, frame } = useCartesian()
  const { active } = useChartActive()
  const { events } = pin
  // The focus counts every stop, and a note's stops only those the tooltip reaches.
  const stop = active === null ? undefined : current[active]
  const at = stop ? browsed.findIndex(({ key }) => key === stop.key) : -1
  const isBrowsed =
    at !== -1 &&
    events.some(
      ({ note: { stops } }) => stops !== null && stops[0] <= at && at <= stops[1],
    )
  const face = (
    <PinFace
      events={events}
      kinds={kinds}
      locale={locale}
      titled={titled}
      lit={lit || isBrowsed}
    />
  )
  if (!reached) {
    return (
      <span aria-hidden className={cn(pinClassName, 'pointer-events-none')}>
        {face}
      </span>
    )
  }
  const [first] = events
  const date = noteDate(spanOf(events), { axis, locale, join: messages.rangeRows })
  const what =
    events.length === 1 && first
      ? `${kindOf(kinds, first.event.kind).label} ${first.event.title}`.trim()
      : messages.eventCount(events.length)
  const dateOf = (group: readonly PlacedEvent[]) =>
    noteDate(spanOf(group), { axis, locale, month: 'short' })
  return (
    <Popover
      openOnHover
      presentation='auto'
      open={open}
      onOpenChange={(next) => onHold('open', next)}
    >
      <PopoverTrigger
        render={<ToolbarButtonPrimitive />}
        aria-label={`${what}, ${date}`}
        data-chart-event-pin=''
        className={cn(pinClassName, pinRingClassName[frame.range ? 'inside' : 'around'])}
        onPointerEnter={(event) =>
          event.pointerType === 'mouse' && onHold('hovered', true)
        }
        onPointerLeave={() => onHold('hovered', false)}
        onFocus={(event) =>
          event.currentTarget.matches(':focus-visible') && onHold('focused', true)
        }
        onBlur={() => onHold('focused', false)}
      >
        {face}
      </PopoverTrigger>
      {events.length === 1 && first ? (
        <PopoverContent anchor={anchor} {...aside}>
          <EventCard event={first.event} date={dateOf(events)} />
        </PopoverContent>
      ) : (
        <PopoverContent
          anchor={anchor}
          {...aside}
          layout='list'
          className='[--popover-width:--spacing(80)]'
        >
          <div className='flex items-baseline justify-between gap-3 px-(--surface-padding) py-1.5'>
            <PopoverTitle>{messages.eventCount(events.length)}</PopoverTitle>
            <EventDate>{dateOf(events)}</EventDate>
          </div>
          <ItemGroup>
            {events.map((entry) => (
              <EventRow
                key={entry.key}
                event={entry.event}
                kinds={kinds}
                date={dateOf([entry])}
                onLit={(on) => onRow(on ? entry.key : null)}
              />
            ))}
          </ItemGroup>
        </PopoverContent>
      )}
    </Popover>
  )
}

/** What a pin looks like: its kind's icon, with its title where there is room, or the kinds it joins and how many. */
function PinFace({
  events,
  kinds,
  locale,
  titled,
  lit,
}: {
  events: readonly PlacedEvent[]
  kinds: ChartEventKinds
  locale: string | undefined
  titled: boolean
  lit: boolean
}) {
  const [first] = events
  if (events.length === 1 && first) {
    const { icon, tone } = kindOf(kinds, first.event.kind)
    return (
      <>
        <IconTile size='xs' tone={lit ? 'neutral' : tone} weight={lit ? 'solid' : 'soft'}>
          {icon}
        </IconTile>
        {titled && (
          <span className='ps-1.5 pe-1.5 transition-opacity duration-(--motion-enter-duration) ease-(--motion-enter-fade-easing) group-data-mounted/chart:starting:opacity-0'>
            {first.event.title}
          </span>
        )}
      </>
    )
  }
  return (
    <IconTile size='xs' shape='wide' weight={lit ? 'solid' : 'soft'}>
      {kindsShown(events, kinds).map((key) => {
        const { icon, tone } = kindOf(kinds, key)
        return (
          <span
            key={key}
            className={cn(
              'flex',
              tone === 'destructive' &&
                !lit &&
                cn('[--icon-tile-color:var(--destructive)]', iconTileInkClassName),
            )}
          >
            {icon}
          </span>
        )
      })}
      <bdi>{numberFormatter(locale).format(events.length)}</bdi>
    </IconTile>
  )
}

function EventDate({ className, ...props }: ComponentProps<'span'>) {
  return (
    <span
      dir='auto'
      className={cn('text-muted-foreground shrink-0 text-xs tabular-nums', className)}
      {...props}
    />
  )
}

function LinkArrow() {
  return (
    <IconPlaceholder
      lucide='ArrowUpRightIcon'
      tabler='IconArrowUpRight'
      hugeicons='ArrowUpRight01Icon'
      phosphor='ArrowUpRightIcon'
      remixicon='RiArrowRightUpLine'
      aria-hidden
      className='size-4 shrink-0 opacity-60 [scale:var(--dir)_1]'
    />
  )
}

/** One event whole. */
function EventCard({
  event: { title, description, link },
  date,
}: {
  event: ChartEvent
  date: string
}) {
  return (
    <>
      <div className='flex flex-col gap-1'>
        <div className='flex items-baseline justify-between gap-3'>
          <PopoverTitle className='min-w-0 wrap-anywhere'>{title}</PopoverTitle>
          <EventDate>{date}</EventDate>
        </div>
        {description && <PopoverDescription>{description}</PopoverDescription>}
      </div>
      {link && (
        <a
          href={link.href}
          className='focus-visible:ring-ring/50 flex min-h-6 w-fit items-center gap-1 rounded-(--control-radius-xs) text-sm/5 font-medium underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:outline-hidden'
        >
          {link.label}
          <LinkArrow />
        </a>
      )}
    </>
  )
}

/** One event of several, a link where it has one. */
function EventRow({
  event: { title, kind, link },
  kinds,
  date,
  onLit,
}: {
  event: ChartEvent
  kinds: ChartEventKinds
  date: string
  onLit: (on: boolean) => void
}) {
  const { icon, tone } = kindOf(kinds, kind)
  return (
    <Item
      size='sm'
      // oxlint-disable-next-line jsx-a11y/control-has-associated-label, jsx-a11y/anchor-has-content -- the row's words go inside it
      render={link ? <a href={link.href} /> : undefined}
      onPointerEnter={() => onLit(true)}
      onPointerLeave={() => onLit(false)}
      onFocus={(event) => onLit(event.currentTarget.matches(':focus-visible'))}
      onBlur={() => onLit(false)}
    >
      <ItemMedia>
        <IconTile size='xs' tone={tone}>
          {icon}
        </IconTile>
      </ItemMedia>
      <ItemContent>
        <ItemTitle>
          {title}
          {link && <LinkArrow />}
        </ItemTitle>
      </ItemContent>
      <EventDate>{date}</EventDate>
    </Item>
  )
}

/** The dates of the events that are lit, marked down the plot: a line, or a shade over the days of one that lasts. */
function EventMarks({ events }: { events: readonly PlacedEvent[] }) {
  const { frame, direction } = useCartesian()
  const { live, range, view, across } = frame
  const isRtl = direction === 'rtl'
  // Its edges as the plot's own places from the left. Events on one date share a mark.
  const marks = new Map(
    events.map(({ start, end }) => {
      const from = plotOffset(isRtl ? 1 - end : start, across)
      const to = plotOffset(isRtl ? 1 - start : end, across)
      return [`${start} ${end}`, { lasts: end > start, from, to }]
    }),
  )
  const all = [...marks]
  const layer = (className: string, reach: 'plot' | 'room', children: ReactNode) => (
    <div
      aria-hidden
      className={cn(plotLayerClassName, '[grid-area:lane/plot/plot/plot]', className)}
    >
      <ChartLiveLayer live={live} direction={direction} reach='label' fade='ends'>
        <ChartRangeLayer frame={{ range, view }} direction={direction} reach={reach}>
          {children}
        </ChartRangeLayer>
      </ChartLiveLayer>
    </div>
  )
  // From the pin's own bottom, over whatever stands between the lane and the plot.
  const markClassName =
    'absolute top-[calc(var(--control-height-xs)+2px)] bottom-0 transition-opacity duration-(--motion-enter-duration) ease-(--motion-enter-fade-easing) starting:opacity-0'
  return (
    <>
      {layer(
        'z-1',
        'plot',
        all.map(([key, { lasts, from, to }]) =>
          lasts ? (
            <div
              key={key}
              data-chart-event-shade=''
              className={cn(
                markClassName,
                'bg-foreground/5 dark:bg-foreground/8 min-w-px forced-colors:border-x forced-colors:border-dashed forced-colors:border-[CanvasText] forced-colors:bg-transparent!',
              )}
              style={{ left: from, width: `calc(${to} - ${from})` }}
            />
          ) : null,
        ),
      )}
      {layer(
        'z-15',
        'room',
        all.map(([key, { lasts, from }]) =>
          lasts ? null : (
            <div
              key={key}
              data-chart-event-line=''
              className={cn(
                markClassName,
                'border-foreground/60 border-l border-dashed forced-colors:border-[CanvasText]',
              )}
              style={{ left: from }}
            />
          ),
        ),
      )}
    </>
  )
}

export { type ChartEvent, type ChartEventKinds, ChartEvents }
