'use client'

import { buttonVariants } from '@/registry/components/kino/button'
import { mergeRefs } from '@/registry/lib/refs'
import {
  type StepStatus as AnyStepStatus,
  stepLineClassName,
  stepLineFillClassName,
  stepStatusText,
  StepMark,
  stepTiming,
} from '@/registry/lib/step'
import { stepper } from '@ui-sdk/core/stepper'
import {
  type PartProps,
  type RenderProp,
  mergeProps,
  renderElement,
  usePart,
  usePrimitive,
} from '@ui-sdk/react/primitive'
import {
  StepperDescription as StepperDescriptionPrimitive,
  StepperIndicator as StepperIndicatorPrimitive,
  StepperItem as StepperItemPrimitive,
  StepperList as StepperListPrimitive,
  StepperNext as StepperNextPrimitive,
  StepperPanel as StepperPanelPrimitive,
  StepperPrevious as StepperPreviousPrimitive,
  type Stepper as StepperPrimitive,
  StepperSeparator as StepperSeparatorPrimitive,
  StepperTitle as StepperTitlePrimitive,
  StepperTrigger as StepperTriggerPrimitive,
  createStepperController,
} from '@ui-sdk/react/stepper'
import type { VariantProps } from 'class-variance-authority'
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  use,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

import { cn } from '@/lib/utils'

/*
 * Where a person is in a flow of steps, such as a checkout or a setup, on
 * ui-sdk's Stepper: each step a marker on a line, with its title beside it.
 * ui-sdk owns the steps' one tab stop and arrow keys, which steps are in
 * reach, `aria-current`, the panels and Back and Next. The markers and lines
 * are the Timeline's: a done step's tile takes a tick that wipes in, the
 * current one is solid, an upcoming one is faint and an error takes the
 * destructive colour with a mark of its own.
 *
 * When the current step moves, the line out of each step passed fills along
 * its length on `draw` (or empties, going back) and each marker on the way
 * changes once the line reaching it has arrived, so the current step lights
 * in its turn. A move of several steps takes as long as one.
 *
 * A horizontal stepper puts each title beside its marker; in a box narrower
 * than 42rem the titles go under the markers, so every one stays readable,
 * and below 28rem only the current step's description shows, a size smaller.
 */

/** What a step reads as: ui-sdk's done, current and upcoming, and Kino's error. */
type StepperStatus = Exclude<AnyStepStatus, 'skipped'>

/** How a step looks in place of its status: an error, or done, as the last step is once the flow is finished. */
type StepperStatusOverride = 'complete' | 'error'

type StepperOrientation = 'horizontal' | 'vertical'

type StepProps = Pick<
  ComponentProps<typeof StepperItemPrimitive>,
  'value' | 'disabled' | 'completed'
>

interface StepperContextValue {
  orientation: StepperOrientation
  /** Times the lines and markers of a move, once a step's status has changed. */
  sync: () => void
  /** Puts a step in ui-sdk's order for good, the first time it renders. */
  enlist: (step: StepProps) => void
}

const StepperContext = createContext<StepperContextValue | null>(null)

function useStepper() {
  const context = use(StepperContext)
  if (!context) throw new Error('Stepper parts go inside a Stepper.')
  return context
}

interface StepperItemContextValue {
  status: StepperStatus
  setHasTrigger: (has: boolean) => void
}

const StepperItemContext = createContext<StepperItemContextValue | null>(null)

function useStepperItem() {
  const context = use(StepperItemContext)
  if (!context) throw new Error('A step’s parts go inside a StepperItem.')
  return context
}

/**
 * Where the flow stands among its steps, counted from 0: the current step's
 * place, or one past it when that step is marked done.
 */
function positionOf(items: readonly HTMLElement[]) {
  const at = items.findIndex((item) => item.hasAttribute('data-current'))
  if (at === -1) return 0
  return items[at]?.dataset.status === 'complete' ? at + 1 : at
}

/**
 * The steps, counted from the `value` of each `StepperItem`: the steps before
 * the current one are done and the ones after it upcoming. A `linear` stepper
 * (the default) reaches the steps before the current one and the next; mark a
 * step `completed` to let people past it. Name it with `aria-label` or
 * `aria-labelledby`.
 */
function Stepper({
  className,
  orientation = 'horizontal',
  value,
  defaultValue,
  onValueChange,
  linear,
  loop,
  controller,
  ref,
  ...props
}: Omit<ComponentProps<typeof StepperPrimitive>, 'className'> & {
  className?: string
  orientation?: StepperOrientation
}) {
  const handle = usePrimitive(stepper, {
    value,
    defaultValue,
    onValueChange,
    orientation,
    linear,
    loop,
    controller,
  })
  const { instance } = handle
  const root = useRef<HTMLDivElement>(null)
  const position = useRef<number | null>(null)
  // A move that starts while the last still runs takes no turns, so
  // everything turns back from where it is.
  const running = useRef(new Map<EventTarget, Set<string>>())

  const sync = useCallback(() => {
    const element = root.current
    if (!element) return
    const items = [
      ...element.querySelectorAll<HTMLElement>('[data-slot=stepper-item]'),
    ].filter((item) => item.closest('[data-slot=stepper]') === element)
    const to = positionOf(items)
    if (to === position.current) return
    const from = position.current === null || running.current.size ? to : position.current
    position.current = to
    items.forEach((item, step) => {
      const timing = stepTiming(step, from, to)
      item.style.setProperty('--stepper-wait', String(timing.markerWait))
      item.style.setProperty('--stepper-line-delay', String(timing.lineDelay))
      item.style.setProperty('--stepper-line-span', String(timing.lineSpan))
    })
  }, [])

  useEffect(() => {
    const element = root.current
    if (!element) return
    const busy = running.current
    const run = (event: TransitionEvent) => {
      if (!(event.target instanceof Element)) return
      if (
        !event.target.closest(
          '[data-slot=stepper-separator],[data-slot=stepper-indicator]',
        )
      )
        return
      const properties = busy.get(event.target) ?? new Set<string>()
      properties.add(event.propertyName)
      busy.set(event.target, properties)
    }
    const end = (event: TransitionEvent) => {
      const properties = busy.get(event.target as EventTarget)
      properties?.delete(event.propertyName)
      if (properties?.size === 0) busy.delete(event.target as EventTarget)
    }
    element.addEventListener('transitionrun', run)
    element.addEventListener('transitionend', end)
    element.addEventListener('transitioncancel', end)
    return () => {
      element.removeEventListener('transitionrun', run)
      element.removeEventListener('transitionend', end)
      element.removeEventListener('transitioncancel', end)
    }
  }, [])

  const refs = useCallback(
    (node: HTMLDivElement | null) => mergeRefs(root, ref)(node),
    [ref],
  )
  // ui-sdk (0.1.0-beta.26) forgets a step whose render hasn't reached the page when React
  // pauses, and the steps after it then read as done, so the server's HTML and
  // the page disagree. A step added outside a render stays.
  const enlist = useCallback(
    (step: StepProps) => void instance.part('item', step),
    [instance],
  )
  const context = useMemo(
    () => ({ orientation, sync, enlist }),
    [orientation, sync, enlist],
  )
  const element = usePart(
    handle,
    'root',
    {},
    {
      ref: refs,
      className: cn(
        'group/stepper [--stepper-gap:var(--control-padding)] [--stepper-marker:var(--control-height-xs)]',
        // Horizontal reads its own width, so it fills its parent's.
        orientation === 'horizontal'
          ? '@container/stepper w-full'
          : 'flex flex-col [--stepper-gap:var(--surface-gap)]',
        className,
      ),
      ...props,
    },
  )

  return <StepperContext value={context}>{element}</StepperContext>
}

/** The `<ol>` of steps. */
function StepperList({
  className,
  ...props
}: Omit<ComponentProps<typeof StepperListPrimitive>, 'className'> & {
  className?: string
}) {
  const { orientation } = useStepper()
  return (
    <StepperListPrimitive
      className={cn(
        'flex gap-(--stepper-gap)',
        orientation === 'horizontal' ? 'items-start' : 'flex-col',
        className,
      )}
      {...props}
    />
  )
}

/** The step's `<li>`, which carries the status its parts read and times them when it changes. */
function StepperItemElement({
  status,
  sdkStatus,
  hasTrigger,
  setHasTrigger,
  render,
  children,
  ...props
}: ComponentProps<'li'> & {
  status: StepperStatus
  sdkStatus: string
  hasTrigger: boolean
  setHasTrigger: (has: boolean) => void
  render?: RenderProp
}) {
  const { sync } = useStepper()
  useLayoutEffect(sync, [status, sdkStatus, sync])
  const item = useMemo(() => ({ status, setHasTrigger }), [status, setHasTrigger])
  return renderElement(
    'li',
    mergeProps(props, {
      'data-status': status,
      // A trigger carries it instead, where a screen reader meets it; a
      // finished flow's last step is done, not current.
      'aria-current':
        sdkStatus === 'current' && status !== 'complete' && !hasTrigger
          ? 'step'
          : undefined,
      children: <StepperItemContext value={item}>{children}</StepperItemContext>,
    }),
    render,
  )
}

/**
 * One step, named by its `value`. Its status follows the Stepper's; `status`
 * sets how it looks instead: `error` on a step that needs another look, or
 * `complete` on the last step once the flow is finished. Hold the indicator
 * and content in a `StepperTrigger` to make every step one a person can go
 * to, or put them straight in for a stepper that only shows where they are.
 */
function StepperItem({
  className,
  value,
  completed,
  status,
  disabled,
  render,
  ...props
}: Omit<ComponentProps<typeof StepperItemPrimitive>, 'className' | 'render'> & {
  className?: string
  status?: StepperStatusOverride
  render?: RenderProp
}) {
  const { orientation, enlist } = useStepper()
  const [hasTrigger, setHasTrigger] = useState(false)
  // A step with no trigger only shows where the flow is, so an agent's move to
  // it is refused rather than taken and dropped.
  const step = { value, completed, disabled: disabled || !hasTrigger }
  useState(() => enlist(step))
  return (
    <StepperItemPrimitive
      {...step}
      render={(itemProps, state) => (
        <StepperItemElement
          {...itemProps}
          status={status ?? state.status}
          sdkStatus={state.status}
          hasTrigger={hasTrigger}
          setHasTrigger={setHasTrigger}
          render={render}
        />
      )}
      className={cn(
        'group/step relative flex min-w-0 motion-safe:[--step-wait:calc(var(--motion-draw-duration)*var(--stepper-wait))]',
        orientation === 'horizontal'
          ? 'flex-1 basis-0 flex-col items-center gap-y-1.5 text-center @2xl/stepper:flex-row @2xl/stepper:items-start @2xl/stepper:gap-x-(--control-padding) @2xl/stepper:text-start @2xl/stepper:last:flex-none'
          : 'items-start gap-x-(--control-padding)',
        className,
      )}
      {...props}
    />
  )
}

/**
 * The line to the next step, 4px clear of both markers, last in its item and
 * left out of the last one. Once its step is done it fills from the start on
 * `draw`, in its turn of a move.
 */
function StepperSeparator({
  className,
  ...props
}: Omit<ComponentProps<typeof StepperSeparatorPrimitive>, 'className' | 'children'> & {
  className?: string
}) {
  const { orientation } = useStepper()
  const horizontal = orientation === 'horizontal'
  return (
    <StepperSeparatorPrimitive
      className={cn(
        stepLineClassName,
        horizontal
          ? // Under the titles, it runs from this marker's centre to the next
            // one's, across the gap between the steps; beside them, it takes
            // the room left after this title.
            'absolute start-[calc(50%+var(--stepper-marker)/2+0.25rem)] top-[calc(var(--stepper-marker)/2-0.5px)] h-px w-[calc(100%+var(--stepper-gap)-var(--stepper-marker)-0.5rem)] @2xl/stepper:relative @2xl/stepper:start-auto @2xl/stepper:top-auto @2xl/stepper:mt-[calc(var(--stepper-marker)/2-0.5px)] @2xl/stepper:w-auto @2xl/stepper:min-w-4 @2xl/stepper:flex-1'
          : 'absolute start-[calc(var(--stepper-marker)/2-0.5px)] top-[calc(var(--stepper-marker)+0.25rem)] -bottom-[calc(var(--stepper-gap)-0.25rem)] w-px',
        className,
      )}
      {...props}
    >
      <span
        className={cn(
          stepLineFillClassName,
          'delay-[calc(var(--motion-draw-duration)*var(--stepper-line-delay))] duration-[calc(var(--motion-draw-duration)*var(--stepper-line-span))]',
          horizontal
            ? 'origin-[calc(50%-50%*var(--dir))] scale-x-0 [[data-complete]>&]:scale-x-100 [[data-status=complete]>*>&]:scale-x-100'
            : 'origin-top scale-y-0 [[data-complete]>&]:scale-y-100 [[data-status=complete]>*>&]:scale-y-100',
        )}
      />
    </StepperSeparatorPrimitive>
  )
}

/**
 * The step's mark: its number, or an icon, given as its children. A done step
 * shows the Checkbox's tick, which wipes in on `draw`, and an error a cross in
 * an octagon, so neither leans on colour alone. Decorative: the title and the
 * status a screen reader hears say what it is.
 */
function StepperIndicator({
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof StepperIndicatorPrimitive>, 'className' | 'children'> & {
  className?: string
  children: ReactNode
}) {
  const { status } = useStepperItem()
  return (
    <StepperIndicatorPrimitive
      aria-hidden
      className={cn(
        'relative z-10 flex size-(--stepper-marker) shrink-0 items-center justify-center',
        className,
      )}
      {...props}
    >
      <StepMark status={status}>{children}</StepMark>
    </StepperIndicatorPrimitive>
  )
}

/**
 * Makes a step one a person can go to: a `<button>`, or a link with
 * `render={<a href='…' />}`. The steps are one tab stop, with the arrow keys
 * between them; one out of reach (upcoming in a `linear` stepper, or
 * `disabled` on its item) stays focusable, so people hear what's ahead.
 * Give every step a trigger, or none.
 */
function StepperTrigger({
  className,
  ...props
}: Omit<ComponentProps<typeof StepperTriggerPrimitive>, 'className'> & {
  className?: string
}) {
  const { orientation } = useStepper()
  const { setHasTrigger } = useStepperItem()
  useLayoutEffect(() => {
    setHasTrigger(true)
    return () => setHasTrigger(false)
  }, [setHasTrigger])
  return (
    <StepperTriggerPrimitive
      className={cn(
        // Its backdrop reaches 4px past the marker and title, where it can't
        // move them, and over a line that runs under a title below its marker.
        'relative z-10 -m-1 flex min-w-0 rounded-(--control-radius-capped) p-1 transition-colors duration-(--motion-press-duration) ease-(--motion-press-fade-easing) outline-offset-2 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-hidden not-data-disabled:hover:bg-accent/70 not-data-disabled:active:bg-accent data-disabled:cursor-default',
        orientation === 'horizontal'
          ? 'flex-col items-center gap-y-1.5 text-center @2xl/stepper:flex-row @2xl/stepper:items-start @2xl/stepper:gap-x-(--control-padding) @2xl/stepper:text-start'
          : 'items-start gap-x-(--control-padding) text-start',
        className,
      )}
      {...props}
    />
  )
}

/** The title and any description, its first line level with the marker beside it. */
function StepperContent({
  className,
  render,
  ...props
}: Omit<PartProps<'div'>, 'className'> & { className?: string }) {
  const { orientation } = useStepper()
  return renderElement(
    'div',
    mergeProps(
      {
        'data-stepper-content': '',
        className: cn(
          'flex min-w-0 flex-col gap-0.5',
          orientation === 'horizontal'
            ? 'max-w-full @2xl/stepper:py-[calc((var(--stepper-marker)-1.25rem)/2)]'
            : 'py-[calc((var(--stepper-marker)-1.25rem)/2)]',
          className,
        ),
      },
      props,
    ),
    render,
  )
}

/**
 * The step's name, which its trigger takes, with its status before it for a
 * screen reader. Muted while upcoming, destructive on an error. A word too
 * long for its column is hyphenated, and breaks only where it can't be,
 * rather than run out of the box. Under the markers of a narrow horizontal
 * stepper it is a size smaller.
 */
function StepperTitle({
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof StepperTitlePrimitive>, 'className' | 'children'> & {
  className?: string
  children?: ReactNode
}) {
  const { status } = useStepperItem()
  return (
    <StepperTitlePrimitive
      className={cn(
        'text-sm leading-5 font-medium wrap-break-word hyphens-auto transition-colors @max-md/stepper:group-data-[orientation=horizontal]/stepper:text-xs @max-md/stepper:group-data-[orientation=horizontal]/stepper:leading-4 duration-(--motion-morph-duration) ease-(--motion-morph-fade-easing) [transition-delay:var(--step-wait,0s)] group-data-[status=error]/step:text-destructive group-data-[status=upcoming]/step:text-muted-foreground',
        className,
      )}
      {...props}
    >
      {stepStatusText[status] ? (
        <span className='sr-only'>{stepStatusText[status]}: </span>
      ) : null}
      {children}
    </StepperTitlePrimitive>
  )
}

/**
 * A line under the title: what the step asks for, or that it's optional. Its
 * trigger reads it as its description. Under the markers of a narrow
 * horizontal stepper the columns are too narrow for every one, so only the
 * current step's shows, a size smaller, and a screen reader reads the rest.
 */
function StepperDescription({
  className,
  ...props
}: Omit<ComponentProps<typeof StepperDescriptionPrimitive>, 'className'> & {
  className?: string
}) {
  return (
    <StepperDescriptionPrimitive
      className={cn(
        'text-muted-foreground text-sm leading-5 text-pretty wrap-break-word hyphens-auto @max-md/stepper:group-data-[orientation=horizontal]/stepper:text-xs @max-md/stepper:group-data-[orientation=horizontal]/stepper:leading-4 @max-md/stepper:group-data-[orientation=horizontal]/stepper:not-group-data-current/step:sr-only',
        className,
      )}
      {...props}
    />
  )
}

/** What a step asks for, in the page while its step is current; `keepMounted` keeps what was typed in it. */
function StepperPanel({
  className,
  ...props
}: Omit<ComponentProps<typeof StepperPanelPrimitive>, 'className'> & {
  className?: string
}) {
  return <StepperPanelPrimitive className={cn('min-w-0', className)} {...props} />
}

type StepperStepProps<
  T extends typeof StepperPreviousPrimitive | typeof StepperNextPrimitive,
> = Omit<ComponentProps<T>, 'className'> & {
  className?: string
} & Pick<VariantProps<typeof buttonVariants>, 'variant' | 'size'>

/** Goes back a step, on the Button's look; it can't be used on the first step. */
function StepperPrevious({
  className,
  variant = 'ghost',
  size,
  ...props
}: StepperStepProps<typeof StepperPreviousPrimitive>) {
  return (
    <StepperPreviousPrimitive
      data-stepper-previous=''
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  )
}

/** Goes on a step, on the Button's look; it can't be used on the last step it can reach. */
function StepperNext({
  className,
  variant = 'default',
  size,
  ...props
}: StepperStepProps<typeof StepperNextPrimitive>) {
  return (
    <StepperNextPrimitive
      data-stepper-next=''
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  )
}

export {
  createStepperController,
  Stepper,
  StepperContent,
  StepperDescription,
  StepperIndicator,
  StepperItem,
  StepperList,
  StepperNext,
  StepperPanel,
  StepperPrevious,
  StepperSeparator,
  StepperTitle,
  StepperTrigger,
}
export type { StepperOrientation, StepperStatus }
