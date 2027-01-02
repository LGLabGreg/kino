'use client'

import { Button, buttonVariants } from '@/registry/components/kino/button'
import { IconPlaceholder } from '@/registry/icons/icon-placeholder'
import { announce } from '@/registry/lib/announce'
import { CutTooltip } from '@/registry/lib/cut'
import { noticeIcon } from '@/registry/lib/notice'
import { transitionsQuiet } from '@/registry/lib/resize'
import { settle } from '@/registry/lib/settle'
import { Swap, useSwapFocus } from '@/registry/lib/swap'
import { isRTL } from '@ui-sdk/core'
import {
  type ComponentProps,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'

import { cn } from '@/lib/utils'

type ButtonProps = ComponentProps<typeof Button>
type ConfirmSize = NonNullable<ButtonProps['size']>

/** Where the button is: at rest, asking, running the action, or showing how it went. */
type ConfirmStatus = 'rest' | 'asking' | 'working' | 'done' | 'failed'

type ConfirmEvent = 'press' | 'cancel' | 'confirm' | 'succeed' | 'fail' | 'end'

/** The size of the text buttons beside an icon-only one. */
const textSize = {
  default: 'default',
  xs: 'xs',
  sm: 'sm',
  lg: 'lg',
  icon: 'default',
  'icon-xs': 'xs',
  'icon-sm': 'sm',
  'icon-lg': 'lg',
} as const satisfies Record<ConfirmSize, ConfirmSize>

/** The result's height and text, the same as a button of its size, so nothing moves when it arrives. */
const resultSize = {
  default: 'h-(--control-height) text-sm',
  xs: 'h-(--control-height-xs) text-xs',
  sm: 'h-(--control-height-sm) text-sm',
  lg: 'h-(--control-height-lg) text-sm',
}

/*
 * A button for an action that is hard to take back, confirmed in place. It
 * grows into a question with Cancel beside the action, shows the Button's
 * spinner while the action runs, then says how it went, with Undo. Escape, a
 * press elsewhere and Tab away cancel the question; the result is announced
 * and goes back to rest after `timeout`, which waits while it is hovered or
 * focused. With `over`, it keeps its rest size in the layout and asks over
 * what sits before it, as a row's Remove asks over the row.
 */
function ConfirmButton({
  onConfirm,
  onUndo,
  question = 'Delete?',
  confirmSentence,
  confirmLabel = 'Delete',
  cancelLabel = 'Cancel',
  doneLabel = 'Deleted',
  failedLabel = 'Couldn’t delete',
  undoLabel = 'Undo',
  undoneLabel = 'Restored',
  undoFailedLabel = 'Couldn’t undo',
  retryLabel = 'Try again',
  timeout = 5000,
  over = false,
  fill = false,
  variant = 'outline',
  size = 'default',
  className,
  children,
  ...props
}: Omit<ButtonProps, 'onClick' | 'loading' | 'render'> & {
  /** Runs the action. A promise keeps the spinner until it settles; a rejection shows `failedLabel`. */
  onConfirm: () => unknown
  /** Shows Undo in the result. A promise keeps Undo's spinner until it settles. */
  onUndo?: () => unknown
  /** What the question asks, beside Cancel and the action. */
  question?: string
  /** What a person is asked when an agent presses the confirm, as a whole sentence that names the thing. Without it, the `question`. */
  confirmSentence?: string
  /** The action's label in the question. Name what it does, never "OK". */
  confirmLabel?: string
  cancelLabel?: string
  doneLabel?: string
  failedLabel?: string
  undoLabel?: string
  /** What a screen reader hears once Undo has worked. */
  undoneLabel?: string
  undoFailedLabel?: string
  retryLabel?: string
  /** How long the result shows before the button goes back to rest, in ms. `Infinity` keeps it. */
  timeout?: number
  /**
   * Keeps the button's rest size in the layout: the question, its spinner and
   * the result grow from its end over what sits before it, on
   * `--confirm-button-surface` (the popup's or the page's background), so nothing beside it
   * moves. Near an edge that would cut them, they grow the other way; too long
   * for the room, the question takes its own line, with the buttons below it.
   */
  over?: boolean
  /**
   * Takes its parent's width, so it lines up with the buttons above and below
   * it. A parent that widens for the question keeps the end edge in place,
   * where the button fades out. Not with `over`, which keeps the button's own width.
   */
  fill?: boolean
}) {
  const [status, setStatus] = useState<ConfirmStatus>('rest')
  const [undoing, setUndoing] = useState(false)
  const [undoFailed, setUndoFailed] = useState(false)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  // From the press until the button is back at its rest size, so what the question grew over stays hidden while it shrinks.
  const [grown, setGrown] = useState(false)
  if (status !== 'rest' && !grown) setGrown(true)
  // Where an `over` question goes, measured at the press.
  const [place, setPlace] = useState<OverPlace>({
    from: 'end',
    room: 0,
    above: 0,
    below: 0,
  })
  const [up, setUp] = useState(false)
  // Which edge of a button that grows in its row stays put, measured at the press.
  const [held, setHeld] = useState<'start' | 'center' | 'end'>('start')
  const askRef = useRef<HTMLSpanElement>(null)
  // Which way it grows needs the question's own height, which is known once it has wrapped.
  useLayoutEffect(() => {
    if (!over || status !== 'asking' || !askRef.current) return
    setUp(growsUp(askRef.current.offsetHeight, place))
  }, [over, status, place])
  const questionId = useId()
  const rootRef = useRef<HTMLSpanElement>(null)
  // Focus follows the change when it was inside, so it never falls to the page.
  const followFocus = useSwapFocus(rootRef, status)
  const run = useRef(0)

  const go = useCallback(
    (event: ConfirmEvent, follow?: boolean) => {
      followFocus(follow)
      setStatus((current) => confirmStatus(current, event))
    },
    [followFocus],
  )

  useEffect(() => {
    const root = rootRef.current
    if (!root || !grown || status !== 'rest') return
    let current = true
    void transitionsQuiet(root, { subtree: true, property: ['width', 'opacity'] }).then(
      () => {
        if (current) setGrown(false)
      },
    )
    return () => {
      current = false
    }
  }, [grown, status])

  // A press anywhere else cancels the question.
  useEffect(() => {
    if (status !== 'asking') return
    const press = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) go('cancel', false)
    }
    document.addEventListener('pointerdown', press, true)
    return () => document.removeEventListener('pointerdown', press, true)
  }, [status, go])

  // The result goes back to rest after `timeout`, but never while someone is reading it.
  const resting = status === 'done' || status === 'failed'
  const paused = hovered || focused || undoing
  useEffect(() => {
    if (!resting || paused || !Number.isFinite(timeout)) return
    const timer = setTimeout(() => go('end'), timeout)
    return () => clearTimeout(timer)
  }, [resting, paused, timeout, go])

  const confirm = (event: MouseEvent) => {
    // The second press of a double click lands on whatever arrived under the pointer.
    if (event.detail > 1) return
    const id = ++run.current
    go('confirm', true)
    const finish = (ok: boolean) => {
      // Another began since. One whose button has gone, with the row it removed, still says how it went.
      if (run.current !== id) return
      setUndoFailed(false)
      go(ok ? 'succeed' : 'fail')
      announce(ok ? doneLabel : failedLabel)
    }
    settle(onConfirm, finish)
  }

  const undo = () => {
    setUndoing(true)
    settle(onUndo, (ok) => {
      setUndoing(false)
      setUndoFailed(!ok)
      announce(ok ? undoneLabel : undoFailedLabel)
      if (ok) go('end')
    })
  }

  const keyDown = (event: KeyboardEvent) => {
    // A held key repeats its press, which would answer the question it just opened.
    if (event.repeat && (event.key === 'Enter' || event.key === ' '))
      event.preventDefault()
    if (event.key === 'Escape' && status === 'asking') {
      event.preventDefault()
      event.stopPropagation()
      go('cancel', true)
    }
  }

  const blur = (event: FocusEvent) => {
    const to = event.relatedTarget as Node | null
    if (rootRef.current?.contains(to)) return
    setFocused(false)
    // Tab away cancels; focus lost to a part on its way out doesn't.
    if (to && status === 'asking') go('cancel', false)
  }

  const shownSize = textSize[size ?? 'default']

  let view: ReactNode
  if (status === 'rest') {
    view = (
      <Button
        data-focus-target=''
        variant={variant}
        size={size}
        onClick={() => {
          if (rootRef.current) {
            if (over) setPlace(measurePlace(rootRef.current))
            else setHeld(heldEdge(rootRef.current))
          }
          go('press', true)
        }}
        // Focus that returns here after the result keeps its place, even once the action is unavailable.
        focusableWhenDisabled
        className={fill ? 'w-full' : undefined}
        {...props}
      >
        {children}
      </Button>
    )
  } else if (status === 'asking' || status === 'working') {
    view = (
      <span
        ref={askRef}
        role='group'
        aria-labelledby={questionId}
        // A question too long for one line takes its own, and the buttons go below it.
        className={cn(
          'inline-flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-2',
          over && place.from === 'end' && 'justify-end',
          fill && 'w-full justify-end',
        )}
      >
        <span
          id={questionId}
          className={cn(
            // It wraps, never truncates: what it asks is the point of the step.
            'min-w-0 flex-[1_1_auto] pe-0.5 font-medium break-words whitespace-normal text-pretty',
            shownSize === 'xs' ? 'text-xs' : 'text-sm',
          )}
        >
          {question}
        </span>
        <span className='flex shrink-0 items-center gap-1.5'>
          <Button
            data-focus-target={status === 'asking' ? '' : undefined}
            variant='ghost'
            size={shownSize}
            disabled={status === 'working'}
            onClick={(event) => {
              // The second press of a double click on the button can land here.
              if (event.detail <= 1) go('cancel', true)
            }}
          >
            {cancelLabel}
          </Button>
          <Button
            data-focus-target={status === 'working' ? '' : undefined}
            variant='destructive'
            size={shownSize}
            loading={status === 'working'}
            data-agent-confirm={confirmSentence ?? question}
            onClick={confirm}
          >
            {confirmLabel}
          </Button>
        </span>
      </span>
    )
  } else {
    const done = status === 'done'
    view = (
      <span className='inline-flex min-w-0 items-center gap-1.5'>
        <CutTooltip
          render={
            <span
              data-focus-target={done && !onUndo ? '' : undefined}
              tabIndex={-1}
              className={cn(
                'inline-flex min-w-0 items-center gap-1.5 rounded-(--control-radius) px-(--control-padding) font-medium focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-hidden [&_svg]:size-4 [&_svg]:shrink-0',
                resultSize[shownSize],
              )}
            >
              {done && !undoFailed ? (
                <IconPlaceholder
                  lucide='CheckIcon'
                  tabler='IconCheck'
                  hugeicons='Tick02Icon'
                  phosphor='CheckIcon'
                  remixicon='RiCheckLine'
                  aria-hidden
                />
              ) : (
                noticeIcon('error', undefined)
              )}
              <span data-cut className='min-w-0 truncate'>
                {done ? (undoFailed ? undoFailedLabel : doneLabel) : failedLabel}
              </span>
            </span>
          }
        />
        {done && onUndo ? (
          <Button
            data-focus-target=''
            variant='ghost'
            size={shownSize}
            loading={undoing}
            onClick={undo}
          >
            {undoLabel}
          </Button>
        ) : null}
        {done ? null : (
          <Button
            data-focus-target=''
            variant='ghost'
            size={shownSize}
            // It runs the action again, which a person agreed to once.
            data-agent-confirm={confirmSentence ?? question}
            onClick={confirm}
          >
            {retryLabel}
          </Button>
        )}
      </span>
    )
  }

  return (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- it hears what bubbles from its parts: Escape, a held key's repeats, a press beside its buttons, focus and hover
    <span
      ref={rootRef}
      data-slot='confirm-button'
      data-status={status}
      data-grown={grown ? '' : undefined}
      style={
        over
          ? ({ '--confirm-button-room': `${place.room}px` } as CSSProperties)
          : undefined
      }
      className={cn(
        'max-w-full min-w-0',
        fill ? 'flex w-full' : 'inline-flex',
        over && 'relative',
        className,
      )}
      onKeyDown={keyDown}
      // A press on the question or a gap, such as a double click's second,
      // keeps focus on Cancel, where Escape still cancels.
      onMouseDown={(event) => {
        if (status === 'asking' && !(event.target as Element).closest('button')) {
          event.preventDefault()
        }
      }}
      // Only focus a person can see holds the result: focus moved after a pointer press doesn't.
      onFocus={(event) => setFocused(event.target.matches(':focus-visible'))}
      onBlur={blur}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
    >
      {over ? (
        // Holds the rest button's place, so what sits beside it never moves.
        <span aria-hidden className={cn(buttonVariants({ variant, size }), 'invisible')}>
          {children}
        </span>
      ) : null}
      {/* A block, so a question that wraps onto a second line grows the height on `layout` too. */}
      <Swap
        align={over ? place.from : fill ? 'end' : held}
        block
        fill={fill}
        id={viewOf(status)}
        className={cn(
          over ? 'absolute w-max rounded-(--control-radius)' : 'max-w-full',
          over && (up ? 'bottom-0' : 'top-0'),
          over && (place.from === 'end' ? 'end-0' : 'start-0'),
          over &&
            grown &&
            'z-1 max-w-(--confirm-button-room) bg-(--confirm-button-surface,var(--ground,var(--background)))',
        )}
      >
        {view}
      </Swap>
    </span>
  )
}

/** Which side of the button an `over` question grows from and how wide it can be, with the room above and below it, in px. */
type OverPlace = { from: 'start' | 'end'; room: number; above: number; below: number }

/** The room round a button up to the edges that would cut its question, in px, each measured from the button's far side. */
type OverRoom = { before: number; after: number; above: number; below: number }

/** The most a question on one line, with its buttons, is likely to need, in px. */
const QUESTION_WIDTH = 320

/**
 * An `over` question grows from the button's end, over what sits before it,
 * unless that is too little room for it and there is more the other way.
 */
function overPlace({ before, after, above, below }: OverRoom): OverPlace {
  const start = before < QUESTION_WIDTH && after > before
  return {
    from: start ? 'start' : 'end',
    room: start ? after : before,
    above,
    below,
  }
}

/** Whether a question `height` tall grows up from its button's foot: it does when down would cut it and up has more room. */
function growsUp(height: number, { above, below }: Pick<OverPlace, 'above' | 'below'>) {
  return height > below && above > below
}

/** The space kept between a question and the edge that would cut it, in px. */
const EDGE_GAP = 8

function measurePlace(root: HTMLElement) {
  const button = root.getBoundingClientRect()
  const page = root.ownerDocument.documentElement
  let [left, top, right, bottom] = [0, 0, page.clientWidth, page.clientHeight]
  for (let box = root.parentElement; box; box = box.parentElement) {
    if (getComputedStyle(box).overflowX !== 'visible') {
      const edges = box.getBoundingClientRect()
      left = Math.max(left, edges.left)
      top = Math.max(top, edges.top)
      right = Math.min(right, edges.right)
      bottom = Math.min(bottom, edges.bottom)
    }
    // What it may grow over ends its room, such as a panel's footer that cuts nothing.
    if (box.classList.contains(confirmAskingGroupClassName)) {
      const edges = box.getBoundingClientRect()
      left = Math.max(left, edges.left)
      right = Math.min(right, edges.right)
    }
    // A popup is in the top layer, where nothing around it cuts it.
    if (box.hasAttribute('popover')) break
  }
  const toLeft = button.right - left - EDGE_GAP
  const toRight = right - button.left - EDGE_GAP
  const rtl = isRTL(root)
  return overPlace({
    before: rtl ? toRight : toLeft,
    after: rtl ? toLeft : toRight,
    above: button.bottom - top,
    below: bottom - button.top,
  })
}

/**
 * Which edge of `root` stays put as it grows, by growing it for a moment
 * before anything is drawn: its row decides, and a row that ends with it moves
 * its start.
 */
function heldEdge(root: HTMLElement) {
  const rtl = isRTL(root)
  const start = () => {
    const box = root.getBoundingClientRect()
    return rtl ? -box.right : box.left
  }
  const rest = start()
  const own = root.style.paddingInlineEnd
  root.style.paddingInlineEnd = '4px'
  const moved = rest - start()
  root.style.paddingInlineEnd = own
  if (moved > 3) return 'end'
  return moved > 1 ? 'center' : 'start'
}

/** The status after `event`; an event that doesn't apply where the button is changes nothing. */
function confirmStatus(status: ConfirmStatus, event: ConfirmEvent): ConfirmStatus {
  switch (event) {
    case 'press':
      return status === 'rest' ? 'asking' : status
    case 'cancel':
      return status === 'asking' ? 'rest' : status
    case 'confirm':
      return status === 'asking' || status === 'failed' ? 'working' : status
    case 'succeed':
      return status === 'working' ? 'done' : status
    case 'fail':
      return status === 'working' ? 'failed' : status
    case 'end':
      return status === 'done' || status === 'failed' ? 'rest' : status
  }
}

/** Which view shows: the question stays while its action runs, so only the button inside changes. */
function viewOf(status: ConfirmStatus) {
  return status === 'working' ? 'asking' : status
}

/** Marks what holds an `over` ConfirmButton and the things its question grows over. */
const confirmAskingGroupClassName = 'group/confirm-asking'

/**
 * How what a question takes the place of comes back: once most of the
 * question has faded, so the two are never read through each other. Visibility
 * is timed only while it asks: in a popup that opens, hidden until it is placed,
 * it would come late and miss the popup's first focus.
 */
const backAfterAskingClassName =
  'transition-opacity delay-[calc(var(--motion-exit-duration)*0.4)] duration-(--motion-enter-duration) ease-(--motion-enter-fade-easing) group-has-[[data-slot=confirm-button]:not([data-status=rest])]/confirm-asking:transition-[visibility,opacity]'

/**
 * Hides what an `over` ConfirmButton grows over until it is back at its rest
 * size, inside `confirmAskingGroupClassName`. The opacity is for a child that
 * sets its own `visibility`, such as a Progress's fill.
 */
const hiddenWhileAskingClassName =
  'group-has-[[data-slot=confirm-button][data-grown]]/confirm-asking:invisible group-has-[[data-slot=confirm-button][data-grown]]/confirm-asking:opacity-0'

export {
  ConfirmButton,
  backAfterAskingClassName,
  confirmAskingGroupClassName,
  confirmStatus,
  growsUp,
  hiddenWhileAskingClassName,
  overPlace,
  viewOf,
}
export type { ConfirmEvent, ConfirmStatus }
