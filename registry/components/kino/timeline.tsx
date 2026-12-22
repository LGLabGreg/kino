'use client'

import { IconTile, iconTileShapeClassName } from '@/registry/components/kino/icon-tile'
import { IconPlaceholder } from '@/registry/icons/icon-placeholder'
import { flowItemClassName, useFlow } from '@/registry/lib/flow'
import { markMounted, mergeRefs } from '@/registry/lib/refs'
import {
  type StepStatus,
  StepMark,
  stepLineClassName,
  stepLineFillClassName,
  stepStatusText,
  stepMarkerTransition,
  stepTileLook,
} from '@/registry/lib/step'
import { Swap } from '@/registry/lib/swap'
import { mirrorClassName } from '@/registry/lib/track'
import { mergeProps, type PartProps, renderElement } from '@ui-sdk/react/primitive'
import {
  TimelineConnector as TimelineConnectorPrimitive,
  TimelineDescription as TimelineDescriptionPrimitive,
  TimelineItem as TimelineItemPrimitive,
  TimelineMarker as TimelineMarkerPrimitive,
  Timeline as TimelinePrimitive,
  TimelineTime as TimelineTimePrimitive,
  TimelineTitle as TimelineTitlePrimitive,
} from '@ui-sdk/react/timeline'
import {
  Children,
  Fragment,
  type ComponentProps,
  createContext,
  type CSSProperties,
  isValidElement,
  type ReactElement,
  type ReactNode,
  use,
  useMemo,
  useState,
} from 'react'

import { cn } from '@/lib/utils'

/*
 * Events in order, each with a marker on a rail at the start edge and its
 * title, time and details beside it. A marker is an Icon tile with whatever it
 * holds, an icon or an avatar, or with no children a mark of the step's status. A line joins each marker to the next,
 * leaving a little room around both.
 *
 * `status` reads a timeline as steps, with the step lib's marks: a complete
 * step's tile takes a tick and the line out of it fills along its length on
 * `draw`; the current one turns solid once the line reaching it has filled;
 * an upcoming one is faint. A step that failed takes the destructive colour
 * and a cross in an octagon, and one skipped is faint with a dash, its title
 * struck through.
 *
 * When an event comes or goes, the others glide to their new places on
 * `layout` (`followFlow`) while the timeline follows its height: one that
 * arrives fades in on `enter` as its marker grows into place and its line
 * draws down to the next, and one that goes fades where it was on `exit`.
 * Nothing moves when the page loads.
 *
 * A `TimelineHeading` between events, such as a day's, heads the events
 * after it: the rail stops at it, the arrow keys pass it by, and it comes
 * and goes as an event does. A `TimelineChange` in an event's details says
 * one field went from one value to another.
 *
 * The `split` variant centres the rail, with what happened on one side and
 * an aside on the other (a date, a version, a quarter); in a box narrower
 * than 28rem it goes back to a rail at the start, the aside above the title.
 *
 * The `track` variant reads as where something is on its way, such as an
 * order: from 42rem the steps sit across a thick bar, each over its title,
 * and below that they run down the page on the same bar. A
 * `TimelineProgress` in it is a marker half way along the bar out of the
 * `current` step, or on the last step once that is current, with the bar
 * filled up to it; across, it carries a caption above it, and down, it is a
 * row of its own between the steps. The steps behind the marker read as
 * done, the current one included. Without one, the bar fills to the current
 * step. When the current step moves on, the bar
 * fills on to the marker's new place on `draw` while the marker travels with
 * it, and each step it passes changes as the bar reaches it.
 */

type TimelineStatus = StepStatus

/** The status of the event around it, which its title reads out. */
const StatusContext = createContext<TimelineStatus | undefined>(undefined)

/** A track's layout for its steps: how long each step's mark waits to light, by its index, where the marker is, and what it says. */
interface Track {
  waitOf: (index: number) => number
  /** The current step, which the marker follows, or -1 with no marker. */
  current: number
  onLast: boolean
  label: ReactNode
}

const TrackContext = createContext<Track | null>(null)

/** Which drawing of a track's marker a `TimelineProgress` is: the row down the page, or the caption and the marker on the bar across it. */
const ProgressPart = createContext<'row' | 'caption' | 'marker'>('row')

/** An event's place among the timeline's events, from 0, which a track reads, and whether it ends a run: a heading or nothing comes next, so no line goes out of it. */
const PlaceContext = createContext<{ index: number; ends: boolean; id?: string }>({
  index: -1,
  ends: false,
})

/**
 * Where a track's marker sits, in steps from the first: half way past the
 * current step `after`, on the last step when that is current, and -1 with
 * no current step.
 */
function trackAt(after: number, count: number): number {
  if (after < 0 || count < 1) return -1
  return after >= count - 1 ? count - 1 : after + 0.5
}

/** How far the `draw` spring has carried a track's bar when it is half way, as a share of the role's duration: it covers most of its way early and settles slowly. */
const TRACK_ARRIVAL = 0.2

/**
 * How long a track's step waits to change, as a share of the `draw` role's
 * duration, when the bar moves from `from` to `to` (in steps): until the bar
 * reaches it, or going back, leaves it. A step the bar doesn't pass waits for
 * nothing.
 */
function trackWait(step: number, from: number, to: number): number {
  const low = Math.min(from, to)
  const high = Math.max(from, to)
  if (from === to || step <= low || step > high) return 0
  return (Math.abs(step - from) / (high - low)) * 2 * TRACK_ARRIVAL
}

/** A track's custom properties: its steps' count, the half step its bar is clear of at each end, and the share of the bar filled. */
function trackStyle(at: number, count: number): CSSProperties {
  return {
    '--track-count': Math.max(1, count),
    '--track-start': 0.5 / Math.max(1, count),
    '--track-at': count > 1 ? Math.max(0, at) / (count - 1) : 0,
  } as CSSProperties
}

/** The children with the fragments among them opened, each with a key that holds across renders. */
function flatChildren(children: ReactNode, prefix = ''): [ReactNode, string][] {
  return Children.toArray(children).flatMap((child, index): [ReactNode, string][] => {
    const key = `${prefix}${isValidElement(child) && child.key !== null ? child.key : index}`
    return isValidElement<{ children?: ReactNode }>(child) && child.type === Fragment
      ? flatChildren(child.props.children, `${key}/`)
      : [[child, key]]
  })
}

/**
 * `className` is for the list itself, as `<ol>`'s; `containerClassName` for
 * the box around it, which follows the list's height as events come and go.
 * Name it with `aria-label` or `aria-labelledby`. It reads its events, its
 * headings and a track's `TimelineProgress` from its children, so they sit
 * straight inside it or in a fragment there. Headings go in the `default`
 * and `split` variants: a track's steps and a feed's articles have none.
 */
function Timeline({
  className,
  containerClassName,
  variant = 'default',
  ref,
  children,
  style,
  ...props
}: Omit<ComponentProps<typeof TimelinePrimitive>, 'className' | 'children' | 'style'> & {
  className?: string
  containerClassName?: string
  children?: ReactNode
  style?: CSSProperties
  /**
   * `split` puts each event's `TimelineAside` on the other side of a centred
   * rail, and `track` lays the steps across a bar, with a `TimelineProgress`
   * marker if it has one. Both fill their parent's width, so they don't sit
   * in a box that sizes to its content.
   */
  variant?: 'default' | 'split' | 'track'
}) {
  // An event or a heading put back while it still leaves turns back from
  // where it had got to, known by its key.
  const { frame, row } = useFlow<HTMLDivElement, HTMLDivElement>(
    '[data-slot=timeline-item], [data-slot=timeline-heading], [data-slot=timeline-progress]',
    'data-timeline-key',
  )
  const listRef = useMemo(() => mergeRefs(row, markMounted, ref), [row, ref])
  const track = variant === 'track'

  // A track counts its steps, and the marker's place among them, as it
  // renders, so it is drawn where it belongs from the first paint.
  let count = 0
  let current = -1
  let lastDone = -1
  let progress: ReactElement<TimelineProgressProps> | null = null
  const flat = flatChildren(children)
  // Every element that isn't a heading or a track's marker is an event, a
  // `TimelineItem` or a component that renders one. Whether each is the last
  // before a heading or the end: no line goes out of it.
  const isEvent = (child: ReactNode) =>
    isValidElement(child) &&
    child.type !== TimelineHeading &&
    child.type !== TimelineProgress
  const ends: boolean[] = []
  let runEnds = true
  for (let place = flat.length - 1; place >= 0; place--) {
    const child = flat[place]![0]
    ends[place] = runEnds
    if (isValidElement(child) && child.type === TimelineHeading) runEnds = true
    else if (isEvent(child)) runEnds = false
  }
  const items: ReactNode[] = []
  for (const [place, [child, key]] of flat.entries()) {
    if (isValidElement<TimelineProgressProps>(child) && child.type === TimelineProgress) {
      progress = child
      continue
    }
    if (isValidElement(child) && child.type === TimelineHeading && (track || props.feed))
      throw new Error('A Timeline heading goes in the default and split variants only')
    if (isValidElement(child) && child.type === TimelineHeading) {
      items.push(
        <PlaceContext key={key} value={{ index: -1, ends: false, id: key }}>
          {child}
        </PlaceContext>,
      )
      continue
    }
    if (!isEvent(child)) {
      items.push(<Fragment key={key}>{child}</Fragment>)
      continue
    }
    if (
      isValidElement<{ status?: TimelineStatus }>(child) &&
      child.type === TimelineItem
    ) {
      if (child.props.status === 'current') current = count
      if (child.props.status === 'complete') lastDone = count
    }
    items.push(
      <PlaceContext key={key} value={{ index: count, ends: ends[place]!, id: key }}>
        {child}
      </PlaceContext>,
    )
    count += 1
  }
  const marked = track && progress !== null && current >= 0
  // With no marker, the bar fills to the current step, or the last one done.
  const at = marked ? trackAt(current, count) : current >= 0 ? current : lastDone
  // Where the bar last moved from, so each step it passes changes as the bar reaches it.
  const [move, setMove] = useState({ from: at, to: at })
  if (move.to !== at) setMove({ from: move.to, to: at })
  const label = progress?.props.label
  const trackValue = useMemo<Track>(
    () => ({
      waitOf: (index) => trackWait(index, move.from, move.to),
      current: marked ? current : -1,
      onLast: at === count - 1,
      label,
    }),
    [move, marked, current, at, count, label],
  )
  // Down the page, the marker is a row placed after the current step by
  // `order`, so no step moves in the page when it moves on, which would cut
  // the step's own change short; the empty span, put in again each time it
  // moves, has the flow glide the row and the steps to their new places.
  // Across, it is drawn on the bar, which is the list's last child.
  const list = track
    ? [
        ...items,
        // On the last step there is no room between steps for it, so the
        // step's own mark says where things are, and it comes back as new.
        marked && at < count - 1 ? (
          <ProgressPart key='progress-row' value='row'>
            {progress}
          </ProgressPart>
        ) : null,
        <span key={`moved-${current}`} hidden />,
        <TrackBar key='track-bar' progress={marked ? progress : null} />,
      ]
    : items
  return (
    <div
      ref={frame}
      data-timeline-frame=''
      className={cn(
        // A focused event's ring reaches past the list's edge.
        'bg-inherit [overflow-clip-margin:0.25rem] overflow-clip transition-[height] duration-(--motion-layout-duration) ease-(--motion-layout-easing) motion-reduce:transition-none',
        // Split reads its own width, so it fills its parent's: in a flex
        // box, a container sized by its content would have none.
        (variant === 'split' || track) && '@container/timeline w-full',
        containerClassName,
      )}
    >
      <TimelinePrimitive
        ref={listRef}
        data-variant={variant}
        data-marked={marked ? '' : undefined}
        style={track ? { ...trackStyle(at, count), ...style } : style}
        className={cn(
          'group/timeline group/flow relative isolate flex flex-col gap-(--timeline-gap) bg-inherit [--timeline-gap:var(--surface-gap)] [--timeline-marker:var(--control-height-xs)]',
          // Across, each step takes an equal column, the marker's row above
          // them. Down, the marker's tile sets the rail's width.
          track &&
            '[--timeline-marker:var(--control-height)] @2xl/timeline:grid @2xl/timeline:grid-cols-[repeat(var(--track-count),minmax(0,1fr))] @2xl/timeline:gap-0',
          className,
        )}
        {...props}
      >
        <TrackContext value={track ? trackValue : null}>{list}</TrackContext>
      </TimelinePrimitive>
    </div>
  )
}

/**
 * One event. `status` makes it a step: `complete`, `current`, `upcoming`,
 * `error` or `skipped`, which its marker shows and a screen reader reads before its title
 * (`aria-current='step'` for the current one). Left out, it is an event that
 * happened.
 */
function TimelineItem({
  className,
  status,
  children,
  ...props
}: Omit<
  ComponentProps<typeof TimelineItemPrimitive>,
  'className' | 'children' | 'status'
> & {
  className?: string
  children?: ReactNode
  status?: TimelineStatus
}) {
  const track = use(TrackContext)
  const { index, ends, id } = use(PlaceContext)
  return (
    <TimelineItemPrimitive
      // ui-sdk knows the three steps of a process; an error and a skipped step are ours.
      status={
        status === 'complete' || status === 'current' || status === 'upcoming'
          ? status
          : undefined
      }
      data-status={status}
      data-ends={ends ? '' : undefined}
      data-timeline-key={id}
      style={
        track
          ? ({ '--stop-wait': track.waitOf(index), order: index * 2 } as CSSProperties)
          : undefined
      }
      className={cn(
        // ui-sdk makes the events one tab stop that the arrow keys move along.
        'rounded-(--control-radius-sm) focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-hidden',
        'group/timeline-item group/step relative grid grid-cols-[var(--timeline-marker)_minmax(0,1fr)] content-start gap-x-(--control-padding) bg-inherit @md/timeline:group-data-[variant=split]/timeline:grid-cols-[minmax(0,1fr)_var(--timeline-marker)_minmax(0,1fr)]',
        // It glides to a new place on `layout` (`followFlow`), fades in on
        // `enter` once the timeline has painted, and its copy fades on
        // `exit` (`flowItemClassName`).
        flowItemClassName,
        // A current step after another lights once the line reaching it looks
        // arrived, halfway through `draw` (the step lib's STEP_ARRIVAL).
        track
          ? // A step on a track lights as the bar reaches it.
            'motion-safe:[--step-wait:calc(var(--motion-draw-duration)*var(--stop-wait))]'
          : 'motion-safe:[[data-slot=timeline-item]~&[data-status=current]]:[--step-wait:calc(var(--motion-draw-duration)*0.5)]',
        // The last event, and the last before a heading, has no line out of it.
        '[--timeline-line:1] data-ends:[--timeline-line:0]',
        // Across, its mark sits over its title and time, centred in its column.
        track &&
          '@2xl/timeline:row-start-2 @2xl/timeline:flex @2xl/timeline:flex-col @2xl/timeline:items-center @2xl/timeline:gap-(--control-padding) @2xl/timeline:px-(--control-padding) @2xl/timeline:text-center',
        className,
      )}
      {...props}
    >
      <StatusContext value={status}>{children}</StatusContext>
      {/* The marker's caption is hidden from a screen reader, so the step it follows reads it. */}
      {track && track.current === index && track.label ? (
        <span className='sr-only'>{track.label}</span>
      ) : null}
      {track ? <TrackLine /> : <TimelineLine />}
    </TimelineItemPrimitive>
  )
}

/**
 * The line from an event's marker to the next one's, 4px clear of each. It
 * draws down on `draw` as an event arrives or one is added after it, and
 * fills the same way once its event is complete.
 */
function TimelineLine() {
  return (
    <TimelineConnectorPrimitive
      className={cn(
        stepLineClassName,
        'absolute start-[calc(var(--timeline-marker)/2-0.5px)] @md/timeline:group-data-[variant=split]/timeline:start-[calc(50%-0.5px)] top-[calc(var(--timeline-marker)+0.25rem)] -bottom-[calc(var(--timeline-gap)-0.25rem)] w-px origin-top scale-y-(--timeline-line) transition-[scale] duration-(--motion-draw-duration) ease-(--motion-draw-easing) motion-reduce:transition-none group-data-mounted/timeline:starting:scale-y-0',
      )}
    >
      <span
        className={cn(
          stepLineFillClassName,
          'origin-top scale-y-0 group-data-[status=complete]/timeline-item:scale-y-100',
        )}
      />
    </TimelineConnectorPrimitive>
  )
}

/** A track's bar, thick and rounded, under the step marks, which cut it with the colour of the page. */
const trackBarClassName =
  'bg-foreground/8 dark:bg-foreground/12 rounded-full forced-colors:bg-[GrayText]!'

/**
 * A track's bar from a step down to the next, below 42rem: from the middle of
 * its mark to the middle of the next, filled once the step is behind the
 * marker, or done when there is no marker. Across, the bar is `TrackBar`.
 */
function TrackLine() {
  return (
    <span
      aria-hidden
      className={cn(
        trackBarClassName,
        'absolute start-[calc(var(--timeline-marker)/2)] top-[calc(var(--timeline-marker)/2)] -bottom-[calc(var(--timeline-gap)+var(--timeline-marker)/2)] w-1.5 origin-top [translate:calc(var(--dir)*-50%)_0] scale-y-(--timeline-line) overflow-clip rounded-none transition-[scale] duration-(--motion-draw-duration) ease-(--motion-draw-easing) motion-reduce:transition-none @2xl/timeline:hidden',
      )}
    >
      <span
        className={cn(
          stepLineFillClassName,
          'origin-top scale-y-0 group-data-[status=complete]/timeline-item:scale-y-100 group-data-marked/timeline:group-data-[status=current]/timeline-item:scale-y-100',
        )}
      />
    </span>
  )
}

/**
 * A track's bar across, from the first step's middle to the last's, filled up
 * to the marker, or to the current step with no marker, with the marker and
 * its caption when the track has a `TimelineProgress`. Hidden below 42rem,
 * where each step draws its own piece (`TrackLine`).
 */
function TrackBar({ progress }: { progress: ReactNode }) {
  return (
    <div
      aria-hidden
      className='col-span-full row-start-1 mx-[calc(var(--track-start)*100%)] hidden @2xl/timeline:block'
    >
      {progress ? <ProgressPart value='caption'>{progress}</ProgressPart> : null}
      {/* No height of its own: the bar sits behind the steps' marks in the row below. */}
      <div className='relative'>
        <span
          className={cn(
            trackBarClassName,
            'absolute inset-x-0 top-[calc(var(--timeline-marker)/2)] -z-10 h-1.5 -translate-y-1/2',
          )}
        />
        {/* Below the steps even while they glide, when each is a layer of its own. */}
        <span
          className={cn(
            'bg-primary absolute inset-x-0 top-[calc(var(--timeline-marker)/2)] -z-10 h-1.5 -translate-y-1/2 rounded-full [clip-path:inset(0_calc((1-var(--track-at))*100%)_0_0_round_9999px)] transition-[clip-path] duration-(--motion-draw-duration) ease-(--motion-draw-easing) motion-reduce:transition-none forced-colors:bg-[Highlight]',
            mirrorClassName,
          )}
        />
        {progress ? <ProgressPart value='marker'>{progress}</ProgressPart> : null}
      </div>
    </div>
  )
}

/** The marker's travel along the bar across, as a share of its width. */
const trackTravelClassName = cn(
  '[transform:translateX(calc(var(--track-at)*100%))] transition-[transform] duration-(--motion-draw-duration) ease-(--motion-draw-easing) motion-reduce:transition-none',
  mirrorClassName,
)

interface TimelineProgressProps {
  /** What last happened: above the marker across, beside it down the page, and read with the current step. */
  label?: ReactNode
  /** The marker, such as a solid Icon tile. */
  children: ReactNode
  /** On the marker's row down the page, and on its caption across. */
  className?: string
}

/**
 * A track's marker, anywhere among its steps: half way along the bar out of
 * the `current` step, or on it when it is the last, the bar filled up to it.
 * The steps behind it read as done, the current one included. The timeline
 * draws it twice, as a row down the page and on the bar across it, which
 * both hide from a screen reader: the current step says where things are,
 * and reads the label.
 */
function TimelineProgress({ label, children, className }: TimelineProgressProps) {
  const track = use(TrackContext)
  const part = use(ProgressPart)
  if (!track) return null
  if (part === 'row')
    return (
      <div
        aria-hidden
        data-slot='timeline-progress'
        style={{ order: track.current * 2 + 1 }}
        className={cn(
          'relative grid grid-cols-[var(--timeline-marker)_minmax(0,1fr)] items-center gap-x-(--control-padding) @2xl/timeline:hidden',
          flowItemClassName,
          className,
        )}
      >
        <span
          className={cn(
            trackBarClassName,
            'absolute start-[calc(var(--timeline-marker)/2)] top-1/2 -bottom-[calc(var(--timeline-gap)+var(--timeline-marker)/2)] w-1.5 [translate:calc(var(--dir)*-50%)_0] rounded-none',
          )}
        />
        <span className='relative flex justify-center'>{children}</span>
        <span className='text-xs font-medium'>{label}</span>
      </div>
    )
  if (part === 'caption')
    return (
      <div className={cn('flex pb-(--control-padding)', trackTravelClassName)}>
        <span
          className={cn(
            mirrorClassName,
            'mr-auto flex w-max max-w-48 [translate:-50%_0] justify-center text-center text-xs font-medium text-balance transition-opacity duration-(--motion-enter-duration) ease-(--motion-enter-fade-easing)',
            (track.onLast || !label) &&
              'opacity-0 duration-(--motion-exit-duration) ease-(--motion-exit-fade-easing)',
            className,
          )}
        >
          {/* A space keeps the row's height while there is nothing to say. */}
          {label || ' '}
        </span>
      </div>
    )
  // The marker travels the bar's whole width with the fill, over the steps' marks in the row below.
  return (
    <span
      className={cn(
        'absolute inset-x-0 top-[calc(var(--timeline-marker)/2)] z-20 h-0',
        trackTravelClassName,
      )}
    >
      <span
        className={cn('absolute top-0 left-0 [translate:-50%_-50%]', mirrorClassName)}
      >
        {children}
      </span>
    </span>
  )
}

/**
 * The event's mark on the rail: an icon or an avatar given as its children, in
 * an Icon tile the rail's width coloured by its status, or with no children
 * the step's own mark, a small dot until its status gives it a glyph. A new icon, such as a step's
 * spinner becoming a tick, crossfades in place (`Swap`). Decorative: the title says what
 * happened.
 */
function TimelineMarker({
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof TimelineMarkerPrimitive>, 'className' | 'children'> & {
  className?: string
  children?: ReactNode
}) {
  const plain = children === undefined || children === null || children === false
  const status = use(StatusContext)
  const track = use(TrackContext)
  // Behind a track's marker, the current step is done too.
  const shown = status === 'current' && track && track.current >= 0 ? 'complete' : status
  const entrance = 'motion-safe:group-data-mounted/timeline:starting:scale-95'
  return (
    <TimelineMarkerPrimitive
      className={cn(
        'relative z-10 col-start-1 row-start-1 flex size-(--timeline-marker) items-center justify-center @md/timeline:group-data-[variant=split]/timeline:col-start-2',
        className,
      )}
      {...props}
    >
      {track ? (
        // On a track its tint sits on the colour of the page, over the bar.
        <span
          data-status={shown}
          className={cn(
            'group/step bg-background ring-background flex @2xl/timeline:ring-4 forced-colors:ring-[Canvas]',
            iconTileShapeClassName,
            '[--icon-tile-size:var(--control-height-xs)]',
          )}
        >
          <StepMark status={shown} className={entrance}>
            {plain ? (
              <span className='size-1.5 rounded-full bg-current forced-colors:bg-[CanvasText]' />
            ) : (
              children
            )}
          </StepMark>
        </span>
      ) : plain ? (
        <StepMark status={status} className={entrance}>
          <span className='size-1.5 rounded-full bg-current forced-colors:bg-[CanvasText]' />
        </StepMark>
      ) : (
        <IconTile
          {...stepTileLook[status ?? 'none']}
          size='xs'
          className={cn(
            stepMarkerTransition,
            // An avatar, the rail's width as the tile is, keeps its round shape.
            'has-data-[slot=avatar]:rounded-full',
            entrance,
          )}
        >
          <Swap>{children}</Swap>
        </IconTile>
      )}
    </TimelineMarkerPrimitive>
  )
}

/**
 * A heading over the events after it, such as a day's: an `<h3>`, which
 * `render` makes another level, in a list item of its own. Muted and small,
 * with more room above it than below, and the rail stops at it.
 */
function TimelineHeading({
  className,
  render,
  ...props
}: Omit<PartProps<'h3'>, 'className'> & { className?: string }) {
  const { id } = use(PlaceContext)
  return (
    <div
      role='listitem'
      data-slot='timeline-heading'
      data-timeline-key={id}
      className={cn(
        '-mb-[calc(var(--timeline-gap)/2)] [:not([data-leaving])~&]:pt-[calc(var(--timeline-gap)/2)]',
        flowItemClassName,
      )}
    >
      {renderElement(
        'h3',
        mergeProps(
          { className: cn('text-muted-foreground text-xs leading-5', className) },
          props,
        ),
        render,
      )}
    </div>
  )
}

/**
 * One field that changed, from its old value to its new one, on a line that
 * wraps: "Amount $29,400 → $35,280", which a screen reader hears as the
 * sentence "Amount changed from $29,400 to $35,280.". A value that was empty is
 * the caller's word for it, such as "None".
 */
function TimelineChange({
  field,
  from,
  to,
  className,
  render,
  ...props
}: Omit<PartProps<'span'>, 'className' | 'children'> & {
  /** What changed: "Amount". */
  field: ReactNode
  /** The old value. Left out when there was none to change, such as for an email sent. */
  from?: ReactNode
  to: ReactNode
  className?: string
}) {
  return renderElement(
    'span',
    mergeProps(
      {
        'data-slot': 'timeline-change',
        className: cn('text-muted-foreground block wrap-anywhere', className),
        children: (
          <>
            {field}{' '}
            {from === undefined ? (
              <span className='text-foreground'>{to}</span>
            ) : (
              <>
                <span className='sr-only'>changed from</span> {from}
                <span className='sr-only'> to</span>{' '}
                {/* The arrow and the new value never part: a line breaks before the arrow, or inside the value. */}
                <span className='whitespace-nowrap'>
                  {/* The offset sits the 16px arrow on the middle of the 20px line. */}
                  <span className='me-1 inline-flex align-[-0.1875rem] [scale:var(--dir)_1] [&_svg]:size-4'>
                    <IconPlaceholder
                      lucide='ArrowRightIcon'
                      tabler='IconArrowRight'
                      hugeicons='ArrowRight02Icon'
                      phosphor='ArrowRightIcon'
                      remixicon='RiArrowRightLine'
                      aria-hidden
                    />
                  </span>
                  <span className='text-foreground whitespace-normal'>{to}</span>
                </span>
              </>
            )}
            {/* Changes one after another are heard as sentences, not run together. */}
            <span className='sr-only'>. </span>
          </>
        ),
      },
      props,
    ),
    render,
  )
}

/** What happened: the header, then any details, a quote or a card. */
function TimelineContent({
  className,
  render,
  ...props
}: Omit<PartProps<'div'>, 'className'> & { className?: string }) {
  return renderElement(
    'div',
    mergeProps(
      {
        'data-slot': 'timeline-content',
        className: cn(
          'col-start-2 flex min-w-0 flex-col gap-1 [[data-slot=timeline-item]:has(>[data-slot=timeline-aside])>&]:row-start-2 @md/timeline:group-data-[variant=split]/timeline:col-start-3 @md/timeline:group-data-[variant=split]/timeline:row-start-1!',
          className,
        ),
      },
      props,
    ),
    render,
  )
}

/** The title and the time on one line, its first line level with the marker; the time wraps under a long title. */
function TimelineHeader({
  className,
  render,
  ...props
}: Omit<PartProps<'div'>, 'className'> & { className?: string }) {
  const track = use(TrackContext)
  return renderElement(
    'div',
    mergeProps(
      {
        'data-slot': 'timeline-header',
        className: cn(
          'flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 py-[calc((var(--timeline-marker)-1.25rem)/2)]',
          // Across a track, the time sits under the title.
          track &&
            '@2xl/timeline:flex-col @2xl/timeline:items-center @2xl/timeline:gap-0.5 @2xl/timeline:py-0',
          className,
        ),
      },
      props,
    ),
    render,
  )
}

/** Muted while upcoming, destructive on an error, and struck through when skipped. A long unbroken word breaks rather than run out of the box. */
function TimelineTitle({
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof TimelineTitlePrimitive>, 'className' | 'children'> & {
  className?: string
  children?: ReactNode
}) {
  const status = use(StatusContext)
  const said = status && stepStatusText[status]
  return (
    <TimelineTitlePrimitive
      className={cn(
        'min-w-0 text-sm leading-5 font-medium wrap-anywhere group-data-[status=error]/timeline-item:text-destructive group-data-[status=skipped]/timeline-item:text-muted-foreground group-data-[status=skipped]/timeline-item:line-through group-data-[status=upcoming]/timeline-item:text-muted-foreground',
        className,
      )}
      {...props}
    >
      {/* ui-sdk names the event by its title, so the step's status is read in it. */}
      {said ? <span className='sr-only'>{`${said}, `}</span> : null}
      {children}
    </TimelineTitlePrimitive>
  )
}

/**
 * What sits on the rail's other side in the `split` variant, level with the
 * title and against the rail: a date, a version, a quarter. Elsewhere it
 * sits above the title, beside the marker.
 */
function TimelineAside({
  className,
  render,
  ...props
}: Omit<PartProps<'div'>, 'className'> & { className?: string }) {
  return renderElement(
    'div',
    mergeProps(
      {
        'data-slot': 'timeline-aside',
        className: cn(
          'text-muted-foreground col-start-2 row-start-1 flex min-w-0 flex-col *:max-w-full [&_[data-slot=timeline-time]]:whitespace-normal py-[calc((var(--timeline-marker)-1.25rem)/2)] text-sm leading-5 wrap-anywhere tabular-nums @md/timeline:group-data-[variant=split]/timeline:col-start-1 @md/timeline:group-data-[variant=split]/timeline:items-end @md/timeline:group-data-[variant=split]/timeline:text-end',
          className,
        ),
      },
      props,
    ),
    render,
  )
}

/** When it happened, as a `<time>`: give `dateTime` the machine-readable date. */
function TimelineTime({
  className,
  ...props
}: Omit<ComponentProps<typeof TimelineTimePrimitive>, 'className'> & {
  className?: string
}) {
  return (
    <TimelineTimePrimitive
      className={cn(
        'text-muted-foreground shrink-0 text-xs leading-5 whitespace-nowrap tabular-nums',
        className,
      )}
      {...props}
    />
  )
}

function TimelineDescription({
  className,
  ...props
}: Omit<ComponentProps<typeof TimelineDescriptionPrimitive>, 'className'> & {
  className?: string
}) {
  return (
    <TimelineDescriptionPrimitive
      className={cn(
        'text-muted-foreground text-sm text-pretty wrap-anywhere *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground',
        className,
      )}
      {...props}
    />
  )
}

export {
  Timeline,
  TimelineAside,
  TimelineChange,
  TimelineContent,
  TimelineDescription,
  TimelineHeader,
  TimelineHeading,
  TimelineItem,
  TimelineMarker,
  TimelineProgress,
  TimelineTime,
  TimelineTitle,
}
export { trackAt, trackWait }
export type { TimelineStatus }
