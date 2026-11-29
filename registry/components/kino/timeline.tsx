'use client'

import { IconTile } from '@/registry/components/kino/icon-tile'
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
import { type ComponentProps, createContext, type ReactNode, use, useMemo } from 'react'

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
 * The `split` variant centres the rail, with what happened on one side and
 * an aside on the other (a date, a version, a quarter); in a box narrower
 * than 28rem it goes back to a rail at the start, the aside above the title.
 */

type TimelineStatus = StepStatus

/** The status of the event around it, which its title reads out. */
const StatusContext = createContext<TimelineStatus | undefined>(undefined)

/**
 * `className` is for the list itself, as `<ol>`'s; `containerClassName` for
 * the box around it, which follows the list's height as events come and go.
 * Name it with `aria-label` or `aria-labelledby`.
 */
function Timeline({
  className,
  containerClassName,
  variant = 'default',
  ref,
  ...props
}: Omit<ComponentProps<typeof TimelinePrimitive>, 'className'> & {
  className?: string
  containerClassName?: string
  /**
   * `split` puts each event's `TimelineAside` on the other side of a centred
   * rail. It fills its parent's width, so it doesn't sit in a box that sizes
   * to its content.
   */
  variant?: 'default' | 'split'
}) {
  const { frame, row } = useFlow<HTMLDivElement, HTMLDivElement>(
    '[data-slot=timeline-item]',
  )
  const listRef = useMemo(() => mergeRefs(row, markMounted, ref), [row, ref])
  return (
    <div
      ref={frame}
      data-timeline-frame=''
      className={cn(
        // A focused event's ring reaches past the list's edge.
        'bg-inherit [overflow-clip-margin:0.25rem] overflow-clip transition-[height] duration-(--motion-layout-duration) ease-(--motion-layout-easing) motion-reduce:transition-none',
        // Split reads its own width, so it fills its parent's: in a flex
        // box, a container sized by its content would have none.
        variant === 'split' && '@container/timeline w-full',
        containerClassName,
      )}
    >
      <TimelinePrimitive
        ref={listRef}
        data-variant={variant}
        className={cn(
          'group/timeline group/flow relative isolate flex flex-col gap-(--timeline-gap) bg-inherit [--timeline-gap:var(--surface-gap)] [--timeline-marker:var(--control-height-xs)]',
          className,
        )}
        {...props}
      />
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
  return (
    <TimelineItemPrimitive
      // ui-sdk knows the three steps of a process; an error and a skipped step are ours.
      status={
        status === 'complete' || status === 'current' || status === 'upcoming'
          ? status
          : undefined
      }
      data-status={status}
      className={cn(
        // ui-sdk makes the events one tab stop that the arrow keys move along.
        'rounded-(--control-radius-sm) focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-hidden',
        'group/timeline-item group/step relative grid grid-cols-[var(--timeline-marker)_minmax(0,1fr)] content-start gap-x-(--control-padding) bg-inherit @md/timeline:group-data-[variant=split]/timeline:grid-cols-[minmax(0,1fr)_var(--timeline-marker)_minmax(0,1fr)]',
        // It glides to a new place on `layout` (`followFlow`), fades in on
        // `enter` once the timeline has painted, and its copy fades on
        // `exit` (`flowItemClassName`).
        flowItemClassName,
        // The last event has no line out of it, not counting the copies of
        // events that leave.
        // A current step after another lights once the line reaching it looks
        // arrived, halfway through `draw` (the step lib's STEP_ARRIVAL).
        'motion-safe:[[data-slot=timeline-item]~&[data-status=current]]:[--step-wait:calc(var(--motion-draw-duration)*0.5)]',
        '[--timeline-line:1] [&:not(:has(~[data-slot=timeline-item]:not([data-leaving])))]:[--timeline-line:0]',
        className,
      )}
      {...props}
    >
      <StatusContext value={status}>{children}</StatusContext>
      <TimelineLine />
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
  const entrance = 'motion-safe:group-data-mounted/timeline:starting:scale-95'
  return (
    <TimelineMarkerPrimitive
      className={cn(
        'relative z-10 col-start-1 row-start-1 flex size-(--timeline-marker) items-center justify-center @md/timeline:group-data-[variant=split]/timeline:col-start-2',
        className,
      )}
      {...props}
    >
      {plain ? (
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
  return renderElement(
    'div',
    mergeProps(
      {
        'data-slot': 'timeline-header',
        className: cn(
          'flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 py-[calc((var(--timeline-marker)-1.25rem)/2)]',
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
  TimelineContent,
  TimelineDescription,
  TimelineHeader,
  TimelineItem,
  TimelineMarker,
  TimelineTime,
  TimelineTitle,
}
export type { TimelineStatus }
